'use strict';
// Database status and connection switching for the settings page.
// Status is readable by anyone; testing and switching are only allowed from
// the machine running the server (see isLocalRequest).
const fs = require('fs');
const { connect, dialectOf } = require('./db');
const repo = require('./repo');
const { ensureSettingsTable } = require('./settings');
const { ApiError } = repo;

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// True only for a browser on this machine talking to us by a localhost name.
// The Host check stops DNS-rebinding pages; the JSON check (enforced in the
// routes) forces a CORS preflight, which this server never answers.
function isLocalRequest(req) {
  const addr = req.socket && req.socket.remoteAddress;
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  return LOOPBACK.has(addr) && LOCAL_HOSTS.has(host);
}

function describeUrl(url) {
  const u = new URL(url);
  const dialect = dialectOf(url);
  return {
    type: dialect === 'pg' ? 'postgres' : 'mysql',
    host: u.hostname,
    port: Number(u.port) || (dialect === 'pg' ? 5432 : 3306),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')),
    user: decodeURIComponent(u.username)
  };
}

async function serverVersion(db) {
  const { rows } = await db.query(db.dialect === 'pg' ? 'SHOW server_version' : 'SELECT VERSION() AS server_version');
  const v = String(rows[0].server_version || '').split(' ')[0];
  return (db.dialect === 'pg' ? 'PostgreSQL ' : 'MySQL ') + v;
}

// Addresses other computers in the clinic use to reach this server (e.g. the dispensing PC).
function lanAddresses(port) {
  const ips = [];
  for (const list of Object.values(require('os').networkInterfaces())) {
    for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal) ips.push(a.address);
  }
  // the likely clinic network first (VPN / WSL adapters last)
  return require('./local-results').sortLanAddresses(ips).map(ip => `http://${ip}:${port}`);
}

async function status(state, schema, req) {
  const out = { ...describeUrl(state.url), connected: false, version: null, tables: {}, canEdit: isLocalRequest(req), lan: lanAddresses(req.socket && req.socket.localPort) };
  try {
    out.version = await serverVersion(state.db);
    for (const name of schema.keys()) {
      const { rows } = await state.db.query(`SELECT COUNT(*) AS n FROM ${state.db.quote(name)}`);
      out.tables[name] = Number(rows[0].n);
    }
    out.connected = true;
  } catch (e) {
    out.error = friendlyError(e, out);
  }
  return out;
}

