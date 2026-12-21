'use strict';
// Integration tests against the database in DATABASE_URL (from .env).
// They only touch rows they create, and delete them again afterwards.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

let db, app, server, base;
const envFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-test-')), '.env');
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
  fs.writeFileSync(envFile, 'PORT=3000\nSEED_SAMPLE=true\nDATABASE_URL=old\n');
  app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});

after(async () => {
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  server.close();
  await app.locals.state.db.close();
  if (app.locals.state.db !== db) await db.close().catch(() => {});
});

// Rows the tests need, so they also pass on an empty database.
async function fixture() {
  const p = await call('POST', 'api/patients', { hn: 'TEST-FX-' + Date.now() + Math.random(), full_name: 'ทดสอบ ข้อมูลตั้งต้น', gender: 'หญิง' });
  created.push(['patients', p.data.id]);
  for (const d of ['2026-12-18 08:00:00', '2026-12-18 09:00:00']) {
    const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: d, symptoms: 'ไข้', diagnosis: 'ไข้หวัด', service_fee: 100, status: 'รอตรวจ' });
    created.push(['visits', v.data.id]);
  }
  const m = await call('POST', 'api/medicines', { drug_name: 'ยาทดสอบ', unit: 'เม็ด', price_per_unit: 2 });
  created.push(['medicines', m.data.id]);
  return { medicineId: m.data.id };
}
let FX;

