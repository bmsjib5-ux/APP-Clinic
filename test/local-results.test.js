'use strict';
// Results on the clinic LAN: the clinic server runs the results service itself (no Render),
// and links use the computer's LAN address so phones on the clinic Wi-Fi can open them.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');
const { pickLanAddress, sortLanAddresses, startLocalResults } = require('../server/local-results');

let db, server, base, local;
const created = [];
const keep = (table, r) => { if (r && r.data && r.data.id) created.push([table, r.data.id]); return r; };
async function call(method, path, body, url = base) {
  const res = await fetch(url + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  return { status: res.status, data };
}

test('pickLanAddress prefers the home/office Wi-Fi ranges', () => {
  assert.equal(pickLanAddress(['100.115.19.86', '172.23.192.1', '192.168.43.205']), '192.168.43.205');
  assert.equal(pickLanAddress(['100.64.1.1', '10.0.0.5']), '10.0.0.5');
  assert.equal(pickLanAddress(['100.64.1.1', '172.20.0.3']), '172.20.0.3');
  assert.equal(pickLanAddress(['100.64.1.1']), '100.64.1.1');
  assert.equal(pickLanAddress([]), '127.0.0.1');
});

test('sortLanAddresses puts the likely clinic network first', () => {
  assert.deepEqual(sortLanAddresses(['100.115.19.86', '172.23.192.1', '192.168.43.205', '10.1.1.2']), ['192.168.43.205', '10.1.1.2', '172.23.192.1', '100.115.19.86']);
  assert.deepEqual(sortLanAddresses([]), []);
});

let V;
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  const state = { db };
  local = await startLocalResults(state, { port: 0, publicHost: '192.168.1.50' });
  const app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  const P = keep('patients', await call('POST', 'api/patients', { hn: 'TEST-LR-' + Date.now(), full_name: 'ทดสอบ ส่งผลในคลินิก', gender: 'ชาย', birth_date: '1990-01-02' })).data.id;
  V = keep('visits', await call('POST', 'api/visits', { patient_id: P, visit_date: '2026-12-21 10:00:00', symptoms: 'ไข้', diagnosis: 'ไข้หวัด', status: 'รอตรวจ' })).data.id;
});
after(async () => {
  const rows = (await db.query(`SELECT ${db.quote('token')} FROM ${db.quote('result_shares')} WHERE ${db.quote('visit_id')} = ?`, [V])).rows;
  for (const r of rows) await db.query(`DELETE FROM ${db.quote('rs_shares')} WHERE ${db.quote('token')} = ?`, [r.token]);
  await db.query(`DELETE FROM ${db.quote('result_shares')} WHERE ${db.quote('visit_id')} = ?`, [V]);
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  delete process.env.RESULTS_URL; delete process.env.RESULTS_KEY; delete process.env.RESULTS_LOCAL_MODE;
  server.close(); local.server.close();
  await db.close();
});

test('the local service is wired into the clinic server and its links use the LAN address', async () => {
  const port = local.server.address().port;
  assert.equal(local.publicUrl, `http://192.168.1.50:${port}`);
  assert.equal(process.env.RESULTS_URL, `http://127.0.0.1:${port}`);
  assert.ok(process.env.RESULTS_KEY && process.env.RESULTS_KEY.length >= 32);
  const sent = await call('POST', `api/visits/${V}/share`);
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  assert.ok(sent.data.url.startsWith(`http://192.168.1.50:${port}/r/`), sent.data.url);
  assert.equal(sent.data.local, true);
  assert.equal((await call('GET', `api/visits/${V}/share`)).data.local, true);
  const token = sent.data.url.split('/r/')[1];
  const open = await call('POST', `r/${token}/open`, { birth_date: '02/01/2533' }, `http://127.0.0.1:${port}/`);
  assert.equal(open.status, 200);
  assert.equal(open.data.payload.diagnosis, 'ไข้หวัด');
});
