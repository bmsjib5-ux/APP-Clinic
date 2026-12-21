'use strict';
// Sending a visit's result from the clinic server to the results service (stubbed here
// by the real results app on a local port). Deletes every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');
const { createResultsApp, ensureResultsTable } = require('../results/app');
const { buildPayload } = require('../server/share');

const KEY = 'share-test-' + Math.random().toString(36).slice(2);
let db, server, base, rs, rsBase;
const created = [];
async function call(method, path, body, url = base) {
  const res = await fetch(url + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}
const keep = (table, r) => { if (r && r.data && r.data.id) created.push([table, r.data.id]); return r; };
const q = n => db.quote(n);
const shareRows = async v => (await db.query(`SELECT * FROM ${q('result_shares')} WHERE ${q('visit_id')} = ? ORDER BY ${q('id')}`, [v])).rows;
const tokenOf = u => u.split('/r/')[1];

let P, P2, V, V2, V3, M;
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  await ensureResultsTable(db);
  rs = createResultsApp(db, { key: KEY, publicUrl: 'http://results.test' }).listen(0);
  rsBase = `http://127.0.0.1:${rs.address().port}/`;
  const app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  P = keep('patients', await call('POST', 'api/patients', { hn: 'TEST-SH-' + Date.now(), full_name: 'ทดสอบ ส่งผล', gender: 'หญิง', birth_date: '1987-05-20', drug_allergy: 'ความลับ-แพ้ยา' })).data.id;
  P2 = keep('patients', await call('POST', 'api/patients', { hn: 'TEST-SH2-' + Date.now(), full_name: 'ทดสอบ ไม่มีวันเกิด', gender: 'ชาย' })).data.id;
  M = keep('medicines', await call('POST', 'api/medicines', { drug_name: 'ยาส่งผลทดสอบ', strength: '500 มก.', unit: 'เม็ด', price_per_unit: 2, default_usage: 'ครั้งละ 1 เม็ด', warning: 'อาจง่วง' })).data.id;
  const visit = (p, extra) => call('POST', 'api/visits', { patient_id: p, visit_date: '2026-12-21 09:00:00', symptoms: 'ไข้', service_fee: 100, status: 'ตรวจแล้ว รอจ่ายยา',
    nursing_note: 'ความลับ-พยาบาล', physical_exam: 'ความลับ-PE', hpi: 'ความลับ-HPI', pmh: 'ความลับ-PMH', vital_signs: 'ความลับ-VS', ...extra });
  V = keep('visits', await visit(P, { diagnosis: 'ไข้หวัด' })).data.id;
  V2 = keep('visits', await visit(P, { diagnosis: '' })).data.id;
  V3 = keep('visits', await visit(P2, { diagnosis: 'ไข้หวัด' })).data.id;
  keep('prescriptions', await call('POST', 'api/prescriptions', { visit_id: V, medicine_id: M, quantity: 10, usage_instruction: 'ครั้งละ 1 เม็ด', meal_timing: 'หลังอาหาร' }));
  keep('appointments', await call('POST', 'api/appointments', { patient_id: P, appt_date: '2099-01-05', appt_time: '10:00', reason: 'ติดตามอาการ', status: 'นัดไว้' }));
  process.env.RESULTS_URL = rsBase;
  process.env.RESULTS_KEY = KEY;
});
after(async () => {
  for (const v of [V, V2, V3]) {
    for (const r of await shareRows(v)) await db.query(`DELETE FROM ${q('rs_shares')} WHERE ${q('token')} = ?`, [r.token]);
    await db.query(`DELETE FROM ${q('result_shares')} WHERE ${q('visit_id')} = ?`, [v]);
  }
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  delete process.env.RESULTS_URL; delete process.env.RESULTS_KEY;
  server.close(); rs.close();
  await db.close();
});

test('the payload holds the result and nothing private', async () => {
  const p = await buildPayload(db, V);
  assert.deepEqual(Object.keys(p).sort(), ['clinic', 'diagnosis', 'drugs', 'next_appt', 'patient', 'receipt', 'visit_date'].sort());
  assert.deepEqual(Object.keys(p.clinic).sort(), ['address', 'name', 'phone']);
  assert.deepEqual(Object.keys(p.patient).sort(), ['full_name', 'hn']);
  assert.equal(p.diagnosis, 'ไข้หวัด');
  assert.equal(p.visit_date, '2026-12-21 09:00:00');
  assert.deepEqual(p.drugs, [{ name: 'ยาส่งผลทดสอบ', strength: '500 มก.', quantity: 10, unit: 'เม็ด', usage: 'ครั้งละ 1 เม็ด', meal_timing: 'หลังอาหาร', warning: 'อาจง่วง' }]);
  assert.equal(p.receipt, null, 'not paid yet');
  assert.deepEqual(p.next_appt, { date: '2099-01-05', time: '10:00', reason: 'ติดตามอาการ' });
  const text = JSON.stringify(p);
  for (const secret of ['ความลับ', 'nursing_note', 'physical_exam', 'hpi', 'pmh', 'vital_signs', 'birth_date', 'drug_allergy', 'data']) assert.ok(!text.includes(secret), secret);
});

