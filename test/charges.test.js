'use strict';
// Charges added by themselves (ข้อ 7): a charge item can be added to every new visit, or when the
// visit's notes come to mention one of its words. The API part runs against DATABASE_URL and deletes
// every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { autoCharges, wordsOf, visitText } = require('../charge-rules');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

const neb = { id: 3, item_name: 'ค่าพ่นยา', price: 150, active: true, auto_words: 'พ่นยา, Nebulizer' };
const fee = { id: 9, item_name: 'ค่าบริการทางการแพทย์', price: 50, active: true, auto_all: true };
const off = { id: 4, item_name: 'ค่าทำแผล', price: 100, active: false, auto_words: 'ทำแผล' };
const ids = r => r.map(x => x.item.id);

test('wordsOf: comma, semicolon or new line; tidy; two letters or more', () => {
  assert.deepEqual(wordsOf(neb), ['พ่นยา', 'nebulizer']);
  assert.deepEqual(wordsOf({ auto_words: ' ทำแผล ;ล้างแผล\nก, ,' }), ['ทำแผล', 'ล้างแผล']);
  assert.deepEqual(wordsOf({}), []);
});

test('visitText: only what happened at this visit (not history or the next appointment)', () => {
  const t = visitText({ symptoms: 'ไอ', nursing_note: 'พ่นยา 1 ครั้ง', physical_exam: 'wheeze', diagnosis: 'Asthma', pmh: 'เคยทำแผล', hpi: 'x', note: 'นัดทำแผล' });
  assert.match(t, /พ่นยา/);
  assert.match(t, /asthma/);
  assert.doesNotMatch(t, /ทำแผล/);
});

test('autoCharges: a new visit gets every-visit items and items whose word it mentions', () => {
  const r = autoCharges([neb, fee, off], null, { nursing_note: 'ให้ NEBULIZER 1 ครั้ง', diagnosis: 'ทำแผล' }, []);
  assert.deepEqual(ids(r), [3, 9], 'inactive items are never added');
  assert.equal(r.find(x => x.item.id === 3).why, 'nebulizer');
  assert.equal(r.find(x => x.item.id === 9).why, 'ทุกการตรวจ');
});

test('autoCharges: on a later save, only a word that newly appears adds its item', () => {
  const before = { nursing_note: 'วัดสัญญาณชีพ' };
  assert.deepEqual(ids(autoCharges([neb, fee], before, { nursing_note: 'วัดสัญญาณชีพ พ่นยา 1 ครั้ง' }, [])), [3], 'every-visit items are for new visits only');
  const had = { nursing_note: 'พ่นยา 1 ครั้ง' };
  assert.deepEqual(ids(autoCharges([neb], had, { nursing_note: 'พ่นยา 1 ครั้ง อาการดีขึ้น' }, [])), [], 'removed by hand: not brought back');
  assert.deepEqual(ids(autoCharges([neb], before, { nursing_note: 'พ่นยา' }, [3])), [], 'already on the visit');
  assert.deepEqual(ids(autoCharges([neb], before, { status: 'รอตรวจ' }, [])), [], 'notes not sent: nothing to compare');
});

// ---------- API ----------
let db, app, server, base;
const created = [];
async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  for (const [table, id] of created.reverse()) {
    if (table === 'visits') { // charges the server added by itself go first
      const vc = await call('GET', `api/visit_charges?visit_id=${id}&limit=100`);
      for (const r of (vc.data && vc.data.rows) || []) await call('DELETE', `api/visit_charges/${r.id}`);
    }
    await call('DELETE', `api/${table}/${id}`);
  }
  server.close();
  await db.close();
});

test('API: the server adds a charge when a visit mentions its word, once, and never to a paid visit', async () => {
  const word = 'คำทดสอบ' + Date.now(); // a word no real visit says, so nothing else picks this item up
  const item = await call('POST', 'api/charge_items', { item_name: 'ค่าทดสอบอัตโนมัติ ' + word, price: 77, unit: 'ครั้ง', active: true, auto_words: word });
  assert.equal(item.status, 201);
  created.push(['charge_items', item.data.id]);
  const p = await call('POST', 'api/patients', { full_name: 'ผู้ป่วยทดสอบค่าบริการ', gender: 'หญิง' });
  created.push(['patients', p.data.id]);
  const charges = async vid => (await call('GET', `api/visit_charges?visit_id=${vid}&charge_item_id=${item.data.id}&limit=10`)).data.rows;

  const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-21 09:00:00', symptoms: 'ทดสอบ ' + word, status: 'รอตรวจ' });
  assert.equal(v.status, 201);
  created.push(['visits', v.data.id]);
  const first = await charges(v.data.id);
  assert.equal(first.length, 1, 'added when the visit is made');
  assert.equal(Number(first[0].unit_price), 77);
  assert.equal(first[0].quantity, 1);
  assert.deepEqual(v.data.auto_added, ['ค่าทดสอบอัตโนมัติ ' + word], 'the reply says what was added');

  await call('DELETE', `api/visit_charges/${first[0].id}`);
  const again = await call('PUT', `api/visits/${v.data.id}`, { symptoms: 'ทดสอบ ' + word + ' อาการดีขึ้น' });
  assert.equal(again.status, 200);
  assert.equal((await charges(v.data.id)).length, 0, 'removed by hand stays removed while the word was already there');

  const v2 = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-21 10:00:00', symptoms: 'ไอ', status: 'รอตรวจ' });
  created.push(['visits', v2.data.id]);
  assert.equal((await charges(v2.data.id)).length, 0);
  const pay = await call('POST', 'api/payments', { visit_id: v2.data.id, receipt_no: 'TEST-' + Date.now(), medicine_total: 0, service_total: 0, grand_total: 0, method: 'เงินสด', paid_at: '2026-12-21 10:30:00' });
  assert.equal(pay.status, 201);
  created.push(['payments', pay.data.id]);
  const paidSave = await call('PUT', `api/visits/${v2.data.id}`, { nursing_note: word });
  assert.equal(paidSave.status, 200, 'saving the notes of a paid visit still works');
  assert.equal((await charges(v2.data.id)).length, 0, 'a paid receipt is final: nothing added');

  const v3 = await call('PUT', `api/visits/${v.data.id}`, { symptoms: 'ไอ' });
  assert.equal(v3.status, 200);
  await call('PUT', `api/visits/${v.data.id}`, { symptoms: 'ไอ', physical_exam: word });
  assert.equal((await charges(v.data.id)).length, 1, 'the word coming back later adds it again');
});
