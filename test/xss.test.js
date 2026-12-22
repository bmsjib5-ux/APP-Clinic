'use strict';
// Values stored through the API must not become markup on a staff screen, and malformed ones are refused.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const line = start => { const l = html.split('\n').find(x => x.startsWith(start)); assert.ok(l, start); return l; };

test('times are escaped: five raw characters are enough to open a tag', () => {
  const { thDT, qTime } = new Function([line('const esc='), line('function qTime('), line('function thDT('),
    'const thDate=s=>esc(s),todaySQL=()=>"2026-12-22";return {thDT,qTime}'].join('\n'))();
  for (const v of ['2026-12-22 1<img', '2026-12-22 <img ', "--<iframe ! a='bb", "-onload=-'!'0/*x:00"]) {
    assert.doesNotMatch(thDT(v), /<(?!\/?span)|'/, 'thDT ' + v);
    assert.doesNotMatch(qTime(v).replace('<span class="qn">', ''), /<(?!\/span>)|'/, 'qTime ' + v);
  }
  assert.match(thDT('2026-12-22 09:05:00'), /09:05 น\.$/);
  assert.match(qTime('2026-12-21 09:05:00'), /^21\/12 09:05/);
});

test('the drug tag in the exam note suggestions is escaped', () => {
  assert.match(html, /\$\{e\.drug\?esc\(e\.tag\):/);
  assert.doesNotMatch(html, /[^c(]\(?t\.slice\(11,16\)\} น/, 'fmtCell');
});

let db, server, base;
const made = [];
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  server = createApp(db, schema, { envFile: null }).listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/`;
});
after(async () => {
  for (const [t, id] of made.reverse()) await call('DELETE', `${t}/${id}`);
  server.close(); await db.close();
});
async function call(method, p, body) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => null);
  if (method === 'POST' && r.status === 201) made.push([p, data.id]);
  return { status: r.status, data };
}

test('a choice outside the list, or a date that is not a date, is refused', async () => {
  const bad = async (t, body) => { const r = await call('POST', t, body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.data.code, 'BAD_VALUE'); };
  await bad('medicines', { drug_name: 'ทดสอบ XSS', unit: 'เม็ด<img src=x onerror=alert(1)>', price_per_unit: 1 });
  await bad('patients', { full_name: 'ทดสอบ XSS', birth_date: '<b>1990' });
  const p = await call('POST', 'patients', { hn: 'TEST-XSS-' + Date.now(), full_name: 'ทดสอบ XSS', gender: 'หญิง', birth_date: '1990-01-31' });
  assert.equal(p.status, 201);
  await bad('visits', { patient_id: p.data.id, visit_date: '2026-12-22 1<img', status: 'รอตรวจ' });
  await bad('visits', { patient_id: p.data.id, visit_date: '2026-12-22 10:00', status: '<b>' });
  const m = await call('POST', 'medicines', { drug_name: 'ทดสอบ XSS ' + Date.now(), unit: 'เม็ด', price_per_unit: 1 });
  assert.equal(m.status, 201);
  assert.equal((await call('PUT', 'medicines/' + m.data.id, { unit: '<img src=x>' })).status, 400);
  assert.equal((await call('PUT', 'medicines/' + m.data.id, { unit: '' })).data.code === 'BAD_VALUE', false, 'an empty choice is not a bad one');
});
