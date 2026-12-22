'use strict';
// Clinic web server: serves the page and the api/<table> REST API backed by
// PostgreSQL or MySQL (chosen by DATABASE_URL).
const path = require('path');
const express = require('express');
const { connect } = require('./server/db');
const { loadSchema } = require('./server/schema');
const repo = require('./server/repo');
const settings = require('./server/settings');
const dbadmin = require('./server/dbadmin');
const files = require('./server/files');
const share = require('./server/share');
const backup = require('./server/backup');
const idcard = require('./server/idcard');
const { guard } = require('./server/guard');
const { startLocalResults } = require('./server/local-results');
const { buildSampleData } = require('./sample-data');

const ROOT = __dirname;
// Only these files are public. data.db, .env, server/ etc. are never served.
const PUBLIC_FILES = new Set(['index.html', 'sample-data.js', 'stock-rules.js', 'rx-rules.js', 'charge-rules.js', 'report-rules.js', 'appt-rules.js', 'idcard-rules.js', 'mock-api.js']);

// state.db / state.url can be swapped at runtime from the settings page, so
// every route reads state.db at request time.
// opts.envFile: where a new DATABASE_URL is saved (null = do not save).
// opts.backupDir: where backups are kept (BACKUP_DIR, else backups/ beside this file).
const defaultBackupDir = () => path.resolve(ROOT, process.env.BACKUP_DIR || 'backups');
function createApp(db, schema, { url = process.env.DATABASE_URL, envFile = path.join(ROOT, '.env'), backupDir = defaultBackupDir() } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(guard);
  // a file upload is the one request allowed a large body (5 MB file as base64)
  const json1mb = express.json({ limit: '1mb' }), json8mb = express.json({ limit: '8mb' });
  const isUpload = req => req.method === 'POST' && /^\/api\/visits\/[^/]+\/files$/.test(req.path);
  app.use((req, res, next) => (isUpload(req) ? json8mb : json1mb)(req, res, next));
  const state = { db, url };
  app.locals.state = state;

  const wrap = fn => (req, res, next) => fn(req, res).catch(next);
  const params = req => new URL(req.originalUrl, 'http://x').searchParams;
  const localOnly = (req, res, next) => {
    if (!dbadmin.isLocalRequest(req)) return next(new repo.ApiError(403, 'แก้ไขการเชื่อมต่อฐานข้อมูลได้เฉพาะเครื่องที่รันเซิร์ฟเวอร์ (เปิดผ่าน http://localhost)', 'NOT_LOCAL'));
    if (!req.is('application/json')) return next(new repo.ApiError(415, 'ต้องส่งข้อมูลแบบ JSON'));
    next();
  };

  app.get('/healthz', wrap(async (req, res) => { await state.db.query('SELECT 1'); res.json({ ok: true, db: state.db.dialect }); }));
  app.get('/api/system/db', wrap(async (req, res) => res.json(await dbadmin.status(state, schema, req))));
  app.post('/api/system/db/test', localOnly, wrap(async (req, res) => res.json(await dbadmin.testConnection(req.body, state, schema))));
  app.put('/api/system/db', localOnly, wrap(async (req, res) => {
    const r = await dbadmin.switchDatabase(req.body, state, schema, { envFile, sampleData: buildSampleData });
    console.log(`สลับฐานข้อมูลแล้ว: ${JSON.stringify(dbadmin.describeUrl(state.url))}`);
    res.json({ ...r, status: await dbadmin.status(state, schema, req) });
  }));
  // backups: anyone in the clinic sees the list and can make one; taking the file away or putting
  // one back only from the computer that runs the server
  const onServer = (req, res, next) => dbadmin.isLocalRequest(req) ? next() : next(new repo.ApiError(403, 'ดาวน์โหลดหรือคืนค่าข้อมูลสำรองได้เฉพาะเครื่องที่รันโปรแกรม', 'LOCAL_ONLY'));
  app.get('/api/system/backups', wrap(async (req, res) => res.json({ dir: backupDir, keep_days: backup.KEEP_DAYS, on_server: dbadmin.isLocalRequest(req), rows: await backup.listBackups(backupDir) })));
  app.post('/api/system/backups', wrap(async (req, res) => res.status(201).json(await backup.writeBackup(state.db, schema, backupDir, { tag: 'manual' }))));
  app.get('/api/system/backups/:name', onServer, wrap(async (req, res) => res.download(await backup.backupPath(backupDir, req.params.name), req.params.name)));
  app.post('/api/system/backups/:name/restore', onServer, wrap(async (req, res) => {
    if (!req.body || req.body.confirm !== 'คืนค่า') throw new repo.ApiError(400, 'พิมพ์คำว่า “คืนค่า” เพื่อยืนยัน', 'CONFIRM');
    const data = await backup.readBackup(backupDir, req.params.name);
    const before = await backup.writeBackup(state.db, schema, backupDir, { tag: 'before-restore' }); // what is there now, in case
    const r = await backup.restoreAll(state.db, schema, data);
    console.log(`คืนค่าข้อมูลจาก ${req.params.name} แล้ว (${r.rows} แถว) — ข้อมูลก่อนคืนค่าเก็บไว้ที่ ${before.name}`);
    res.json({ ...r, before: before.name });
  }));
  app.get('/api/settings', wrap(async (req, res) => res.json(await settings.getSettings(state.db))));
  app.put('/api/settings', wrap(async (req, res) => res.json(await settings.saveSettings(state.db, req.body))));
  app.get('/api/visits/:id/files', wrap(async (req, res) => res.json(await files.listFiles(state.db, req.params.id))));
  app.post('/api/visits/:id/files', wrap(async (req, res) => res.status(201).json(await files.addFile(state.db, req.params.id, req.body))));
  app.get('/api/files/:id', wrap(async (req, res) => {
    const f = await files.getFile(state.db, req.params.id);
    res.set('Content-Type', f.mime).set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.file_name)}`).set('X-Content-Type-Options', 'nosniff').send(f.buffer);
  }));
  app.delete('/api/files/:id', wrap(async (req, res) => res.json(await files.removeFile(state.db, req.params.id))));
  app.get('/api/visit_files/counts', wrap(async (req, res) => res.json(await files.countFiles(state.db, params(req).get('visit_id_in')))));
  // the generic table routes would send whole files in lists: visit_files is reached only through the routes above
  app.all(['/api/visit_files', '/api/visit_files/*splat'], (req, res) => res.status(404).json({ error: 'ไม่พบ API นี้' }));
  // results sent to the patient (results/ service); the key never reaches the browser
  app.get('/api/visits/:id/share/preview', wrap(async (req, res) => res.json(await share.buildPayload(state.db, req.params.id))));
  app.get('/api/visits/:id/share', wrap(async (req, res) => res.json(await share.getShare(state.db, req.params.id))));
  app.post('/api/visits/:id/share', wrap(async (req, res) => res.status(201).json(await share.shareVisit(state.db, req.params.id, share.config()))));
  app.delete('/api/visits/:id/share', wrap(async (req, res) => {
    let cfg = {};
    try { cfg = share.config(); } catch (e) { /* not set up: revokeShare says so if there is a live link */ }
    res.json(await share.revokeShare(state.db, req.params.id, cfg));
  }));
  app.post('/api/visits/:id/scan', wrap(async (req, res) => res.json(await repo.scanBarcode(state.db, schema, req.params.id, req.body && req.body.barcode))));
  // the generic routes never serve whole files or patients' result links, however the table name is spelled or encoded
  const PRIVATE_TABLES = new Set(['visit_files', 'result_shares']);
  app.param('table', (req, res, next, table) => PRIVATE_TABLES.has(String(table).toLowerCase()) ? res.status(404).json({ error: 'ไม่พบ API นี้' }) : next());
  // the Thai ID card in the reader plugged into this computer (server/idcard.js)
  app.get('/api/idcard', wrap(async (req, res) => res.json(await idcard.readCard())));
  app.get('/api/:table', wrap(async (req, res) => res.json(await repo.list(state.db, schema, req.params.table, params(req)))));
  app.get('/api/:table/:id', wrap(async (req, res) => res.json(await repo.get(state.db, schema, req.params.table, req.params.id))));
  app.post('/api/:table', wrap(async (req, res) => res.status(201).json(await repo.create(state.db, schema, req.params.table, req.body))));
  app.put('/api/:table/:id', wrap(async (req, res) => res.json(await repo.update(state.db, schema, req.params.table, req.params.id, req.body))));
  app.patch('/api/:table/:id', wrap(async (req, res) => res.json(await repo.update(state.db, schema, req.params.table, req.params.id, req.body))));
  app.delete('/api/:table/:id', wrap(async (req, res) => res.json(await repo.remove(state.db, schema, req.params.table, req.params.id))));
  app.all('/api/*splat', (req, res) => res.status(404).json({ error: 'ไม่พบ API นี้' }));

  app.use('/assets', express.static(path.join(ROOT, 'assets'), { dotfiles: 'deny', index: false }));
  app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'index.html')));
  app.get('/:file', (req, res, next) => (PUBLIC_FILES.has(req.params.file) ? res.sendFile(path.join(ROOT, req.params.file)) : next()));
  app.use((req, res) => res.status(404).type('text').send('Not found'));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof repo.ApiError) return res.status(err.status).json({ error: err.message, code: err.code, ...(err.extra || {}) });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: isUpload(req) ? 'ไฟล์ใหญ่เกิน 5 MB' : 'ข้อมูลที่ส่งมาใหญ่เกินไป', code: 'TOO_LARGE' });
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
  const app = createApp(db, schema, { url });
  const server = app.listen(port, host, () => console.log(`ระบบคลินิก พร้อมใช้งานที่ http://localhost:${port} (ฐานข้อมูล: ${db.dialect === 'pg' ? 'PostgreSQL' : 'MySQL'})`));
  // No online results service set up: run it here, for phones on the clinic Wi-Fi (RESULTS_LOCAL=off to disable).
  let results = null;
  if (!process.env.RESULTS_URL && String(process.env.RESULTS_LOCAL).toLowerCase() !== 'off') {
    try {
      results = await startLocalResults(app.locals.state, { port: Number(process.env.RESULTS_PORT) || 3100 });
      console.log(`บริการส่งผลในคลินิก พร้อมที่ ${results.publicUrl} (ผู้ป่วยต้องต่อ Wi-Fi ของคลินิก)`);
    } catch (e) {
      console.error('เปิดบริการส่งผลในคลินิกไม่สำเร็จ:', e.code === 'EADDRINUSE' ? `พอร์ต ${Number(process.env.RESULTS_PORT) || 3100} ถูกใช้อยู่` : e.message);
    }
  }
  // daily backup: checked now and every hour, so a server left on overnight still makes the next day's
  const backupDir = defaultBackupDir();
  const runBackup = () => backup.dailyBackup(app.locals.state, schema, backupDir)
    .then(r => { if (r.made) console.log(`สำรองข้อมูลประจำวันแล้ว: ${path.join(backupDir, r.made)}`); if (r.deleted.length) console.log(`ลบข้อมูลสำรองเก่าเกิน ${backup.KEEP_DAYS} วัน ${r.deleted.length} ไฟล์`); })
    .catch(e => console.error('สำรองข้อมูลประจำวันไม่สำเร็จ:', e.message));
  if (String(process.env.BACKUP_DAILY).toLowerCase() !== 'off') { runBackup(); setInterval(runBackup, 60 * 60 * 1000).unref(); }
  const stop = async () => { server.close(); if (results) results.server.close(); await app.locals.state.db.close(); };
  return { app, server, stop };
}

if (require.main === module) {
  start().catch(err => { console.error('เริ่มเซิร์ฟเวอร์ไม่สำเร็จ:', err.message); process.exit(1); });
}

module.exports = { createApp, start };
