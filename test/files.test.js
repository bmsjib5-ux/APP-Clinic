'use strict';
// Files attached to a visit. Runs against DATABASE_URL and deletes every row it creates.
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

let P, V;
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  app = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
  P = keep('patients', await call('POST', 'api/patients', { hn: 'TEST-FL-' + Date.now(), full_name: 'ทดสอบ ไฟล์แนบ', gender: 'ชาย' })).data.id;
  V = keep('visits', await call('POST', 'api/visits', { patient_id: P, visit_date: '2026-12-18 08:00:00', symptoms: 'ไข้', diagnosis: 'ทดสอบ', service_fee: 100, status: 'ตรวจแล้ว รอจ่ายยา' })).data.id;
});
after(async () => {
  const fl = await call('GET', `api/visits/${V}/files`);
  for (const f of Array.isArray(fl.data) ? fl.data : []) await call('DELETE', `api/files/${f.id}`);
  for (const [table, id] of created.reverse()) await call('DELETE', `api/${table}/${id}`);
  server.close();
  await db.close();
});

// a 1x1 transparent PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test('upload, list without data, download the same bytes, count, delete', async () => {
  const up = await call('POST', `api/visits/${V}/files`, { file_name: 'ใบตรวจ หมอ.png', mime: 'image/png', data: PNG });
  assert.equal(up.status, 201, JSON.stringify(up.data));
  assert.equal(up.data.size, Buffer.from(PNG, 'base64').length);
  assert.equal(up.data.data, undefined);
  const list = await call('GET', `api/visits/${V}/files`);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].file_name, 'ใบตรวจ หมอ.png');
  assert.ok(!('data' in list.data[0]));
  assert.ok(list.data[0].created_at);

  const raw = await fetch(base + `api/files/${up.data.id}`);
  assert.equal(raw.status, 200);
  assert.equal(raw.headers.get('content-type'), 'image/png');
  assert.match(raw.headers.get('content-disposition'), /^inline; filename\*=UTF-8''/);
  assert.deepEqual(Buffer.from(await raw.arrayBuffer()), Buffer.from(PNG, 'base64'));

  const counts = await call('GET', `api/visit_files/counts?visit_id_in=${V},999999999`);
  assert.equal(counts.status, 200);
  assert.deepEqual(counts.data, { [V]: 1 });

  assert.equal((await call('DELETE', `api/files/${up.data.id}`)).status, 200);
  assert.equal((await call('GET', `api/visits/${V}/files`)).data.length, 0);
  assert.equal((await fetch(base + `api/files/${up.data.id}`)).status, 404);
});

test('upload limits: type and size', async () => {
  const txt = await call('POST', `api/visits/${V}/files`, { file_name: 'a.txt', mime: 'text/plain', data: Buffer.from('hi').toString('base64') });
  assert.equal(txt.status, 415);
  const big = Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString('base64');
  const r = await call('POST', `api/visits/${V}/files`, { file_name: 'big.pdf', mime: 'application/pdf', data: big });
  assert.equal(r.status, 413);
  assert.match(r.data.error, /5 MB/);
  const nov = await call('POST', `api/visits/999999999/files`, { file_name: 'a.png', mime: 'image/png', data: PNG });
  assert.equal(nov.status, 404);
});

test('the generic table routes never serve visit_files', async () => {
  assert.equal((await call('GET', 'api/visit_files')).status, 404);
  assert.equal((await call('GET', 'api/visit_files/1')).status, 404);
  assert.equal((await call('POST', 'api/visit_files', { visit_id: V, file_name: 'x', mime: 'image/png', size: 1, data: PNG })).status, 404);
  // an encoded name must not slip past the block to the generic routes
  for (const name of ['visit%5Ffiles', 'visit%5ffiles', 'Visit_Files']) {
    assert.equal((await call('GET', `api/${name}`)).status, 404, name);
    assert.equal((await call('GET', `api/${name}/1`)).status, 404, name);
    assert.equal((await call('POST', `api/${name}`, { visit_id: V, file_name: 'x.html', mime: 'text/html', size: 1, data: 'PGI+' })).status, 404, name);
  }
});
