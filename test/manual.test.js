const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

test('every screen the manual shows is in assets/manual', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const block = html.slice(html.indexOf('const MANUAL=['), html.indexOf('function renderManual'));
  const imgs = [...block.matchAll(/img2?:'([^']+)'/g)].map(m => m[1]);
  assert.ok(imgs.length >= 9, 'the manual names its screenshots');
  for (const name of imgs) assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'manual', name + '.jpg')), name + '.jpg is missing');
});
