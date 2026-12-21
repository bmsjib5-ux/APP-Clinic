'use strict';
// Drug barcodes and the scan endpoint. Runs against DATABASE_URL and deletes
// every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

let db, app, server, base;
const created = [];
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}
const keep = (table, r) => { if (r && r.data && r.data.id) created.push([table, r.data.id]); return r; };

let P, V, M, M2;
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  P = keep('patients', await call('POST', 'api/patients', { hn: 'TEST-SC-' + Date.now(), full_name: 'ทดสอบ สแกนยา', gender: 'ชาย' })).data.id;
  V = keep('visits', await call('POST', 'api/visits', { patient_id: P, visit_date: '2026-12-18 08:00:00', symptoms: 'ไข้', diagnosis: 'ทดสอบ', service_fee: 100, status: 'ตรวจแล้ว รอจ่ายยา' })).data.id;
  M = keep('medicines', await call('POST', 'api/medicines', { drug_name: 'ยาสแกนทดสอบ', unit: 'เม็ด', price_per_unit: 2, default_usage: 'ครั้งละ 1 เม็ด' })).data.id;
  M2 = keep('medicines', await call('POST', 'api/medicines', { drug_name: 'ยาไม่มีวิธีใช้', unit: 'เม็ด', price_per_unit: 1 })).data.id;
});
after(async () => {
  // prescriptions made by scans are not in `created`: remove them first
  const rx = await call('GET', `api/prescriptions?visit_id=${V}&limit=100`);
  for (const r of (rx.data && rx.data.rows) || []) await call('DELETE', `api/prescriptions/${r.id}`);
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  server.close();
  await db.close();
});
const code = s => 'TEST-BC-' + s + '-' + Date.now();

test('a barcode is trimmed when saved and must be unique across drugs', async () => {
  const c = code('U');
  const a = keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: '  ' + c + '\r\n', qty_per_scan: 1 }));
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.equal(a.data.barcode, c);
  const b = keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M2, barcode: c, qty_per_scan: 1 }));
  assert.equal(b.status, 409);
  assert.equal(b.data.code, 'DUPLICATE');
  assert.match(b.data.error, /บาร์โค้ดนี้ใช้กับยาอื่นแล้ว/);
  const z = keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: code('Z'), qty_per_scan: 0 }));
  assert.equal(z.status, 400);
});

test('scan adds qty_per_scan, and scanning again adds to the same row', async () => {
  const c = code('A');
  keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: c, qty_per_scan: 10, note: 'ถุง 10 เม็ด' }));
  const a = await call('POST', `api/visits/${V}/scan`, { barcode: c + '\n' });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.equal(a.data.created, true);
  assert.equal(a.data.added, 10);
  assert.equal(a.data.prescription.quantity, 10);
  assert.equal(a.data.prescription.usage_instruction, 'ครั้งละ 1 เม็ด');
  assert.equal(a.data.medicine.id, M);
  await call('PUT', `api/prescriptions/${a.data.prescription.id}`, { sticker_printed: true });
  const b = await call('POST', `api/visits/${V}/scan`, { barcode: c });
  assert.equal(b.data.created, false);
  assert.equal(b.data.prescription.id, a.data.prescription.id);
  assert.equal(b.data.prescription.quantity, 20);
  assert.equal(b.data.prescription.sticker_printed, false);
});

test('two barcodes of one drug and parallel scans land in one row', async () => {
  const v2 = keep('visits', await call('POST', 'api/visits', { patient_id: P, visit_date: '2026-12-18 09:00:00', symptoms: 'ไข้', diagnosis: 'ทดสอบ', service_fee: 0, status: 'ตรวจแล้ว รอจ่ายยา' })).data.id;
  const c1 = code('P1'), c2 = code('P2');
  keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: c1, qty_per_scan: 1 }));
  keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: c2, qty_per_scan: 5 }));
  const rs = await Promise.all([c1, c1, c2].map(c => call('POST', `api/visits/${v2}/scan`, { barcode: c })));
  for (const r of rs) assert.equal(r.status, 200, JSON.stringify(r.data));
  const rx = await call('GET', `api/prescriptions?visit_id=${v2}`);
  assert.equal(rx.data.total, 1);
  assert.equal(rx.data.rows[0].quantity, 7);
  await call('DELETE', `api/prescriptions/${rx.data.rows[0].id}`);
});

test('scan errors: unknown barcode, drug without usage, paid visit', async () => {
  const u = await call('POST', `api/visits/${V}/scan`, { barcode: 'NO-SUCH-' + Date.now() });
  assert.equal(u.status, 404);
  assert.equal(u.data.code, 'NO_BARCODE');

  const c = code('N');
  keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M2, barcode: c, qty_per_scan: 3 }));
  const n = await call('POST', `api/visits/${V}/scan`, { barcode: c });
  assert.equal(n.status, 422);
  assert.equal(n.data.code, 'NO_USAGE');
  assert.equal(n.data.medicine_id, M2);
  assert.equal(n.data.added, 3);

  const v3 = keep('visits', await call('POST', 'api/visits', { patient_id: P, visit_date: '2026-12-18 10:00:00', symptoms: 'ไข้', diagnosis: 'ทดสอบ', service_fee: 50, status: 'ชำระเงินแล้ว' })).data.id;
  keep('payments', await call('POST', 'api/payments', { visit_id: v3, receipt_no: 'TEST-SC-RC', medicine_total: 0, service_total: 50, other_total: 0, discount: 0, grand_total: 50, method: 'เงินสด', paid_at: '2026-12-18 10:30:00' }));
  const c2 = code('PD');
  keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: c2, qty_per_scan: 1 }));
  const p = await call('POST', `api/visits/${v3}/scan`, { barcode: c2 });
  assert.equal(p.status, 409);
  assert.equal(p.data.code, 'PAID');
  assert.equal((await call('GET', `api/prescriptions?visit_id=${v3}`)).data.total, 0);
});
