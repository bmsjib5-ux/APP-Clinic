'use strict';
// Files attached to a visit (e.g. a photo of the doctor's handwritten sheet).
// Kept in the clinic database as base64, so one backup holds everything.
// Lists never carry the file data; it is served by itself from getFile.
const { ApiError } = require('./repo');

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const META_COLS = ['id', 'visit_id', 'file_name', 'mime', 'size', 'created_at'];

const pad = n => String(n).padStart(2, '0');
function nowLocal(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const meta = r => ({ id: Number(r.id), visit_id: Number(r.visit_id), file_name: r.file_name, mime: r.mime, size: Number(r.size), created_at: r.created_at });
const cols = db => META_COLS.map(c => db.quote(c)).join(', ');

async function listFiles(db, visitId) {
  const q = db.quote;
  const { rows } = await db.query(`SELECT ${cols(db)} FROM ${q('visit_files')} WHERE ${q('visit_id')} = ? ORDER BY ${q('id')}`, [Number(visitId)]);
  return rows.map(meta);
}

async function addFile(db, visitId, body) {
  const q = db.quote, vid = Number(visitId);
  const { file_name, mime, data } = body || {};
  if (!Number.isInteger(vid) || !(await db.query(`SELECT ${q('id')} FROM ${q('visits')} WHERE ${q('id')} = ?`, [vid])).rows.length) {
    throw new ApiError(404, 'ไม่พบการตรวจนี้', 'NOT_FOUND');
  }
  if (!TYPES.has(mime)) throw new ApiError(415, 'แนบได้เฉพาะรูปภาพ (JPG, PNG) หรือไฟล์ PDF', 'BAD_TYPE');
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length) throw new ApiError(400, 'ไฟล์ว่างเปล่า', 'EMPTY');
  if (buf.length > MAX_BYTES) throw new ApiError(413, 'ไฟล์ใหญ่เกิน 5 MB', 'TOO_LARGE');
  const name = String(file_name || 'ไฟล์แนบ').replace(/[\\/\r\n]/g, '_').slice(0, 200);
  const row = [vid, name, mime, buf.length, buf.toString('base64'), nowLocal()];
  const sql = `INSERT INTO ${q('visit_files')} (${['visit_id', 'file_name', 'mime', 'size', 'data', 'created_at'].map(q).join(', ')}) VALUES (?, ?, ?, ?, ?, ?)`;
  const res = await db.query(db.dialect === 'pg' ? sql + ` RETURNING ${q('id')}` : sql, row);
  const id = db.dialect === 'pg' ? res.rows[0].id : res.insertId;
  return meta({ id, visit_id: vid, file_name: name, mime, size: buf.length, created_at: row[5] });
}

async function getFile(db, id) {
  const q = db.quote, n = Number(id);
  const r = Number.isInteger(n) && (await db.query(`SELECT * FROM ${q('visit_files')} WHERE ${q('id')} = ?`, [n])).rows[0];
  if (!r) throw new ApiError(404, 'ไม่พบไฟล์', 'NOT_FOUND');
  return { mime: r.mime, file_name: r.file_name, buffer: Buffer.from(r.data, 'base64') };
}

async function removeFile(db, id) {
  const q = db.quote, n = Number(id);
  const res = Number.isInteger(n) ? await db.query(`DELETE FROM ${q('visit_files')} WHERE ${q('id')} = ?`, [n]) : { affected: 0 };
  if (!res.affected) throw new ApiError(404, 'ไม่พบไฟล์', 'NOT_FOUND');
  return { ok: true };
}

// {visitId: count} for the visits that have files
async function countFiles(db, visitIds) {
  const ids = [...new Set(String(visitIds || '').split(',').map(Number).filter(Number.isInteger))].slice(0, 1000);
  if (!ids.length) return {};
  const q = db.quote;
  const { rows } = await db.query(`SELECT ${q('visit_id')} AS v, COUNT(*) AS n FROM ${q('visit_files')} WHERE ${q('visit_id')} IN (${ids.map(() => '?').join(', ')}) GROUP BY ${q('visit_id')}`, ids);
  return Object.fromEntries(rows.map(r => [Number(r.v), Number(r.n)]));
}

module.exports = { listFiles, addFile, getFile, removeFile, countFiles, MAX_BYTES };
