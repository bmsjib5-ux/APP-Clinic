'use strict';
// Drug quantity from the usage text × days, and drug sets (ชุดยาตามโรค). The API part runs against
// DATABASE_URL and deletes every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { rxQty, setMatches, cleanSetItems } = require('../rx-rules');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

test('rxQty: dose × times a day × days, rounded up', () => {
  assert.equal(rxQty('ครั้งละ 1 เม็ด วันละ 3 ครั้ง', 'เม็ด', 5), 15);
  assert.equal(rxQty('ครั้งละ 1 แคปซูล วันละ 3 ครั้ง', 'แคปซูล', 7), 21);
  assert.equal(rxQty('ครั้งละ 2 เม็ด วันละ 2 ครั้ง หลังอาหาร', 'เม็ด', 3), 12);
  assert.equal(rxQty('ครั้งละ 1/2 เม็ด วันละ 1 ครั้ง', 'เม็ด', 5), 3);
  assert.equal(rxQty('ครั้งละครึ่งเม็ด วันละ 2 ครั้ง', 'เม็ด', 3), 3);
  assert.equal(rxQty('ครั้งละ 1-2 เม็ด วันละ 3 ครั้ง', 'เม็ด', 2), 12, 'a range gives enough for the larger dose');
  assert.equal(rxQty('ครั้งละ 1 เม็ด ทุก 6 ชั่วโมง', 'เม็ด', 2), 8);
  assert.equal(rxQty('ครั้งละ 1 เม็ด เช้า เย็น', 'เม็ด', 5), 10);
  assert.equal(rxQty('ครั้งละ 1 เม็ด เช้า กลางวัน เย็น ก่อนนอน', 'เม็ด', 1), 4);
  assert.equal(rxQty('ครั้งละ 1 เม็ด ก่อนนอน', 'เม็ด', 7), 7);
  assert.equal(rxQty('ครั้งละ 1 เม็ด วันละครั้ง', 'เม็ด', 30), 30);
  assert.equal(rxQty('ครั้งละ ๑ เม็ด วันละ ๓ ครั้ง', 'เม็ด', 2), 6, 'Thai digits');
  assert.equal(rxQty('ครั้งละ 1 ซอง วันละ 2 ครั้ง', 'ซอง', '3'), 6, 'days typed as text');
});

test('rxQty: no number when it cannot be worked out safely', () => {
  assert.equal(rxQty('ครั้งละ 1-2 เม็ด ทุก 4-6 ชั่วโมง เวลามีไข้หรือปวด', 'เม็ด', 3), null, 'as needed');
  assert.equal(rxQty('ครั้งละ 1 เม็ด เมื่อมีอาการ', 'เม็ด', 3), null, 'as needed');
  assert.equal(rxQty('ครั้งละ 1 ช้อนชา วันละ 3 ครั้ง', 'ขวด', 5), null, 'spoons from a bottle');
  assert.equal(rxQty('ทาบางๆ บริเวณที่เป็น วันละ 2 ครั้ง', 'หลอด', 5), null);
  assert.equal(rxQty('ครั้งละ 1 เม็ด', 'เม็ด', 5), null, 'how often is missing');
  assert.equal(rxQty('วันละ 2 ครั้ง', 'เม็ด', 5), null, 'how much is missing');
  for (const d of [0, '', null, undefined, -2, 'x']) assert.equal(rxQty('ครั้งละ 1 เม็ด วันละ 3 ครั้ง', 'เม็ด', d), null, String(d));
  assert.equal(rxQty('', 'เม็ด', 5), null);
});

