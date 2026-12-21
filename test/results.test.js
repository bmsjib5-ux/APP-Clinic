'use strict';
// The results service (results/): patient links checked by birth date.
// Runs against DATABASE_URL (its own rs_shares table) and deletes every row it creates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../server/db');
const { createResultsApp, ensureResultsTable, normBirth } = require('../results/app');

const KEY = 'test-key-' + Math.random().toString(36).slice(2);
let db, server, base, clock = new Date();
const tokens = [];

async function call(method, path, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = text; }
  return { status: res.status, data };
}
const auth = { Authorization: 'Bearer ' + KEY };
const PAYLOAD = { clinic: { name: 'คลินิกทดสอบ' }, patient: { full_name: 'ทดสอบ ผลออนไลน์', hn: 'T-1' }, visit: { visit_date: '2026-12-21 09:00:00', diagnosis: 'ไข้หวัด' }, drugs: [] };
async function share(extra = {}) {
  const r = await call('POST', 'v1/shares', { payload: PAYLOAD, birth_date: '1987-05-20', expires_days: 7, ...extra }, auth);
  if (r.data && r.data.token) tokens.push(r.data.token);
  return r;
}

before(async () => {
  db = await connect(process.env.DATABASE_URL);
  await ensureResultsTable(db);
  const app = createResultsApp(db, { key: KEY, publicUrl: 'https://results.example', now: () => clock });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  for (const t of tokens) await db.query(`DELETE FROM ${db.quote('rs_shares')} WHERE ${db.quote('token')} = ?`, [t]);
  server.close();
  await db.close();
});

test('normBirth reads Christian and Buddhist years', () => {
  assert.equal(normBirth('1987-05-20'), '1987-05-20');
  assert.equal(normBirth('2530-05-20'), '1987-05-20');
  assert.equal(normBirth('20/05/2530'), '1987-05-20');
  assert.equal(normBirth('20/5/1987'), '1987-05-20');
  assert.equal(normBirth('31/02/1987'), null);
  assert.equal(normBirth('hello'), null);
  assert.equal(normBirth(''), null);
});

test('a share opens with the right birth date in either year', async () => {
  const s = await share();
  assert.equal(s.status, 201, JSON.stringify(s.data));
  assert.match(s.data.token, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(s.data.url, 'https://results.example/r/' + s.data.token);
  assert.match(s.data.expires_at, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  const page = await call('GET', 'r/' + s.data.token);
  assert.equal(page.status, 200);
  assert.match(page.data, /วันเกิด/);
  for (const b of ['1987-05-20', '20/05/2530']) {
    const r = await call('POST', `r/${s.data.token}/open`, { birth_date: b });
    assert.equal(r.status, 200, b);
    assert.deepEqual(r.data.payload, PAYLOAD);
  }
});

test('five wrong birth dates lock the link', async () => {
  const s = await share();
  for (let i = 0; i < 4; i++) {
    const r = await call('POST', `r/${s.data.token}/open`, { birth_date: '1990-01-01' });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'วันเกิดไม่ถูกต้อง');
  }
  const fifth = await call('POST', `r/${s.data.token}/open`, { birth_date: '1990-01-01' });
  assert.equal(fifth.status, 423);
  assert.match(fifth.data.error, /^ลิงก์ถูกล็อก/);
  const right = await call('POST', `r/${s.data.token}/open`, { birth_date: '1987-05-20' });
  assert.equal(right.status, 423, 'locked even for the right date');
  const page = await call('GET', 'r/' + s.data.token);
  assert.match(page.data, /ลิงก์ถูกล็อก/);
});

test('expired and revoked links answer 410', async () => {
  const s = await share({ expires_days: 1 });
  const r = await share();
  clock = new Date(Date.now() + 2 * 86400000);
  try {
    assert.equal((await call('POST', `r/${s.data.token}/open`, { birth_date: '1987-05-20' })).status, 410);
    const page = await call('GET', 'r/' + s.data.token);
    assert.equal(page.status, 410);
    assert.match(page.data, /หมดอายุ/);
  } finally { clock = new Date(); }
  assert.equal((await call('DELETE', 'v1/shares/' + r.data.token, null, auth)).status, 200);
  assert.equal((await call('POST', `r/${r.data.token}/open`, { birth_date: '1987-05-20' })).status, 410);
  assert.match((await call('GET', 'r/' + r.data.token)).data, /ยกเลิก/);
});

test('the clinic key is required to create or revoke', async () => {
  const body = { payload: PAYLOAD, birth_date: '1987-05-20' };
  assert.equal((await call('POST', 'v1/shares', body)).status, 401);
  assert.equal((await call('POST', 'v1/shares', body, { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await call('DELETE', 'v1/shares/abc', null, { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await call('POST', 'v1/shares', { payload: PAYLOAD, birth_date: 'x' }, auth)).status, 400);
});

test('an unknown token looks like a live link with a wrong date', async () => {
  const page = await call('GET', 'r/AAAAAAAAAAAAAAAAAAAAAA');
  assert.equal(page.status, 200);
  assert.match(page.data, /วันเกิด/);
  const r = await call('POST', 'r/AAAAAAAAAAAAAAAAAAAAAA/open', { birth_date: '1987-05-20' });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'วันเกิดไม่ถูกต้อง');
});
