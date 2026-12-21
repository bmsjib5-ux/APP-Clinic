'use strict';
// Backups of the whole clinic database: every table and the clinic settings in one gzip'd JSON
// file (the same for PostgreSQL and MySQL). The server makes one a day by itself, keeps 30 days,
// and can put a backup back (restore) after first backing up what is there now.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { tableOrder } = require('./schema');
const repo = require('./repo');

const APP = 'clinic-backup', VERSION = 1;
const NAME_RE = /^clinic-(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})(\d{2})(?:-([a-z-]+))?\.json\.gz$/;
const pad = n => String(n).padStart(2, '0');
const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function backupName(now = new Date(), tag = '') {
  return `clinic-${dayOf(now)}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}${tag ? '-' + tag : ''}.json.gz`;
}
// {date, time, tag} for a backup file name, null for anything else (so a name from a request never
// reaches outside the backup folder).
function parseBackupName(name) {
  const m = NAME_RE.exec(String(name || ''));
  return m ? { date: m[1], time: `${m[2]}:${m[3]}:${m[4]}`, tag: m[5] || '' } : null;
}

// Backups older than keepDays before `today` go, but the newest keepMin always stay
// (a clinic closed for a month still has its last backups).
function pickToDelete(names, today, keepDays = 30, keepMin = 3) {
  const [y, m, d] = today.split('-').map(Number);
  const cut = new Date(Date.UTC(y, m - 1, d - keepDays)).toISOString().slice(0, 10);
  return names.filter(n => parseBackupName(n)).sort().reverse().slice(keepMin)
    .filter(n => parseBackupName(n).date < cut).sort();
}

async function dumpAll(db, schema) {
  const q = db.quote, tables = {};
  for (const name of schema.keys()) {
    const t = schema.get(name);
    tables[name] = (await db.query(`SELECT * FROM ${q(name)} ORDER BY ${q('id')}`)).rows.map(r => repo.fromDb(t, r));
  }
  const settings = {};
  for (const r of (await db.query(`SELECT ${q('setting_key')}, ${q('setting_value')} FROM ${q('clinic_settings')}`)).rows) settings[r.setting_key] = r.setting_value;
  const d = new Date();
  return { app: APP, version: VERSION, created_at: `${dayOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, dialect: db.dialect, tables, settings };
}

function checkBackup(data, schema) {
  const bad = why => new repo.ApiError(400, `ไฟล์สำรองข้อมูลใช้ไม่ได้: ${why}`, 'BAD_BACKUP');
  if (!data || typeof data !== 'object' || data.app !== APP) throw bad('ไม่ใช่ไฟล์สำรองข้อมูลของโปรแกรมนี้');
  if (data.version !== VERSION) throw bad(`รุ่นของไฟล์ (${data.version}) ไม่ตรงกับโปรแกรม`);
  if (!data.tables || typeof data.tables !== 'object') throw bad('ไม่มีข้อมูลตาราง');
  for (const [name, rows] of Object.entries(data.tables)) {
    if (!schema.has(name)) throw bad(`มีตาราง ${name} ที่โปรแกรมไม่รู้จัก`);
    if (!Array.isArray(rows)) throw bad(`ตาราง ${name} ไม่ถูกต้อง`);
  }
}

// Replaces everything with the backup, in one transaction: children emptied first, parents filled
// first, ids kept. A table the backup does not have ends up empty (it did not exist then).
async function restoreAll(db, schema, data) {
  checkBackup(data, schema);
  const order = tableOrder(schema);
  let count = 0;
  await db.transaction(async tx => {
    const q = tx.quote;
    for (const name of [...order].reverse()) await tx.query(`DELETE FROM ${q(name)}`);
    for (const name of order) {
      const t = schema.get(name), rows = data.tables[name] || [];
      const cols = ['id', ...[...t.columns.keys()]];
      for (let i = 0; i < rows.length; i += 200) {
        const part = rows.slice(i, i + 200), vals = [];
        for (const r of part) {
          vals.push(Number(r.id));
          for (const c of t.columns.values()) vals.push(repo.toDb(tx, c, r[c.name]));
        }
        await tx.query(`INSERT INTO ${q(name)} (${cols.map(q).join(', ')}) VALUES ${part.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')}`, vals);
        count += part.length;
      }
    }
    if (data.settings && typeof data.settings === 'object') {
      await tx.query(`DELETE FROM ${q('clinic_settings')}`);
      for (const [k, v] of Object.entries(data.settings)) {
        await tx.query(`INSERT INTO ${q('clinic_settings')} (${q('setting_key')}, ${q('setting_value')}) VALUES (?, ?)`, [String(k), v == null ? null : String(v)]);
      }
    }
    await repo.syncIdCounters(tx, schema); // new rows carry on after the restored ids
  });
  return { rows: count };
}

async function writeBackup(db, schema, dir, { now = new Date(), tag = '' } = {}) {
  await fs.promises.mkdir(dir, { recursive: true });
  const name = backupName(now, tag), file = path.join(dir, name);
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(await dumpAll(db, schema)), 'utf8'));
  await fs.promises.writeFile(file + '.part', gz);
  await fs.promises.rename(file + '.part', file); // never a half-written backup under a real name
  return { name, size: gz.length };
}

async function listBackups(dir) {
  let names;
  try { names = await fs.promises.readdir(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const out = [];
  for (const name of names.filter(n => parseBackupName(n)).sort().reverse()) {
    const st = await fs.promises.stat(path.join(dir, name));
    out.push({ name, ...parseBackupName(name), size: st.size });
  }
  return out;
}

async function backupPath(dir, name) {
  if (!parseBackupName(name)) throw new repo.ApiError(404, 'ไม่พบไฟล์สำรองข้อมูลนี้', 'NOT_FOUND');
  const file = path.join(dir, name);
  try { await fs.promises.access(file); } catch (e) { throw new repo.ApiError(404, 'ไม่พบไฟล์สำรองข้อมูลนี้', 'NOT_FOUND'); }
  return file;
}

async function readBackup(dir, name) {
  const file = await backupPath(dir, name);
  try { return JSON.parse(zlib.gunzipSync(await fs.promises.readFile(file)).toString('utf8')); } catch (e) {
    throw new repo.ApiError(400, 'ไฟล์สำรองข้อมูลใช้ไม่ได้: เปิดไฟล์ไม่ได้ (ไฟล์อาจเสีย)', 'BAD_BACKUP');
  }
}

// Makes today's backup if there is none yet (a backup made just before a restore does not count),
// then drops the old ones. state.db is read now, so a database switched in the settings is the one backed up.
async function dailyBackup(state, schema, dir, { now = new Date(), keepDays = 30, keepMin = 3 } = {}) {
  const list = await listBackups(dir);
  const today = dayOf(now);
  let made = null;
  if (!list.some(b => b.date === today && b.tag !== 'before-restore')) made = (await writeBackup(state.db, schema, dir, { now })).name;
  const deleted = pickToDelete((await listBackups(dir)).map(b => b.name), today, keepDays, keepMin);
  for (const n of deleted) await fs.promises.unlink(path.join(dir, n)).catch(() => {});
  return { made, deleted };
}

module.exports = { backupName, parseBackupName, pickToDelete, dumpAll, restoreAll, writeBackup, listBackups, readBackup, backupPath, dailyBackup, KEEP_DAYS: 30 };
