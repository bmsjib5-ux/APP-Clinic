'use strict';
// Results service: holds only the result snapshots the clinic chose to send, and
// shows each one to the patient after a birth date check.
//   POST   /v1/shares          (clinic key)  {payload, birth_date, expires_days} -> {token, url, expires_at}
//   DELETE /v1/shares/:token   (clinic key)  revoke
//   GET    /r/:token                         the patient page (or why the link no longer works)
//   POST   /r/:token/open                    {birth_date} -> {payload}
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');

const MAX_FAILS = 5;
const PURGE_AFTER_DAYS = 30;
const MSG = {
  wrong: 'วันเกิดไม่ถูกต้อง',
  locked: 'ลิงก์ถูกล็อก กรุณาติดต่อคลินิก',
  expired: 'ลิงก์นี้หมดอายุแล้ว กรุณาติดต่อคลินิกเพื่อขอลิงก์ใหม่',
  revoked: 'ลิงก์นี้ถูกยกเลิกแล้ว กรุณาติดต่อคลินิก',
  badDate: 'กรุณากรอกวันเกิดให้ครบ (วัน เดือน ปี พ.ศ.)',
};

// 'YYYY-MM-DD' or 'DD/MM/YYYY'; a year above 2400 is Buddhist (พ.ศ.). Null when not a real date.
function normBirth(input) {
  const s = String(input == null ? '' : input).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, d, mo, y] = m.map(Number);
  else return null;
  if (y > 2400) y -= 543;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 1850) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Times are kept in Thai time (UTC+7) whatever the host's time zone, as 'YYYY-MM-DD HH:MM:SS'.
const thaiTime = d => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
const hashBirth = (birth, token) => crypto.scryptSync(birth, token, 32).toString('hex');
const sameHex = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

async function ensureResultsTable(db) {
  const q = db.quote, my = db.dialect !== 'pg';
  await db.query(`CREATE TABLE IF NOT EXISTS ${q('rs_shares')} (
    ${q('token')} VARCHAR(40) PRIMARY KEY,
    ${q('payload')} ${my ? 'MEDIUMTEXT' : 'TEXT'} NOT NULL,
    ${q('birth_hash')} VARCHAR(64) NOT NULL,
    ${q('expires_at')} VARCHAR(19) NOT NULL,
    ${q('revoked')} BOOLEAN NOT NULL DEFAULT FALSE,
    ${q('fails')} INTEGER NOT NULL DEFAULT 0,
    ${q('created_at')} VARCHAR(19) NOT NULL)`);
}

