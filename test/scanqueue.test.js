'use strict';
// The label page's scan queue lives in index.html between /*scanqueue*/ markers:
// a second scan typed while the first is still being added must never be lost.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function load() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = /\/\*scanqueue\*\/([\s\S]*?)\/\*\/scanqueue\*\//.exec(src);
  assert.ok(m, 'index.html has the /*scanqueue*/ … /*/scanqueue*/ block');
  return new Function(m[1] + '\nreturn {serialQueue, splitScanKeys};')();
}
const tick = ms => new Promise(r => setTimeout(r, ms));

test('two scans 10 ms apart are both processed, one at a time, in order', async () => {
  const { serialQueue } = load();
  const done = [];
  let running = 0, maxRunning = 0, idle = 0;
  const push = serialQueue(async code => { running++; maxRunning = Math.max(maxRunning, running); await tick(30); done.push(code); running--; }, () => idle++);
  push('A');
  await tick(10);
  push('B');
  assert.equal(push.pending(), 2);
  await tick(100);
  assert.deepEqual(done, ['A', 'B']);
  assert.equal(maxRunning, 1);
  assert.equal(idle, 1, 'idle once, after both');
  assert.equal(push.pending(), 0);
});

test('a failing scan does not stop the next one', async () => {
  const { serialQueue } = load();
  const done = [];
  const push = serialQueue(async code => { if (code === 'bad') throw new Error('x'); done.push(code); });
  push('bad'); push('ok');
  await tick(20);
  assert.deepEqual(done, ['ok']);
});

test('keys typed while the page re-renders split into codes and the rest', () => {
  const { splitScanKeys } = load();
  assert.deepEqual(splitScanKeys('885000\n885001\n88'), { codes: ['885000', '885001'], rest: '88' });
  assert.deepEqual(splitScanKeys(' 885000 \r\n\n'), { codes: ['885000'], rest: '' });
  assert.deepEqual(splitScanKeys(''), { codes: [], rest: '' });
});
