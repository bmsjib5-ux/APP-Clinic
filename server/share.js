'use strict';
// Sending one visit's result to the results service (results/), so the patient can open
// it on their phone. Only the payload built here leaves the clinic.
const crypto = require('crypto');
const { ApiError } = require('./repo');
const { getSettings } = require('./settings');

// Render's free plan sleeps when idle and takes up to ~50 s to wake: wait long enough for that.
const TIMEOUT_MS = 70000;
const OFFLINE = 'ส่งผลไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต';
const pad = n => String(n).padStart(2, '0');
const nowLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const fingerprint = payload => crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
// links served by this clinic computer (server/local-results.js): they open only on the clinic Wi-Fi
const isLocal = () => process.env.RESULTS_LOCAL_MODE === '1';
const isTrue = v => v === true || v === 1 || v === '1' || v === 't' || v === 'true';

function config() {
  const url = String(process.env.RESULTS_URL || '').trim().replace(/\/+$/, ''), key = String(process.env.RESULTS_KEY || '').trim();
  if (!url || !key) throw new ApiError(503, 'ยังไม่ได้ตั้งค่าบริการส่งผล — ใส่ RESULTS_URL และ RESULTS_KEY ในไฟล์ .env ของเครื่องเซิร์ฟเวอร์ แล้วเริ่มโปรแกรมใหม่', 'NO_RESULTS_CONFIG');
  return { url, key };
}

async function one(db, table, id) {
  const n = Number(id);
  if (!Number.isInteger(n)) return null;
  return (await db.query(`SELECT * FROM ${db.quote(table)} WHERE ${db.quote('id')} = ?`, [n])).rows[0] || null;
}
async function rowsOf(db, table, col, val, order = 'id') {
  const q = db.quote;
  return (await db.query(`SELECT * FROM ${q(table)} WHERE ${q(col)} = ? ORDER BY ${q(order)}`, [val])).rows;
}

// What the patient sees. Never the nursing note, PE, history, vital signs, allergies or files.
async function buildPayload(db, visitId) {
  const q = db.quote;
  const v = await one(db, 'visits', visitId);
  if (!v) throw new ApiError(404, 'ไม่พบการตรวจนี้', 'NOT_FOUND');
  const p = (await one(db, 'patients', v.patient_id)) || {};
  const set = await getSettings(db);
  const meds = new Map();
  const rx = await rowsOf(db, 'prescriptions', 'visit_id', v.id);
  for (const r of rx) if (!meds.has(Number(r.medicine_id))) meds.set(Number(r.medicine_id), (await one(db, 'medicines', r.medicine_id)) || {});
  const drugs = rx.map(r => {
    const m = meds.get(Number(r.medicine_id));
    return { name: m.drug_name || 'ยา', strength: m.strength || '', quantity: Number(r.quantity) || 0, unit: m.unit || '', usage: r.usage_instruction || '', meal_timing: r.meal_timing || '', warning: m.warning || '' };
  });

  let receipt = null;
  const pay = (await db.query(`SELECT * FROM ${q('payments')} WHERE ${q('visit_id')} = ? ORDER BY ${q('paid_at')} DESC, ${q('id')} DESC`, [v.id])).rows[0];
  if (pay) {
    const lines = rx.map(r => {
      const m = meds.get(Number(r.medicine_id)), price = Number(m.price_per_unit || 0);
      return { name: `${m.drug_name || 'ยา'}${m.strength ? ' ' + m.strength : ''}`, qty: Number(r.quantity) || 0, unit: m.unit || '', sub: price * (Number(r.quantity) || 0) };
    });
    for (const c of await rowsOf(db, 'visit_charges', 'visit_id', v.id)) {
      const it = (await one(db, 'charge_items', c.charge_item_id)) || {};
      lines.push({ name: it.item_name || 'ค่าใช้จ่าย', qty: Number(c.quantity) || 0, unit: it.unit || '', sub: Number(c.unit_price || 0) * (Number(c.quantity) || 0) });
    }
    receipt = { lines, service_total: Number(pay.service_total || 0), other_total: Number(pay.other_total || 0), discount: Number(pay.discount || 0), grand_total: Number(pay.grand_total || 0), receipt_no: pay.receipt_no || '', paid_at: pay.paid_at || '' };
  }

  const today = nowLocal().slice(0, 10);
  const appt = (await db.query(`SELECT * FROM ${q('appointments')} WHERE ${q('patient_id')} = ? AND ${q('appt_date')} >= ? AND ${q('status')} = ? ORDER BY ${q('appt_date')}, ${q('appt_time')}`, [v.patient_id, today, 'นัดไว้'])).rows[0];

  return {
    clinic: { name: set.clinic_name || '', address: set.clinic_address || '', phone: set.clinic_phone || '' },
    patient: { full_name: p.full_name || '', hn: p.hn || '' },
    visit_date: v.visit_date || '',
    diagnosis: v.diagnosis || '',
    drugs,
    receipt,
    next_appt: appt ? { date: appt.appt_date, time: appt.appt_time ? String(appt.appt_time).slice(0, 5) : '', reason: appt.reason || '' } : null,
  };
}

