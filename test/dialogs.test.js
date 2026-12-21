// Every question the app asks uses its own popup (confirmBox), never the browser's
// "localhost:3000 says" boxes, which look foreign and cannot be styled or labelled.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const NATIVE = /(^|[^\w.$])(?:window\.)?(confirm|alert|prompt)\s*\(/g;

function nativeCalls(file) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  return src.split('\n').flatMap((line, i) => {
    const code = line.replace(/(^|\s)\/\/[^]*/, ''); // drop // comments
    return [...code.matchAll(NATIVE)].map(m => `${file}:${i + 1} ${m[2]}()`);
  });
}

test('the app page asks with its own popup, not confirm/alert/prompt', () => {
  assert.deepStrictEqual(nativeCalls('index.html'), []);
});

test('demo mode only falls back to confirm() when the page has no popup', () => {
  const src = fs.readFileSync(path.join(root, 'mock-api.js'), 'utf8');
  assert.match(src, /const ok = window\.confirmBox\b[^\n]*\n\s*\? await window\.confirmBox\(/);
  assert.deepStrictEqual(nativeCalls('mock-api.js').length, 1);
});