test('setMatches: the set name or one of its words appears in the diagnosis', () => {
  const cold = { set_name: 'ไข้หวัด', diagnosis: 'ไข้หวัด, หวัด' };
  assert.ok(setMatches(cold, 'ไข้หวัดธรรมดา'));
  assert.ok(setMatches(cold, 'หวัด เจ็บคอเล็กน้อย'));
  assert.ok(!setMatches(cold, 'ท้องเสีย'));
  assert.ok(!setMatches(cold, ''));
  assert.ok(setMatches({ set_name: 'คออักเสบ', diagnosis: 'คออักเสบ; Pharyngitis' }, 'Acute PHARYNGITIS'));
  assert.ok(!setMatches({ set_name: 'ก', diagnosis: '' }, 'กระเพาะ'), 'a one-letter word matches nothing');
});

test('cleanSetItems: tidy rows, clear messages for bad ones', () => {
  assert.deepEqual(cleanSetItems('[{"medicine_id":"2","quantity":"15","usage_instruction":" ครั้งละ 1 แคปซูล ","meal_timing":"","x":1}]'),
    [{ medicine_id: 2, quantity: 15, usage_instruction: 'ครั้งละ 1 แคปซูล', meal_timing: null }]);
  const bad = (items, re) => assert.throws(() => cleanSetItems(items), re);
  bad([], /อย่างน้อย 1 รายการ/);
  bad('not json', /อย่างน้อย 1 รายการ/);
  bad([{ medicine_id: '', quantity: 1, usage_instruction: 'x' }], /เลือกยา/);
  bad([{ medicine_id: 1, quantity: 0, usage_instruction: 'x' }], /จำนวน/);
  bad([{ medicine_id: 1, quantity: 1.5, usage_instruction: 'x' }], /จำนวน/);
  bad([{ medicine_id: 1, quantity: 1, usage_instruction: ' ' }], /วิธีใช้/);
  bad([{ medicine_id: 1, quantity: 1, usage_instruction: 'x', meal_timing: 'ตอนเที่ยงคืน' }], /เวลาทาน/);
  bad([{ medicine_id: 1, quantity: 1, usage_instruction: 'x' }, { medicine_id: 1, quantity: 2, usage_instruction: 'y' }], /ซ้ำ/);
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
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  server.close();
  await db.close();
});

test('API: a drug set is saved tidy, checked, and its name used once', async () => {
  const m = await call('POST', 'api/medicines', { drug_name: 'ยาชุดทดสอบ', unit: 'เม็ด', price_per_unit: 1, default_usage: 'ครั้งละ 1 เม็ด วันละ 3 ครั้ง' });
  created.push(['medicines', m.data.id]);
  const name = 'ชุดทดสอบ ' + Date.now();
  const s = await call('POST', 'api/drug_sets', { set_name: '  ' + name + ' ', diagnosis: 'ทดสอบ', days: 3,
    items: [{ medicine_id: m.data.id, quantity: 9, usage_instruction: 'ครั้งละ 1 เม็ด วันละ 3 ครั้ง', meal_timing: 'หลังอาหาร' }] });
  assert.equal(s.status, 201);
  created.push(['drug_sets', s.data.id]);
  assert.equal(s.data.set_name, name);
  assert.deepEqual(JSON.parse(s.data.items), [{ medicine_id: m.data.id, quantity: 9, usage_instruction: 'ครั้งละ 1 เม็ด วันละ 3 ครั้ง', meal_timing: 'หลังอาหาร' }]);

  const dup = await call('POST', 'api/drug_sets', { set_name: name, items: s.data.items });
  assert.equal(dup.status, 409);
  const empty = await call('POST', 'api/drug_sets', { set_name: name + ' 2', items: [] });
  assert.equal(empty.status, 400);
  assert.match(empty.data.error, /อย่างน้อย 1 รายการ/);
  const badPut = await call('PUT', `api/drug_sets/${s.data.id}`, { items: [{ medicine_id: m.data.id, quantity: -1, usage_instruction: 'x' }] });
  assert.equal(badPut.status, 400);
  const rename = await call('PUT', `api/drug_sets/${s.data.id}`, { set_name: name + ' ใหม่' });
  assert.equal(rename.status, 200, 'changing only the name keeps the drugs');
  assert.equal(JSON.parse(rename.data.items).length, 1);
});