test('send, then open the link with the birth date', async () => {
  const r = await call('POST', `api/visits/${V}/share`);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.match(r.data.url, /^http:\/\/results\.test\/r\/[A-Za-z0-9_-]{22}$/);
  assert.ok(r.data.expires_at && r.data.sent_at);
  const live = await call('GET', `api/visits/${V}/share`);
  assert.equal(live.data.url, r.data.url);
  const open = await call('POST', `r/${tokenOf(r.data.url)}/open`, { birth_date: '20/05/2530' }, rsBase);
  assert.equal(open.status, 200);
  assert.equal(open.data.payload.patient.full_name, 'ทดสอบ ส่งผล');
});

test('sending again revokes the first link; DELETE revokes the live one', async () => {
  const a = await call('POST', `api/visits/${V}/share`);
  const b = await call('POST', `api/visits/${V}/share`);
  assert.equal(b.status, 201);
  assert.equal((await call('POST', `r/${tokenOf(a.data.url)}/open`, { birth_date: '1987-05-20' }, rsBase)).status, 410);
  assert.equal((await call('POST', `r/${tokenOf(b.data.url)}/open`, { birth_date: '1987-05-20' }, rsBase)).status, 200);
  assert.equal((await shareRows(V)).filter(r => !r.revoked || r.revoked === '0' || r.revoked === 0).length, 1, 'one live link per visit');
  assert.equal((await call('DELETE', `api/visits/${V}/share`)).status, 200);
  assert.equal((await call('POST', `r/${tokenOf(b.data.url)}/open`, { birth_date: '1987-05-20' }, rsBase)).status, 410);
  assert.equal((await call('GET', `api/visits/${V}/share`)).data, null);
});

test('a result needs a diagnosis and a birth date', async () => {
  const noDx = await call('POST', `api/visits/${V2}/share`);
  assert.equal(noDx.status, 422);
  assert.equal(noDx.data.code, 'NO_DIAGNOSIS');
  const noBirth = await call('POST', `api/visits/${V3}/share`);
  assert.equal(noBirth.status, 422);
  assert.equal(noBirth.data.error, 'กรุณากรอกวันเกิดผู้ป่วยก่อนส่งผล');
  assert.equal((await call('POST', 'api/visits/999999999/share')).status, 404);
});

test('no internet: 502 and nothing saved; no settings: 503', async () => {
  const closed = require('http').createServer().listen(0);
  const port = closed.address().port;
  await new Promise(r => closed.close(r));
  const before = (await shareRows(V)).length;
  process.env.RESULTS_URL = `http://127.0.0.1:${port}/`;
  try {
    const r = await call('POST', `api/visits/${V}/share`);
    assert.equal(r.status, 502);
    assert.equal(r.data.error, 'ส่งผลไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต');
    assert.equal((await shareRows(V)).length, before);
    delete process.env.RESULTS_URL;
    const n = await call('POST', `api/visits/${V}/share`);
    assert.equal(n.status, 503);
    assert.equal(n.data.code, 'NO_RESULTS_CONFIG');
  } finally { process.env.RESULTS_URL = rsBase; }
});

test('the live link says when the result changed after sending', async () => {
  const sent = await call('POST', `api/visits/${V}/share`);
  assert.equal(sent.status, 201);
  assert.equal((await call('GET', `api/visits/${V}/share`)).data.changed, false);
  await call('PUT', `api/visits/${V}`, { diagnosis: 'ไข้หวัดใหญ่' });
  try {
    assert.equal((await call('GET', `api/visits/${V}/share`)).data.changed, true);
    const pv = await call('GET', `api/visits/${V}/share/preview`);
    assert.equal(pv.status, 200);
    assert.equal(pv.data.diagnosis, 'ไข้หวัดใหญ่');
    assert.ok(!JSON.stringify(pv.data).includes('ความลับ'));
  } finally { await call('PUT', `api/visits/${V}`, { diagnosis: 'ไข้หวัด' }); }
});

test('revoking with no internet fails loudly and keeps the link live until it works', async () => {
  const sent = await call('POST', `api/visits/${V}/share`);
  assert.equal(sent.status, 201);
  const closed = require('http').createServer().listen(0);
  const port = closed.address().port;
  await new Promise(r => closed.close(r));
  process.env.RESULTS_URL = `http://127.0.0.1:${port}/`;
  try {
    const r = await call('DELETE', `api/visits/${V}/share`);
    assert.equal(r.status, 502);
    assert.equal(r.data.error, 'ยกเลิกลิงก์ไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต แล้วลองอีกครั้ง');
    const again = await call('POST', `api/visits/${V}/share`);
    assert.equal(again.status, 502, 'sending again cannot revoke the old link either');
    delete process.env.RESULTS_URL;
    assert.equal((await call('DELETE', `api/visits/${V}/share`)).status, 503);
  } finally { process.env.RESULTS_URL = rsBase; }
  assert.equal((await call('GET', `api/visits/${V}/share`)).data.url, sent.data.url, 'still live here');
  assert.equal((await call('POST', `r/${tokenOf(sent.data.url)}/open`, { birth_date: '1987-05-20' }, rsBase)).status, 200, 'and still open there');
  assert.equal((await call('DELETE', `api/visits/${V}/share`)).status, 200);
  assert.equal((await call('POST', `r/${tokenOf(sent.data.url)}/open`, { birth_date: '1987-05-20' }, rsBase)).status, 410);
  assert.equal((await call('GET', `api/visits/${V}/share`)).data, null);
});
