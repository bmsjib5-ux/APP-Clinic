'use strict';
// Thai ID card (ข้อ 10): what the card's chip returns, turned into a patient's details; the 13-digit
// number checked and kept once per patient. The API part runs against DATABASE_URL and deletes
// every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { cidValid, cidDigits, formatCid, tis620, parseCard } = require('../idcard-rules');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

// TIS-620 as the card stores it: Thai letters at 0xA1–0xFB, ASCII as is, padded with spaces
const enc = (s, len) => {
  const b = [...s].map(c => { const u = c.codePointAt(0); return u >= 0x0E01 && u <= 0x0E5B ? u - 0x0D60 : u; });
  while (len && b.length < len) b.push(0x20);
  return Buffer.from(b).toString('hex');
};
// a number with a correct check digit, from 12 digits
const withCheck = d12 => d12 + (11 - [...d12].reduce((s, d, i) => s + Number(d) * (13 - i), 0) % 11) % 10;
const CID = withCheck('110170012345');

test('cidValid: 13 digits whose last is the check digit; dashes and spaces are allowed', () => {
  assert.equal(cidValid(CID), true);
  assert.equal(cidValid(formatCid(CID)), true);
  assert.equal(formatCid(CID), `${CID[0]}-${CID.slice(1, 5)}-${CID.slice(5, 10)}-${CID.slice(10, 12)}-${CID[12]}`);
  const wrong = CID.slice(0, 12) + ((Number(CID[12]) + 1) % 10);
  assert.equal(cidValid(wrong), false);
  assert.equal(cidValid('12345'), false);
  assert.equal(cidDigits(' 1-1017 '), '11017');
});

test('tis620: Thai and ASCII bytes back to text', () => {
  assert.equal(tis620(Buffer.from(enc('นาย#สมชาย##ใจดี'), 'hex')), 'นาย#สมชาย##ใจดี');
});

test('parseCard: name without the everyday title, child titles kept, gender, birth date in A.D., address', () => {
  const card = parseCard({
    cid: enc(CID), th: enc('นาย#สมชาย##ใจดี', 100), en: enc('Mr.#Somchai##Jaidee', 100), dob: enc('25230315'), gender: enc('1'),
    address: enc('99/1#หมู่ที่ 4###ตำบลบางรัก#อำเภอเมืองนนทบุรี#จังหวัดนนทบุรี', 160)
  });
  assert.deepEqual(card, {
    citizen_id: CID, title: 'นาย', first_name: 'สมชาย', last_name: 'ใจดี', full_name: 'สมชาย ใจดี', name_en: 'Mr. Somchai Jaidee',
    gender: 'ชาย', birth_date: '1980-03-15', address: '99/1 หมู่ที่ 4 ตำบลบางรัก อำเภอเมืองนนทบุรี จังหวัดนนทบุรี'
  });
  const kid = parseCard({ cid: enc(CID), th: enc('ด.ญ.#มะลิ##รักดี'), dob: enc('25600000'), gender: enc('2') });
  assert.equal(kid.full_name, 'ด.ญ.มะลิ รักดี');
  assert.equal(kid.gender, 'หญิง');
  assert.equal(kid.birth_date, null, 'a card with no day or month of birth gives no date rather than a wrong one');
  assert.throws(() => parseCard({ cid: enc('1234567890123'), th: enc('นาย#ก##ข') }), /เลขบัตร/);
});

// ---------- API ----------
let db, server, base;
const made = [];
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  server = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null }).listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  for (const [t, id] of made.reverse()) await call('DELETE', `api/${t}/${id}`);
  server.close();
  await db.close();
});

test('API: the ID number is kept as digits, checked, once per patient, and found by search', async () => {
  const cid = withCheck('3' + String(Date.now()).slice(-11)); // a number no real patient has
  const bad = await call('POST', 'api/patients', { full_name: 'ทดสอบบัตร', gender: 'ชาย', citizen_id: cid.slice(0, 12) + ((Number(cid[12]) + 1) % 10) });
  if (bad.status === 201) made.push(['patients', bad.data.id]);
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /เลขบัตรประชาชน/);
  const p = await call('POST', 'api/patients', { full_name: 'ทดสอบบัตร', gender: 'ชาย', citizen_id: formatCid(cid) });
  assert.equal(p.status, 201);
  made.push(['patients', p.data.id]);
  assert.equal(p.data.citizen_id, cid);
  const dup = await call('POST', 'api/patients', { full_name: 'ทดสอบบัตรซ้ำ', gender: 'ชาย', citizen_id: cid });
  assert.equal(dup.status, 409);
  if (dup.data && dup.data.id) made.push(['patients', dup.data.id]);
  assert.match(dup.data.error, /เลขบัตร/);
  const found = await call('GET', `api/patients?citizen_id=${cid}`);
  assert.deepEqual(found.data.rows.map(r => r.id), [p.data.id]);
  const none = await call('POST', 'api/patients', { full_name: 'ทดสอบไม่มีบัตร', gender: 'หญิง', citizen_id: '' });
  assert.equal(none.status, 201, 'the number stays optional');
  made.push(['patients', none.data.id]);
  assert.equal(none.data.citizen_id, null);
});

test('API: reading the card says plainly what is wrong when it cannot', async () => {
  const r = await call('GET', 'api/idcard');
  if (r.status === 200) { assert.ok(cidValid(r.data.citizen_id)); return; } // a reader with a card in it
  assert.ok([501, 503, 422, 502].includes(r.status), 'status ' + r.status);
  assert.match(r.data.error, /[ก-๙]/, 'in Thai');
  assert.ok(r.data.code);
});

test('readCard: a read card becomes patient details; each problem becomes its own Thai message', async () => {
  const { readCard } = require('../server/idcard');
  const card = await readCard({ run: async () => ({ reader: 'Reader 0', fields: { cid: enc(CID), th: enc('นางสาว#มาลี##ศรีสุข'), dob: enc('25350101'), gender: enc('2') } }) });
  assert.equal(card.full_name, 'มาลี ศรีสุข');
  assert.equal(card.birth_date, '1992-01-01');
  assert.equal(card.reader, 'Reader 0');
  for (const [code, status] of [['NO_READER', 503], ['NO_CARD', 422], ['BUSY', 503], ['WHATEVER', 502]]) {
    await assert.rejects(readCard({ run: async () => ({ error: code, detail: 'test' }) }),
      e => e.status === status && /[ก-๙]/.test(e.message) && e.code === (code === 'WHATEVER' ? 'READ_FAIL' : code));
  }
});
