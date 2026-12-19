'use strict';
// Clinic web server: serves the page and the api/<table> REST API backed by
// PostgreSQL or MySQL (chosen by DATABASE_URL).
const path = require('path');
const express = require('express');
const { connect } = require('./server/db');
const { loadSchema } = require('./server/schema');
const repo = require('./server/repo');
const settings = require('./server/settings');
const { buildSampleData } = require('./sample-data');

const ROOT = __dirname;
// Only these files are public. data.db, .env, server/ etc. are never served.
const PUBLIC_FILES = new Set(['index.html', 'sample-data.js', 'mock-api.js']);

function createApp(db, schema) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const wrap = fn => (req, res, next) => fn(req, res).catch(next);
  const params = req => new URL(req.originalUrl, 'http://x').searchParams;

  app.get('/healthz', wrap(async (req, res) => { await db.query('SELECT 1'); res.json({ ok: true, db: db.dialect }); }));
  app.get('/api/settings', wrap(async (req, res) => res.json(await settings.getSettings(db))));
  app.put('/api/settings', wrap(async (req, res) => res.json(await settings.saveSettings(db, req.body))));
  app.get('/api/:table', wrap(async (req, res) => res.json(await repo.list(db, schema, req.params.table, params(req)))));
  app.get('/api/:table/:id', wrap(async (req, res) => res.json(await repo.get(db, schema, req.params.table, req.params.id))));
  app.post('/api/:table', wrap(async (req, res) => res.status(201).json(await repo.create(db, schema, req.params.table, req.body))));
  app.put('/api/:table/:id', wrap(async (req, res) => res.json(await repo.update(db, schema, req.params.table, req.params.id, req.body))));
  app.patch('/api/:table/:id', wrap(async (req, res) => res.json(await repo.update(db, schema, req.params.table, req.params.id, req.body))));
  app.delete('/api/:table/:id', wrap(async (req, res) => res.json(await repo.remove(db, schema, req.params.table, req.params.id))));
  app.all('/api/*splat', (req, res) => res.status(404).json({ error: 'ไม่พบ API นี้' }));

  app.use('/assets', express.static(path.join(ROOT, 'assets'), { dotfiles: 'deny', index: false }));
  app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'index.html')));
  app.get('/:file', (req, res, next) => (PUBLIC_FILES.has(req.params.file) ? res.sendFile(path.join(ROOT, req.params.file)) : next()));
  app.use((req, res) => res.status(404).type('text').send('Not found'));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof repo.ApiError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' });
    console.error(err);
    res.status(500).json({ error: 'เซิร์ฟเวอร์ขัดข้อง กรุณาลองใหม่อีกครั้ง' });
  });
  return app;
}

async function start({ url = process.env.DATABASE_URL, port = Number(process.env.PORT) || 3000, host = process.env.HOST } = {}) {
  if (!url) {
    console.error('ยังไม่ได้ตั้งค่า DATABASE_URL — ดูตัวอย่างใน .env.example หรือรัน "npm run dev:embedded" เพื่อใช้ฐานข้อมูลที่มากับโปรเจกต์');
    process.exit(1);
  }
  const db = await connect(url);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  await repo.syncIdCounters(db, schema);
  await settings.ensureSettingsTable(db);
  if (process.env.SEED_SAMPLE !== 'false' && await repo.seedIfEmpty(db, schema, buildSampleData())) {
    console.log('ใส่ข้อมูลตัวอย่างลงฐานข้อมูลแล้ว');
  }
  const app = createApp(db, schema);
  const server = app.listen(port, host, () => console.log(`ระบบคลินิก พร้อมใช้งานที่ http://localhost:${port} (ฐานข้อมูล: ${db.dialect === 'pg' ? 'PostgreSQL' : 'MySQL'})`));
  const stop = async () => { server.close(); await db.close(); };
  return { app, server, db, stop };
}

if (require.main === module) {
  start().catch(err => { console.error('เริ่มเซิร์ฟเวอร์ไม่สำเร็จ:', err.message); process.exit(1); });
}

module.exports = { createApp, start };