// Rows are kept 30 days past expiry (so the clinic can still revoke and the patient sees "expired"), then deleted.
async function purgeExpired(db, now = new Date()) {
  const cutoff = thaiTime(new Date(now.getTime() - PURGE_AFTER_DAYS * 86400000));
  const r = await db.query(`DELETE FROM ${db.quote('rs_shares')} WHERE ${db.quote('expires_at')} < ?`, [cutoff]);
  return r.affected || 0;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function messagePage(title, text) {
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><style>body{font-family:system-ui,"Noto Sans Thai",sans-serif;background:#f3f6f9;color:#1d2a36;margin:0;display:grid;place-items:center;min-height:100vh;padding:1rem;box-sizing:border-box}
.box{background:#fff;border-radius:12px;padding:1.6rem 1.4rem;max-width:26rem;box-shadow:0 2px 10px rgba(0,0,0,.08);text-align:center}h1{font-size:1.25rem;margin:0 0 .6rem;color:#9a3412}p{margin:0;line-height:1.6}</style></head>
<body><main class="box"><h1>${esc(title)}</h1><p>${esc(text)}</p></main></body></html>`;
}

function createResultsApp(db, { key, publicUrl, now = () => new Date() }) {
  const app = express();
  const PAGE = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
  const keyHash = key ? crypto.createHash('sha256').update(key).digest() : null;
  const q = db.quote;
  // publicUrl may be a function when the address is only known once the server listens (clinic LAN mode)
  const base = () => String((typeof publicUrl === 'function' ? publicUrl() : publicUrl) || '').replace(/\/+$/, '');

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    // the token is in the address: never pass it on, never cache, never index
    res.set({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  const clinicOnly = (req, res, next) => {
    const m = String(req.get('authorization') || '').match(/^Bearer (.+)$/);
    const ok = keyHash && m && crypto.timingSafeEqual(crypto.createHash('sha256').update(m[1]).digest(), keyHash);
    if (!ok) return res.status(401).json({ error: 'ไม่ได้รับอนุญาต', code: 'UNAUTHORIZED' });
    next();
  };
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const find = async token => (await db.query(`SELECT * FROM ${q('rs_shares')} WHERE ${q('token')} = ?`, [String(token)])).rows[0];
  const stateOf = r => (r.revoked && r.revoked !== '0' ? 'revoked' : r.expires_at <= thaiTime(now()) ? 'expired' : Number(r.fails) >= MAX_FAILS ? 'locked' : 'live');

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.post('/v1/shares', clinicOnly, wrap(async (req, res) => {
    const { payload, birth_date, expires_days = 7 } = req.body || {};
    const birth = normBirth(birth_date), days = Number(expires_days);
    if (!payload || typeof payload !== 'object') return res.status(400).json({ error: 'ไม่มีข้อมูลผลตรวจ', code: 'BAD_PAYLOAD' });
    if (!birth) return res.status(400).json({ error: 'วันเกิดผู้ป่วยไม่ถูกต้อง', code: 'BAD_BIRTH' });
    if (!Number.isInteger(days) || days < 1 || days > 90) return res.status(400).json({ error: 'อายุลิงก์ต้องเป็น 1-90 วัน', code: 'BAD_DAYS' });
    const token = crypto.randomBytes(16).toString('base64url');
    const t = now(), expires_at = thaiTime(new Date(t.getTime() + days * 86400000));
    await db.query(`INSERT INTO ${q('rs_shares')} (${['token', 'payload', 'birth_hash', 'expires_at', 'revoked', 'fails', 'created_at'].map(q).join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [token, JSON.stringify(payload), hashBirth(birth, token), expires_at, false, 0, thaiTime(t)]);
    res.status(201).json({ token, url: `${base()}/r/${token}`, expires_at });
  }));

  app.delete('/v1/shares/:token', clinicOnly, wrap(async (req, res) => {
    const r = await db.query(`UPDATE ${q('rs_shares')} SET ${q('revoked')} = ? WHERE ${q('token')} = ?`, [true, req.params.token]);
    if (!r.affected) return res.status(404).json({ error: 'ไม่พบลิงก์นี้', code: 'NOT_FOUND' });
    res.json({ ok: true });
  }));

  app.get('/r/:token', wrap(async (req, res) => {
    const r = await find(req.params.token);
    const st = r ? stateOf(r) : 'live'; // an unknown token gets the same form as a live one
    if (st === 'expired') return res.status(410).type('html').send(messagePage('ลิงก์หมดอายุ', MSG.expired));
    if (st === 'revoked') return res.status(410).type('html').send(messagePage('ลิงก์ถูกยกเลิก', MSG.revoked));
    if (st === 'locked') return res.status(423).type('html').send(messagePage('ลิงก์ถูกล็อก', MSG.locked));
    res.type('html').send(PAGE);
  }));

  app.post('/r/:token/open', wrap(async (req, res) => {
    const birth = normBirth((req.body || {}).birth_date);
    const token = String(req.params.token);
    const out = await db.transaction(async tx => {
      const r = (await tx.query(`SELECT * FROM ${q('rs_shares')} WHERE ${q('token')} = ? FOR UPDATE`, [token])).rows[0];
      if (!r) { hashBirth(birth || '0000-00-00', token); return [birth ? 401 : 400, { error: birth ? MSG.wrong : MSG.badDate, code: birth ? 'WRONG' : 'BAD_BIRTH' }]; }
      const st = stateOf(r);
      if (st === 'expired' || st === 'revoked') return [410, { error: MSG[st], code: st.toUpperCase() }];
      if (st === 'locked') return [423, { error: MSG.locked, code: 'LOCKED' }];
      if (!birth) return [400, { error: MSG.badDate, code: 'BAD_BIRTH' }];
      if (sameHex(hashBirth(birth, token), r.birth_hash)) return [200, { payload: JSON.parse(r.payload), expires_at: r.expires_at }];
      const fails = Number(r.fails) + 1;
      await tx.query(`UPDATE ${q('rs_shares')} SET ${q('fails')} = ? WHERE ${q('token')} = ?`, [fails, token]);
      return fails >= MAX_FAILS ? [423, { error: MSG.locked, code: 'LOCKED' }] : [401, { error: MSG.wrong, code: 'WRONG' }];
    });
    res.status(out[0]).json(out[1]);
  }));

  app.use((req, res) => res.status(404).type('html').send(messagePage('ไม่พบหน้านี้', 'ตรวจสอบลิงก์ที่ได้รับจากคลินิกอีกครั้ง')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง', code: 'BAD_JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'ข้อมูลใหญ่เกินไป', code: 'TOO_LARGE' });
    console.error(err);
    res.status(500).json({ error: 'ระบบขัดข้อง กรุณาลองใหม่', code: 'SERVER' });
  });
  return app;
}

module.exports = { createResultsApp, ensureResultsTable, purgeExpired, normBirth, thaiTime, MAX_FAILS };
