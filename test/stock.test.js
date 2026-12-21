'use strict';
// Stock: a visit's drugs leave the shelf once it is dispensed (จ่ายยาแล้ว) or paid, and come back
// if that is undone, the quantity changes or the drug is removed. The API part runs against
// DATABASE_URL and deletes every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { stockMoves, lowStock } = require('../stock-rules');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

const [WAIT, RX, DISP, PAID] = ['รอตรวจ', 'ตรวจแล้ว รอจ่ายยา', 'ตรวจแล้ว จ่ายยาแล้ว', 'ชำระเงินแล้ว'];

test('stockMoves: nothing leaves before the drugs are handed over', () => {
  assert.deepEqual(stockMoves(WAIT, [{ id: 1, medicine_id: 5, quantity: 10, stock_out: 0 }]), []);
  assert.deepEqual(stockMoves(RX, [{ id: 1, medicine_id: 5, quantity: 10, stock_out: null }]), []);
});

test('stockMoves: dispensed or paid takes the quantity out, once', () => {
  assert.deepEqual(stockMoves(DISP, [{ id: 1, medicine_id: 5, quantity: 10, stock_out: 0 }]), [{ id: 1, medicine_id: 5, target: 10, delta: 10 }]);
  assert.deepEqual(stockMoves(PAID, [{ id: 1, medicine_id: 5, quantity: 10, stock_out: 10 }]), [], 'already taken out');
  assert.deepEqual(stockMoves(DISP, [{ id: 1, medicine_id: 5, quantity: 15, stock_out: 10 }]), [{ id: 1, medicine_id: 5, target: 15, delta: 5 }]);
});

test('stockMoves: moving back to รอจ่ายยา puts it back', () => {
  assert.deepEqual(stockMoves(RX, [{ id: 1, medicine_id: 5, quantity: 10, stock_out: 10 }]), [{ id: 1, medicine_id: 5, target: 0, delta: -10 }]);
});

test('lowStock: at or under its own level, or out of stock when no level is set', () => {
  const meds = [
    { id: 1, stock_qty: 5, min_stock: 10 }, { id: 2, stock_qty: 10, min_stock: 10 }, { id: 3, stock_qty: 11, min_stock: 10 },
    { id: 4, stock_qty: 0, min_stock: null }, { id: 5, stock_qty: 3, min_stock: null }, { id: 6, stock_qty: -2, min_stock: '' },
    { id: 7, stock_qty: null, min_stock: 10 }
  ];
  assert.deepEqual(lowStock(meds).map(m => m.id), [1, 2, 4, 6]);
});

// ---------- through the API ----------
let db, app, server, base;
const created = [];
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}
const keep = (table, r) => { if (r && r.data && r.data.id) created.push([table, r.data.id]); return r; };
const stockOf = async id => (await call('GET', `api/medicines/${id}`)).data.stock_qty;

let P, V, M, M2;
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  P = keep('patients', await call('POST', 'api/patients', { hn: 'TEST-ST-' + Date.now(), full_name: 'ทดสอบ สต็อกยา', gender: 'หญิง' })).data.id;
  V = keep('visits', await call('POST', 'api/visits', { patient_id: P, visit_date: '2026-12-18 08:00:00', symptoms: 'ไข้', diagnosis: 'ทดสอบ', service_fee: 100, status: RX })).data.id;
  M = keep('medicines', await call('POST', 'api/medicines', { drug_name: 'ยาสต็อกทดสอบ', unit: 'เม็ด', price_per_unit: 1, default_usage: 'ครั้งละ 1 เม็ด', stock_qty: 100 })).data.id;
  M2 = keep('medicines', await call('POST', 'api/medicines', { drug_name: 'ยาไม่นับสต็อก', unit: 'เม็ด', price_per_unit: 1 })).data.id;
});
after(async () => {
  const rx = await call('GET', `api/prescriptions?visit_id=${V}&limit=100`);
  for (const r of (rx.data && rx.data.rows) || []) await call('DELETE', `api/prescriptions/${r.id}`);
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  server.close();
  await db.close();
});

test('API: stock follows the visit through dispensing, changes and undo', async () => {
  const rx = (await call('POST', 'api/prescriptions', { visit_id: V, medicine_id: M, quantity: 10, usage_instruction: 'x', sticker_printed: false })).data;
  assert.equal(await stockOf(M), 100, 'ordering alone does not take stock');

  await call('PUT', `api/visits/${V}`, { status: DISP });
  assert.equal(await stockOf(M), 90, 'dispensed: 10 out');
  await call('PUT', `api/visits/${V}`, { status: DISP });
  assert.equal(await stockOf(M), 90, 'saving again does not take it twice');

  await call('PUT', `api/prescriptions/${rx.id}`, { quantity: 15 });
  assert.equal(await stockOf(M), 85, 'quantity raised after dispensing: 5 more out');

  await call('PUT', `api/visits/${V}`, { status: RX });
  assert.equal(await stockOf(M), 100, 'undone: all back');

  await call('PUT', `api/visits/${V}`, { status: PAID });
  assert.equal(await stockOf(M), 85, 'paid: out');

  await call('DELETE', `api/prescriptions/${rx.id}`);
  assert.equal(await stockOf(M), 100, 'drug removed: back on the shelf');
  await call('PUT', `api/visits/${V}`, { status: RX });
});

test('API: a drug added to a visit already dispensed is taken out at once; untracked stock stays empty', async () => {
  await call('PUT', `api/visits/${V}`, { status: DISP });
  const a = (await call('POST', 'api/prescriptions', { visit_id: V, medicine_id: M, quantity: 4, usage_instruction: 'x', sticker_printed: false })).data;
  const b = (await call('POST', 'api/prescriptions', { visit_id: V, medicine_id: M2, quantity: 4, usage_instruction: 'x', sticker_printed: false })).data;
  assert.equal(await stockOf(M), 96);
  assert.equal(await stockOf(M2), null, 'no stock count kept for this drug: nothing to take from');
  await call('PUT', `api/visits/${V}`, { status: RX });
  assert.equal(await stockOf(M), 100);
  await call('DELETE', `api/prescriptions/${a.id}`);
  await call('DELETE', `api/prescriptions/${b.id}`);
});

test('API: the page cannot set what was taken out', async () => {
  const r = (await call('POST', 'api/prescriptions', { visit_id: V, medicine_id: M, quantity: 2, usage_instruction: 'x', sticker_printed: false, stock_out: 50 })).data;
  assert.equal(Number(r.stock_out || 0), 0);
  await call('PUT', `api/prescriptions/${r.id}`, { stock_out: 99 });
  assert.equal(Number((await call('GET', `api/prescriptions/${r.id}`)).data.stock_out || 0), 0);
  await call('DELETE', `api/prescriptions/${r.id}`);
  assert.equal(await stockOf(M), 100);
});

test('API: a scanned drug for a dispensed visit is taken out too', async () => {
  const bc = keep('medicine_barcodes', await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: 'TEST-ST-' + Date.now(), qty_per_scan: 3 })).data;
  await call('PUT', `api/visits/${V}`, { status: DISP });
  const s = await call('POST', `api/visits/${V}/scan`, { barcode: bc.barcode });
  assert.equal(s.status, 200);
  assert.equal(await stockOf(M), 97);
  await call('PUT', `api/visits/${V}`, { status: RX });
  assert.equal(await stockOf(M), 100);
});