const NAME_RE = /^[^\s\x00-\x1f'"`\\/]{1,63}$/;
const HOST_RE = /^[A-Za-z0-9.\-_]{1,253}$|^\[[0-9a-fA-F:]+\]$/;

// Builds a connection URL from the form; a blank password keeps the current one.
function buildUrl(body, currentUrl) {
  if (!body || typeof body !== 'object') throw new ApiError(400, 'ข้อมูลที่ส่งมาไม่ถูกต้อง');
  const type = body.type === 'mysql' ? 'mysql' : body.type === 'postgres' ? 'postgres' : null;
  if (!type) throw new ApiError(400, 'กรุณาเลือกประเภทฐานข้อมูล');
  const host = String(body.host || '').trim();
  if (!HOST_RE.test(host)) throw new ApiError(400, 'host ไม่ถูกต้อง');
  const port = Number(body.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ApiError(400, 'พอร์ตต้องเป็นตัวเลข 1–65535');
  const database = String(body.database || '').trim();
  if (!NAME_RE.test(database)) throw new ApiError(400, 'ชื่อฐานข้อมูลไม่ถูกต้อง');
  const user = String(body.user || '').trim();
  if (!NAME_RE.test(user)) throw new ApiError(400, 'ชื่อผู้ใช้ไม่ถูกต้อง');
  let password = body.password == null ? '' : String(body.password);
  if (password.length > 200) throw new ApiError(400, 'รหัสผ่านยาวเกินไป');
  if (!password && currentUrl) password = decodeURIComponent(new URL(currentUrl).password);
  return `${type}://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
}

function friendlyError(e, where) {
  const code = String(e.code || '');
  const at = where ? `${where.host}:${where.port}` : '';
  if (code === 'ECONNREFUSED') return `ต่อไม่ได้: ไม่มีฐานข้อมูลรออยู่ที่ ${at}`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `ไม่พบเครื่อง ${where ? where.host : ''}`;
  if (code === 'ETIMEDOUT' || /timeout/i.test(e.message || '')) return `หมดเวลารอการตอบกลับจาก ${at}`;
  if (code === '28P01' || code === '28000' || code === 'ER_ACCESS_DENIED_ERROR') return 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';
  if (code === '3D000' || code === 'ER_BAD_DB_ERROR') return `ไม่พบฐานข้อมูลชื่อ "${where ? where.database : ''}"`;
  if (code === 'ECONNRESET') return 'การเชื่อมต่อถูกตัด (ตรวจสอบประเภทฐานข้อมูลและพอร์ต)';
  return 'เชื่อมต่อไม่สำเร็จ: ' + String(e.message || e).replace(/:\/\/[^@\s]*@/g, '://***@');
}

async function tryConnect(url) {
  try {
    return await connect(url);
  } catch (e) {
    throw new ApiError(400, friendlyError(e, describeUrl(url)), 'CONNECT_FAILED');
  }
}

async function testConnection(body, state, schema) {
  const url = buildUrl(body, state.url);
  const db = await tryConnect(url);
  try {
    const version = await serverVersion(db);
    const existing = [];
    for (const name of schema.keys()) {
      try { await db.query(`SELECT 1 FROM ${db.quote(name)} LIMIT 1`); existing.push(name); } catch (e) { /* table not there yet */ }
    }
    return { ok: true, version, existingTables: existing };
  } finally {
    await db.close().catch(() => {});
  }
}

const PREV_RE = /^#\s*PREVIOUS\b.*DATABASE_URL=/;
const KEEP_PREVIOUS = 3;

// Replaces DATABASE_URL and keeps the replaced value as a comment, so the old
// connection (and its password) can be restored by hand. Keeps the last 3.
// noSeed: also write SEED_SAMPLE=false, so a restart does not put sample
// data into a database that was chosen without it.
function writeEnvUrl(envFile, url, now = new Date(), { noSeed = false } = {}) {
  const lines = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8').split(/\r?\n/) : [];
  const current = lines.find(l => /^\s*DATABASE_URL\s*=/.test(l));
  const prev = lines.filter(l => PREV_RE.test(l));
  const kept = lines.filter(l => !/^\s*DATABASE_URL\s*=/.test(l) && !PREV_RE.test(l) && !(noSeed && /^\s*SEED_SAMPLE\s*=/.test(l)));
  while (kept.length && kept[kept.length - 1] === '') kept.pop();
  const oldUrl = current && current.replace(/^\s*DATABASE_URL\s*=\s*/, '');
  if (oldUrl && oldUrl !== url) prev.unshift(`# PREVIOUS ${now.toISOString().slice(0, 16).replace('T', ' ')} DATABASE_URL=${oldUrl}`);
  if (noSeed) kept.push('SEED_SAMPLE=false');
  kept.push(`DATABASE_URL=${url}`, ...prev.slice(0, KEEP_PREVIOUS), '');
  fs.writeFileSync(envFile, kept.join('\n'));
}

// Connects to the new database, prepares it, then swaps it in. The old
// connection keeps serving until the new one is fully ready.
async function switchDatabase(body, state, schema, { envFile, sampleData }) {
  const url = buildUrl(body, state.url);
  const db = await tryConnect(url);
  let seeded = false;
  try {
    await repo.ensureTables(db, schema);
    await repo.syncIdCounters(db, schema);
    await ensureSettingsTable(db);
    if (process.env.RESULTS_LOCAL_MODE === '1') await require('../results/app').ensureResultsTable(db);
    if (body.seed === true && sampleData) seeded = await repo.seedIfEmpty(db, schema, sampleData());
  } catch (e) {
    await db.close().catch(() => {});
    throw new ApiError(400, 'ต่อได้ แต่เตรียมตารางไม่สำเร็จ: ' + friendlyError(e), 'PREPARE_FAILED');
  }
  if (envFile) writeEnvUrl(envFile, url, new Date(), { noSeed: body.seed !== true });
  if (body.seed !== true) process.env.SEED_SAMPLE = 'false';
  const old = state.db;
  state.db = db;
  state.url = url;
  process.env.DATABASE_URL = url;
  if (old && old !== db) setTimeout(() => old.close().catch(() => {}), 2000);
  return { ok: true, seeded };
}

module.exports = { isLocalRequest, describeUrl, buildUrl, status, testConnection, switchDatabase, writeEnvUrl, friendlyError };