async function callService(fetchFn, method, url, key, body) {
  try {
    const res = await fetchFn(url, { method, headers: { Authorization: 'Bearer ' + key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    return { status: res.status, data };
  } catch (e) {
    return { status: 0, error: e };
  }
}

async function liveRows(db, visitId) {
  return (await rowsOf(db, 'result_shares', 'visit_id', Number(visitId))).filter(r => !isTrue(r.revoked));
}

// Revokes this visit's live links on the service, and marks each one revoked here only once the
// service has confirmed it. A link the service could not be told about stays live here, so staff
// are never told a link is closed while a patient (or whoever got it) can still open it.
async function revokeShare(db, visitId, { url, key, fetch: fetchFn = globalThis.fetch } = {}) {
  const rows = await liveRows(db, visitId);
  if (rows.length && !(url && key)) config(); // throws 503 with the setup message
  for (const r of rows) {
    const out = await callService(fetchFn, 'DELETE', `${url}/v1/shares/${encodeURIComponent(r.token)}`, key);
    if (out.status !== 200 && out.status !== 404) {
      console.error(`ยกเลิกลิงก์ผลตรวจที่บริการส่งผลไม่สำเร็จ (visit ${visitId}):`, out.error ? out.error.message : out.status);
      throw new ApiError(502, 'ยกเลิกลิงก์ไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต แล้วลองอีกครั้ง', 'RESULTS_UNAVAILABLE');
    }
    await db.query(`UPDATE ${db.quote('result_shares')} SET ${db.quote('revoked')} = ? WHERE ${db.quote('id')} = ?`, [true, r.id]);
  }
  return { ok: true, revoked: rows.length };
}

async function shareVisit(db, visitId, { url, key, fetch: fetchFn = globalThis.fetch } = {}) {
  const v = await one(db, 'visits', visitId);
  if (!v) throw new ApiError(404, 'ไม่พบการตรวจนี้', 'NOT_FOUND');
  if (!String(v.diagnosis || '').trim()) throw new ApiError(422, 'กรุณาบันทึกการวินิจฉัยก่อนส่งผล', 'NO_DIAGNOSIS');
  const p = await one(db, 'patients', v.patient_id);
  const birth = p && String(p.birth_date || '').trim();
  if (!birth) throw new ApiError(422, 'กรุณากรอกวันเกิดผู้ป่วยก่อนส่งผล', 'NO_BIRTH');
  const payload = await buildPayload(db, v.id);

  // one live link per visit: close the old one first (needs the service too; nothing changes if it can't)
  try { await revokeShare(db, v.id, { url, key, fetch: fetchFn }); }
  catch (e) { if (e.status === 502) throw new ApiError(502, OFFLINE, 'RESULTS_UNAVAILABLE'); throw e; }
  const out = await callService(fetchFn, 'POST', `${url}/v1/shares`, key, { payload, birth_date: birth.slice(0, 10), expires_days: 7 });
  if (out.status !== 201 || !out.data || !out.data.token) {
    if (out.status) console.error('บริการส่งผลตอบกลับ', out.status, out.data && out.data.error);
    throw new ApiError(502, out.status === 401 ? 'ส่งผลไม่สำเร็จ — RESULTS_KEY ไม่ตรงกับบริการส่งผล' : OFFLINE, 'RESULTS_UNAVAILABLE');
  }
  // keep a record of the new link
  const sent_at = nowLocal();
  const q = db.quote;
  await db.query(`INSERT INTO ${q('result_shares')} (${['visit_id', 'token', 'url', 'expires_at', 'sent_at', 'payload_hash', 'revoked'].map(q).join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [v.id, out.data.token, out.data.url, out.data.expires_at, sent_at, fingerprint(payload), false]);
  return { url: out.data.url, expires_at: out.data.expires_at, sent_at, local: isLocal() };
}

// The live link of a visit, or null. `changed`: what would be sent now differs from what was sent
// (diagnosis, drugs, payment, next appointment...). Unknown counts as changed.
async function getShare(db, visitId) {
  const rows = await liveRows(db, visitId);
  const r = rows[rows.length - 1];
  if (!r) return null;
  const changed = !r.payload_hash || r.payload_hash !== fingerprint(await buildPayload(db, r.visit_id));
  return { url: r.url, expires_at: r.expires_at, sent_at: r.sent_at, expired: String(r.expires_at || '') <= nowLocal(), changed, local: isLocal() };
}

module.exports = { buildPayload, shareVisit, revokeShare, getShare, config };
