'use strict';
// Integration tests against the database in DATABASE_URL (the local one
// from `npm run db`). They only touch rows they create, and delete them
// again afterwards.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

let db, server, base;
const created = [];

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}

before(async () => {
  assert.ok(process.env.DATABASE_URL, 'set DATABASE_URL (run `npm run db` first)');
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  await require('../server/settings').ensureSettingsTable(db);
  server = createApp(db, schema).listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});

after(async () => {
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  server.close();
  await db.close();
});

test('list returns {rows,total} with filter, sort and paging', async () => {
  const all = await call('GET', 'api/visits?limit=1');
  assert.equal(all.status, 200);
  assert.ok(all.data.total >= 1);
  assert.equal(all.data.rows.length, 1);

  const waiting = await call('GET', 'api/visits?status=' + encodeURIComponent('รอตรวจ') + '&sort=visit_date&order=desc&limit=50');
  assert.ok(waiting.data.rows.every(r => r.status === 'รอตรวจ'));
  const dates = waiting.data.rows.map(r => r.visit_date);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

test('create → get → update → delete round trip keeps types', async () => {
  const p = await call('POST', 'api/patients', { hn: 'HN-T001', full_name: 'ทดสอบ ระบบ', gender: 'ชาย', birth_date: '', phone: '000' });
  assert.equal(p.status, 201);
  created.push(['patients', p.data.id]);
  assert.equal(p.data.birth_date, null, 'empty date stored as NULL');

  const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-18T10:05', symptoms: 'ไข้', diagnosis: 'ไข้หวัด', service_fee: '150.5', status: 'รอตรวจ' });
  assert.equal(v.status, 201);
  created.push(['visits', v.data.id]);
  assert.equal(v.data.visit_date, '2026-12-18 10:05:00');
  assert.equal(v.data.service_fee, 150.5);

  const rx = await call('POST', 'api/prescriptions', { visit_id: v.data.id, medicine_id: 1, quantity: 3, usage_instruction: 'x', sticker_printed: false });
  assert.equal(rx.status, 201);
  created.push(['prescriptions', rx.data.id]);
  assert.equal(rx.data.sticker_printed, false);

  const up = await call('PUT', `api/prescriptions/${rx.data.id}`, { sticker_printed: true });
  assert.equal(up.data.sticker_printed, true);
  assert.equal(up.data.quantity, 3, 'update merges, other fields kept');
});

test('deleting a patient who has visits is refused with 409', async () => {
  const p = await call('POST', 'api/patients', { hn: 'HN-T002', full_name: 'มีประวัติ', gender: 'หญิง' });
  created.push(['patients', p.data.id]);
  const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-18 09:00:00', symptoms: 'a', diagnosis: 'b', service_fee: 0, status: 'รอตรวจ' });
  created.push(['visits', v.data.id]);
  const del = await call('DELETE', `api/patients/${p.data.id}`);
  assert.equal(del.status, 409);
  assert.match(del.data.error, /ลบไม่ได้/);
});

test('q search treats % and _ literally', async () => {
  const p = await call('POST', 'api/patients', { hn: 'HN-T100%', full_name: 'เปอร์เซ็นต์ ทดสอบ', gender: 'ชาย' });
  created.push(['patients', p.data.id]);
  const hit = await call('GET', 'api/patients?q=' + encodeURIComponent('T100%'));
  assert.ok(hit.data.rows.some(r => r.id === p.data.id));
  const all = await call('GET', 'api/patients?q=%25');
  assert.ok(all.data.rows.every(r => Object.values(r).some(v => typeof v === 'string' && v.includes('%'))));
});

test('unknown table, column or sort never reaches SQL', async () => {
  assert.equal((await call('GET', 'api/users')).status, 404);
  assert.equal((await call('GET', 'api/patients?password=1')).status, 400);
  assert.equal((await call('GET', 'api/patients?sort=' + encodeURIComponent('id; DROP TABLE patients'))).status, 400);
  assert.equal((await call('GET', 'api/patients/abc')).status, 404);
});

test('required fields and bad numbers are rejected', async () => {
  const r = await call('POST', 'api/patients', { hn: 'HN-T003', gender: 'ชาย' });
  assert.equal(r.status, 400);
  const n = await call('POST', 'api/medicines', { drug_name: 'x', unit: 'เม็ด', price_per_unit: 'abc' });
  assert.equal(n.status, 400);
});

test('private files are not served', async () => {
  for (const f of ['data.db', '.env', 'server/db.js', 'package.json', 'db-schema.json']) {
    const res = await fetch(base + f);
    assert.equal(res.status, 404, f);
  }
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(base + 'assets/clinic-header.png')).status, 200);
});

test('settings: defaults, save, validation; restores what was there', async () => {
  const before = (await call('GET', 'api/settings')).data;
  assert.ok(before.clinic_name, 'clinic_name always has a value');
  try {
    const saved = await call('PUT', 'api/settings', {
      clinic_name: '  คลินิกทดสอบ  ', clinic_phone: '043-000000', default_service_fee: '250', not_a_setting: 'x'
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.clinic_name, 'คลินิกทดสอบ', 'trimmed');
    assert.equal(saved.data.default_service_fee, 250);
    assert.equal('not_a_setting' in saved.data, false, 'unknown keys ignored');
    assert.equal(saved.data.receipt_footer, before.receipt_footer, 'keys not sent stay as they were');

    assert.equal((await call('GET', 'api/settings')).data.clinic_phone, '043-000000');
    assert.equal((await call('PUT', 'api/settings', { default_service_fee: '' })).data.default_service_fee, null);

    assert.equal((await call('PUT', 'api/settings', { clinic_name: '   ' })).status, 400);
    assert.equal((await call('PUT', 'api/settings', { default_service_fee: 'abc' })).status, 400);
    assert.equal((await call('PUT', 'api/settings', { default_service_fee: -5 })).status, 400);
    assert.equal((await call('PUT', 'api/settings', { clinic_tax_id: '1'.repeat(31) })).status, 400);
    assert.equal((await call('PUT', 'api/settings', [1, 2])).status, 400);
  } finally {
    await call('PUT', 'api/settings', before);
  }
  assert.deepEqual((await call('GET', 'api/settings')).data, before);
});