test('list returns {rows,total} with filter, sort and paging', async () => {
  FX = await fixture();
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

  const rx = await call('POST', 'api/prescriptions', { visit_id: v.data.id, medicine_id: FX.medicineId, quantity: 3, usage_instruction: 'x', sticker_printed: false });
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

// ---------- database section of the settings page ----------
const dbadmin = require('../server/dbadmin');
const current = () => dbadmin.describeUrl(process.env.DATABASE_URL);

test('db status: shows connection details and row counts, never the password', async () => {
  const r = await call('GET', 'api/system/db');
  assert.equal(r.status, 200);
  const cur = current();
  assert.equal(r.data.connected, true);
  assert.equal(r.data.host, cur.host);
  assert.equal(r.data.database, cur.database);
  assert.equal(r.data.user, cur.user);
  assert.match(r.data.version, /^(PostgreSQL|MySQL) \d/);
  assert.equal(typeof r.data.tables.patients, 'number');
  assert.equal(r.data.canEdit, true, 'test client is on this machine');
  assert.equal('password' in r.data, false);
  // The password must not appear anywhere, unless it is so short or so plain
  // that it matches another field (e.g. user "sa" with password "sa").
  const pw = decodeURIComponent(new URL(process.env.DATABASE_URL).password);
  const others = [cur.user, cur.host, cur.database, String(cur.port), r.data.version];
  if (pw.length > 3 && !others.some(o => o.includes(pw))) assert.equal(JSON.stringify(r.data).includes(pw), false);
});

test('db test: wrong password, closed port and bad input give clear messages', async () => {
  const cur = current();
  const bad = await call('POST', 'api/system/db/test', { ...cur, password: 'definitely-wrong' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /รหัสผ่านไม่ถูกต้อง/);

  const closed = await call('POST', 'api/system/db/test', { ...cur, port: 1, password: '' });
  assert.equal(closed.status, 400);
  assert.match(closed.data.error, /ต่อไม่ได้/);

  assert.equal((await call('POST', 'api/system/db/test', { ...cur, port: 'abc' })).status, 400);
  assert.equal((await call('POST', 'api/system/db/test', { ...cur, host: 'evil host;' })).status, 400);
  assert.equal((await call('POST', 'api/system/db/test', { ...cur, type: 'oracle' })).status, 400);
});

test('db test: blank password reuses the current one', async () => {
  const ok = await call('POST', 'api/system/db/test', { ...current(), password: '' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.ok(ok.data.existingTables.includes('patients'));
});

test('db edit routes refuse other hosts and non-JSON bodies', async () => {
  // fetch() will not send a custom Host header, so use http.request.
  const rebindingStatus = await new Promise((resolve, reject) => {
    const req = require('http').request(base + 'api/system/db/test', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Host: 'evil.example' }
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end('{}');
  });
  assert.equal(rebindingStatus, 403);
  const simple = await fetch(base + 'api/system/db/test', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
  assert.equal(simple.status, 415);
  assert.equal(dbadmin.isLocalRequest({ socket: { remoteAddress: '192.168.1.20' }, headers: { host: 'localhost:3000' } }), false);
  assert.equal(dbadmin.isLocalRequest({ socket: { remoteAddress: '::1' }, headers: { host: 'localhost:3000' } }), true);
});

test('db switch: reconnects live, keeps serving, writes DATABASE_URL to .env', async () => {
  const oldDb = app.locals.state.db;
  const r = await call('PUT', 'api/system/db', { ...current(), password: '' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.status.connected, true);
  assert.notEqual(app.locals.state.db, oldDb, 'a new connection is in use');
  assert.equal((await call('GET', 'api/patients?limit=1')).status, 200);
  const env = fs.readFileSync(envFile, 'utf8');
  assert.match(env, /^PORT=3000$/m, 'other lines kept');
  assert.equal((env.match(/^DATABASE_URL=/gm) || []).length, 1);
  assert.match(env, /^# PREVIOUS .* DATABASE_URL=old$/m, 'old connection kept as a comment');
  assert.match(env, /^SEED_SAMPLE=false$/m, 'saved without sample data, so a restart must not seed');
});

test('db switch: a failed connection changes nothing', async () => {
  const before = app.locals.state.db;
  const envBefore = fs.readFileSync(envFile, 'utf8');
  const r = await call('PUT', 'api/system/db', { ...current(), password: 'definitely-wrong' });
  assert.equal(r.status, 400);
  assert.equal(app.locals.state.db, before);
  assert.equal(fs.readFileSync(envFile, 'utf8'), envBefore);
});

test('.env keeps the last 3 replaced connections as comments', () => {
  const f = path.join(path.dirname(envFile), 'rotate.env');
  fs.writeFileSync(f, 'A=1\nDATABASE_URL=u0\n');
  for (const u of ['u1', 'u2', 'u3', 'u4', 'u4']) dbadmin.writeEnvUrl(f, u);
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n');
  assert.deepEqual(lines.slice(0, 2), ['A=1', 'DATABASE_URL=u4']);
  assert.deepEqual(lines.slice(2).map(l => l.split('DATABASE_URL=')[1]), ['u3', 'u2', 'u1']);
});

// ---------- charge items (รายการค่าใช้จ่าย) ----------
test('charge items: price fills visit charges; an item in use cannot be deleted', async () => {
  const p = await call('POST', 'api/patients', { hn: 'TEST-CHG-' + Date.now(), full_name: 'ทดสอบ ค่าใช้จ่าย', gender: 'ชาย' });
  created.push(['patients', p.data.id]);
  const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-19 09:00:00', symptoms: 'แผล', diagnosis: 'แผลถลอก', service_fee: 200, status: 'รอตรวจ' });
  created.push(['visits', v.data.id]);
  const it = await call('POST', 'api/charge_items', { item_name: 'ทดสอบค่าทำแผล', price: 100, unit: 'ครั้ง', active: true });
  assert.equal(it.status, 201);
  created.push(['charge_items', it.data.id]);
  assert.equal(it.data.active, true);
  assert.equal(it.data.price, 100);

  const vc = await call('POST', 'api/visit_charges', { visit_id: v.data.id, charge_item_id: it.data.id, quantity: 2, unit_price: 100 });
  assert.equal(vc.status, 201);
  created.push(['visit_charges', vc.data.id]);
  const list = await call('GET', `api/visit_charges?visit_id=${v.data.id}`);
  assert.equal(list.data.total, 1);

  assert.equal((await call('DELETE', `api/charge_items/${it.data.id}`)).status, 409);
  assert.equal((await call('POST', 'api/visit_charges', { visit_id: v.data.id, charge_item_id: 99999999, quantity: 1, unit_price: 1 })).status, 400);
  const off = await call('PATCH', `api/charge_items/${it.data.id}`, { active: false });
  assert.equal(off.data.active, false);

  const pay = await call('POST', 'api/payments', { visit_id: v.data.id, receipt_no: 'TEST-RC', medicine_total: 0, service_total: 200, other_total: 200, discount: 0, grand_total: 400, method: 'เงินสด', paid_at: '2026-12-19 09:30:00' });
  assert.equal(pay.status, 201);
  created.push(['payments', pay.data.id]);
  assert.equal(pay.data.other_total, 200);

  // the receipt is final: no adding, changing or removing charges, nor the doctor's fee
  const add = await call('POST', 'api/visit_charges', { visit_id: v.data.id, charge_item_id: it.data.id, quantity: 1, unit_price: 100 });
  if (add.data && add.data.id) created.push(['visit_charges', add.data.id]);
  assert.equal(add.status, 409, JSON.stringify(add.data));
  assert.equal(add.data.code, 'PAID');
  assert.equal((await call('PUT', `api/visit_charges/${vc.data.id}`, { quantity: 5 })).status, 409);
  assert.equal((await call('DELETE', `api/visit_charges/${vc.data.id}`)).status, 409);
  assert.equal((await call('PUT', `api/visits/${v.data.id}`, { service_fee: 300 })).status, 409);
  // saving the visit form unchanged, or other fields, still works
  const same = await call('PUT', `api/visits/${v.data.id}`, { service_fee: 200, note: 'ติดตามแผล' });
  assert.equal(same.status, 200, JSON.stringify(same.data));
  assert.equal(same.data.note, 'ติดตามแผล');
});

test('appointments: own table, date range and id-list filters', async () => {
  const p = await call('POST', 'api/patients', { hn: 'TEST-APPT-' + Date.now(), full_name: 'ทดสอบ นัด', gender: 'หญิง' });
  created.push(['patients', p.data.id]);
  const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-19 09:00:00', symptoms: 'ความดัน', status: 'รอตรวจ' });
  created.push(['visits', v.data.id]);
  const ids = [];
  for (const [d, t] of [['2026-12-26', '09:30'], ['2027-01-19', null]]) {
    const a = await call('POST', 'api/appointments', { patient_id: p.data.id, visit_id: v.data.id, appt_date: d, appt_time: t, reason: 'ติดตามความดัน', status: 'นัดไว้' });
    assert.equal(a.status, 201, JSON.stringify(a.data));
    created.push(['appointments', a.data.id]); ids.push(a.data.id);
  }
  assert.equal((await call('POST', 'api/appointments', { patient_id: p.data.id, appt_date: '2026-12-26' })).status, 400); // status required

  const range = await call('GET', `api/appointments?patient_id=${p.data.id}&appt_date_from=2026-12-20&appt_date_to=2026-12-31`);
  assert.deepEqual(range.data.rows.map(r => r.id), [ids[0]]);
  assert.equal(range.data.rows[0].appt_time, '09:30');
  assert.equal((await call('GET', `api/appointments?patient_id=${p.data.id}&appt_date_from=2027-01-01`)).data.total, 1);

  const kept = await call('PUT', `api/appointments/${ids[0]}`, { status: 'มาตามนัด' });
  assert.equal(kept.data.status, 'มาตามนัด');
  assert.equal((await call('GET', `api/appointments?patient_id=${p.data.id}&status=นัดไว้`)).data.total, 1);

  // visit_id_in picks rows of the listed visits; an empty list picks none
  assert.equal((await call('GET', `api/appointments?visit_id_in=${v.data.id},99999999`)).data.total, 2);
  assert.equal((await call('GET', 'api/appointments?visit_id_in=')).data.total, 0);
  // the visit's own range filter works on datetimes
  const vr = await call('GET', `api/visits?patient_id=${p.data.id}&visit_date_from=2026-12-19 00:00:00&visit_date_to=2026-12-19 23:59:59`);
  assert.equal(vr.data.total, 1);
});

test('HN: a new patient without one gets YY-NNNNN, the run carrying on across years; duplicates are refused', async () => {
  const pre = repo.hnPrefix();
  const expect = await repo.nextHn(db);
  assert.match(expect, /^\d{2}-\d{5}$/);
  assert.ok(expect.startsWith(pre));
  const a = await call('POST', 'api/patients', { full_name: 'ทดสอบ HN อัตโนมัติ', gender: 'ชาย' });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  created.push(['patients', a.data.id]);
  assert.equal(a.data.hn, expect);
  const b = await call('POST', 'api/patients', { hn: '', full_name: 'ทดสอบ HN ถัดไป', gender: 'หญิง' });
  created.push(['patients', b.data.id]);
  assert.equal(Number(b.data.hn.slice(3)), Number(expect.slice(3)) + 1);
  // last year's higher run still counts: the run does not restart with the year
  const lastYear = String((Number(pre.slice(0, 2)) + 99) % 100).padStart(2, '0') + '-' + String(Number(b.data.hn.slice(3)) + 50).padStart(5, '0');
  const old = await call('POST', 'api/patients', { hn: lastYear, full_name: 'ทดสอบ HN ปีก่อน', gender: 'ชาย' });
  created.push(['patients', old.data.id]);
  const c = await call('POST', 'api/patients', { full_name: 'ทดสอบ HN ข้ามปี', gender: 'หญิง' });
  created.push(['patients', c.data.id]);
  assert.equal(c.data.hn, pre + String(Number(b.data.hn.slice(3)) + 51).padStart(5, '0'));
  const dup = await call('POST', 'api/patients', { hn: a.data.hn, full_name: 'ทดสอบ HN ซ้ำ', gender: 'ชาย' });
  if (dup.data && dup.data.id) created.push(['patients', dup.data.id]);
  assert.equal(dup.status, 409);
  assert.equal((await call('PUT', `api/patients/${b.data.id}`, { hn: a.data.hn })).status, 409);
});

test('visits: drugs handed over is its own status; status_in lists the unpaid ones', async () => {
  const p = await call('POST', 'api/patients', { full_name: 'ทดสอบ จ่ายยา', gender: 'ชาย' });
  created.push(['patients', p.data.id]);
  const ids = [];
  for (const st of ['ตรวจแล้ว รอจ่ายยา', 'ตรวจแล้ว จ่ายยาแล้ว', 'รอตรวจ']) {
    const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2026-12-19 10:00:00', symptoms: 'ไข้', diagnosis: 'ไข้หวัด', status: st });
    assert.equal(v.status, 201);
    created.push(['visits', v.data.id]); ids.push(v.data.id);
  }
  const put = await call('PUT', `api/visits/${ids[0]}`, { status: 'ตรวจแล้ว จ่ายยาแล้ว' });
  assert.equal(put.data.status, 'ตรวจแล้ว จ่ายยาแล้ว');
  const unpaid = await call('GET', `api/visits?patient_id=${p.data.id}&status_in=${encodeURIComponent('ตรวจแล้ว รอจ่ายยา,ตรวจแล้ว จ่ายยาแล้ว')}`);
  assert.equal(unpaid.data.total, 2);
});

test('visits: each gets the day\'s next queue number', async () => {
  const day = '2031-03-0' + (1 + Math.floor(Math.random() * 8)); // a day no other row uses
  const p = await call('POST', 'api/patients', { full_name: 'ทดสอบ คิว', gender: 'หญิง' });
  created.push(['patients', p.data.id]);
  const first = await repo.nextQueueNo(db, day + ' 08:00:00');
  const qs = [];
  for (const t of ['08:00:00', '08:10:00', '08:20:00']) {
    const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: `${day} ${t}`, symptoms: 'ไข้', status: 'รอตรวจ' });
    created.push(['visits', v.data.id]); qs.push(v.data.queue_no);
  }
  assert.deepEqual(qs, [first, first + 1, first + 2]);
  // another day starts again at 1 (if nothing else is there)
  const other = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: '2031-04-30 09:00:00', symptoms: 'ไข้', status: 'รอตรวจ' });
  created.push(['visits', other.data.id]);
  assert.equal(other.data.queue_no, await repo.nextQueueNo(db, '2031-04-30') - 1);
  // editing the visit keeps its number
  const ed = await call('PUT', `api/visits/${other.data.id}`, { symptoms: 'ไอ' });
  assert.equal(ed.data.queue_no, other.data.queue_no);
  // calling the queue stores the time, and the display can fetch patients by id list
  const called = await call('PUT', `api/visits/${other.data.id}`, { called_at: '2031-04-30 09:05:10' });
  assert.equal(called.data.called_at, '2031-04-30 09:05:10');
  assert.equal(called.data.queue_no, other.data.queue_no);
  const pl = await call('GET', `api/patients?id_in=${p.data.id},999999999`);
  assert.deepEqual(pl.data.rows.map(r => r.id), [p.data.id]);
});

test('ensureTables adds a column the schema gained after the table was made', async () => {
  const name = 'zz_migrate_test';
  const t = (cols) => new Map([[name, { name, pk: 'id', columns: new Map(cols.map(c => [c, { name: c, type: 'text' }])) }]]);
  await db.query(`DROP TABLE IF EXISTS ${db.quote(name)}`);
  try {
    await repo.ensureTables(db, t(['a']));
    await db.query(`INSERT INTO ${db.quote(name)} (${db.quote('a')}) VALUES (?)`, ['x']);
    await repo.ensureTables(db, t(['a', 'b']));
    const { rows } = await db.query(`SELECT ${db.quote('a')} AS a, ${db.quote('b')} AS b FROM ${db.quote(name)}`);
    assert.deepEqual(rows, [{ a: 'x', b: null }]);
  } finally {
    await db.query(`DROP TABLE IF EXISTS ${db.quote(name)}`);
  }
});

// ---------- nurse screening, then doctor ----------
test('visits: nurse saves screening without a diagnosis; the doctor adds it later', async () => {
  const p = await call('POST', 'api/patients', { hn: 'TEST-SCR-' + Date.now(), full_name: 'ทดสอบ ซักประวัติ', gender: 'หญิง' });
  created.push(['patients', p.data.id]);
  const v = await call('POST', 'api/visits', {
    patient_id: p.data.id, visit_date: '2026-12-19 09:00:00', symptoms: 'ไข้ 2 วัน', status: 'รอตรวจ',
    weight: 58.5, height: 160, temperature: 38.2, bp: '120/80', pulse: 96, resp_rate: 20,
    hpi: 'ไข้สูง หนาวสั่น', pmh: 'ความดันโลหิตสูง', nursing_note: 'เช็ดตัวลดไข้'
  });
  assert.equal(v.status, 201, JSON.stringify(v.data));
  created.push(['visits', v.data.id]);
  assert.equal(v.data.diagnosis, null);
  assert.equal(v.data.service_fee, null);
  assert.equal(v.data.weight, 58.5);
  assert.equal(v.data.temperature, 38.2);
  assert.equal(v.data.bp, '120/80');
  assert.equal(v.data.pulse, 96);
  assert.equal(v.data.hpi, 'ไข้สูง หนาวสั่น');

  const d = await call('PUT', `api/visits/${v.data.id}`, { physical_exam: 'คอแดง ทอนซิลโต', diagnosis: 'ต่อมทอนซิลอักเสบ', service_fee: 200, status: 'ตรวจแล้ว รอจ่ายยา' });
  assert.equal(d.status, 200);
  assert.equal(d.data.physical_exam, 'คอแดง ทอนซิลโต');
  assert.equal(d.data.diagnosis, 'ต่อมทอนซิลอักเสบ');
  assert.equal(d.data.nursing_note, 'เช็ดตัวลดไข้');
});

test('ensureTables drops NOT NULL from a column the schema no longer requires', async () => {
  const name = 'zz_nullable_test';
  const t = req => new Map([[name, { name, pk: 'id', columns: new Map([['a', { name: 'a', type: 'text', required: req }]]) }]]);
  await db.query(`DROP TABLE IF EXISTS ${db.quote(name)}`);
  try {
    await repo.ensureTables(db, t(true));
    await assert.rejects(db.query(`INSERT INTO ${db.quote(name)} (${db.quote('a')}) VALUES (NULL)`));
    await repo.ensureTables(db, t(false));
    await db.query(`INSERT INTO ${db.quote(name)} (${db.quote('a')}) VALUES (NULL)`);
  } finally {
    await db.query(`DROP TABLE IF EXISTS ${db.quote(name)}`);
  }
});

test('settings: quick phrases are a JSON object of string lists', async () => {
  const before = (await call('GET', 'api/settings')).data;
  const defaults = JSON.parse(before.quick_phrases);
  assert.ok(Array.isArray(defaults.physical_exam) && defaults.physical_exam.length, 'defaults have PE phrases');
  try {
    const ok = await call('PUT', 'api/settings', { quick_phrases: JSON.stringify({ physical_exam: ['คอแดง', ' ทอนซิลโต '] }) });
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.data.quick_phrases), { physical_exam: ['คอแดง', 'ทอนซิลโต'] }, 'trimmed');
    assert.equal((await call('PUT', 'api/settings', { quick_phrases: 'not json' })).status, 400);
    assert.equal((await call('PUT', 'api/settings', { quick_phrases: '[1,2]' })).status, 400);
    assert.equal((await call('PUT', 'api/settings', { quick_phrases: '{"pe":[1]}' })).status, 400);
  } finally {
    await call('PUT', 'api/settings', { quick_phrases: before.quick_phrases });
  }
});

test('prescriptions: one row per drug per visit', async () => {
  const p = await call('POST', 'api/patients', { hn: 'TEST-DUP-' + Date.now(), full_name: 'ทดสอบ ยาซ้ำ', gender: 'ชาย' });
  created.push(['patients', p.data.id]);
  const vs = [];
  for (const d of ['2026-12-19 09:00:00', '2026-12-19 10:00:00']) {
    const v = await call('POST', 'api/visits', { patient_id: p.data.id, visit_date: d, symptoms: 'ไข้', status: 'รอตรวจ' });
    created.push(['visits', v.data.id]); vs.push(v.data.id);
  }
  const ms = [];
  for (const n of ['ยาทดสอบซ้ำ ก', 'ยาทดสอบซ้ำ ข']) {
    const m = await call('POST', 'api/medicines', { drug_name: n, unit: 'เม็ด', price_per_unit: 1 });
    created.push(['medicines', m.data.id]); ms.push(m.data.id);
  }
  const rx = b => call('POST', 'api/prescriptions', Object.assign({ quantity: 1, usage_instruction: 'ครั้งละ 1 เม็ด', meal_timing: 'หลังอาหาร', sticker_printed: false }, b));

  const a = await rx({ visit_id: vs[0], medicine_id: ms[0] });
  assert.equal(a.status, 201);
  created.push(['prescriptions', a.data.id]);
  const dup = await rx({ visit_id: vs[0], medicine_id: ms[0], quantity: 5 });
  if (dup.data && dup.data.id) created.push(['prescriptions', dup.data.id]);
  assert.equal(dup.status, 409, JSON.stringify(dup.data));
  assert.equal(dup.data.code, 'DUPLICATE');
  assert.match(dup.data.error, /มียานี้ในการตรวจนี้แล้ว/);
  assert.equal((await call('GET', `api/prescriptions?visit_id=${vs[0]}`)).data.total, 1);

  // the same drug in another visit, and another drug in this visit, are fine
  const other = await rx({ visit_id: vs[1], medicine_id: ms[0] });
  assert.equal(other.status, 201);
  created.push(['prescriptions', other.data.id]);
  const b = await rx({ visit_id: vs[0], medicine_id: ms[1] });
  assert.equal(b.status, 201);
  created.push(['prescriptions', b.data.id]);

  // editing a row into a drug the visit already has is refused; editing its own fields is not
  assert.equal((await call('PUT', `api/prescriptions/${b.data.id}`, { medicine_id: ms[0] })).status, 409);
  assert.equal((await call('PUT', `api/prescriptions/${other.data.id}`, { visit_id: vs[0] })).status, 409);
  const q = await call('PUT', `api/prescriptions/${a.data.id}`, { quantity: 3, medicine_id: ms[0], visit_id: vs[0] });
  assert.equal(q.status, 200);
  assert.equal(q.data.quantity, 3);
});

test('system/db lists the server LAN addresses for other computers in the clinic', async () => {
  const r = await call('GET', 'api/system/db');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.lan), JSON.stringify(r.data));
  for (const u of r.data.lan) assert.match(u, /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+$/);
});
