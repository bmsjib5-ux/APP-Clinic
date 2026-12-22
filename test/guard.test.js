'use strict';
// Requests that other web sites could make through a staff browser are refused.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('os');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

let db, server, port;
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  server = createApp(db, schema, { envFile: null }).listen(0);
  port = server.address().port;
});
after(async () => { server.close(); await db.close(); });

// fetch() cannot set Host, so these go through http.request
const send = (method, path, headers = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, method, path, headers }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', reject); req.end();
});

test('a site name pointed at this computer (DNS rebinding) is refused', async () => {
  for (const host of [`attacker.example:${port}`, 'localhost.attacker.example', '127.0.0.1.attacker.example']) {
    assert.equal(await send('GET', '/api/settings', { Host: host }), 403, host);
    assert.equal(await send('GET', '/', { Host: host }), 403, host);
  }
});

test('the addresses staff use keep working', async () => {
  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, '192.168.1.10:3000', '100.64.0.5:3000', `[::1]:${port}`, `${os.hostname()}:3000`]) {
    assert.equal(await send('GET', '/api/settings', { Host: host }), 200, host);
  }
});

test('another site cannot send a change; the clinic page can', async () => {
  // a visit that does not exist: 404 means the request got past the guard, and nothing is written
  const path = '/api/visits/999999999/share', Host = `localhost:${port}`;
  assert.equal(await send('POST', path, { Host, Origin: 'https://attacker.example' }), 403);
  assert.equal(await send('POST', path, { Host, Origin: 'null' }), 403);
  assert.equal(await send('POST', path, { Host, 'Sec-Fetch-Site': 'cross-site' }), 403);
  assert.notEqual(await send('POST', path, { Host, Origin: `http://${Host}`, 'Sec-Fetch-Site': 'same-origin' }), 403);
  assert.notEqual(await send('POST', path, { Host }), 403);
});

test('result links are not readable or writable through the generic table routes', async () => {
  for (const p of ['/api/result_shares', '/api/RESULT_SHARES', '/api/result%5Fshares', '/api/result_shares/1'])
    assert.equal(await send('GET', p), 404, p);
  assert.equal(await send('DELETE', '/api/result_shares/999999999'), 404);
});
