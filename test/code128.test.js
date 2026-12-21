'use strict';
// The Code 128 (subset B) encoder lives in index.html between /*code128*/ markers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function load() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = /\/\*code128\*\/([\s\S]*?)\/\*\/code128\*\//.exec(src);
  assert.ok(m, 'index.html has the /*code128*/ … /*/code128*/ block');
  return new Function(m[1] + '\nreturn {code128Widths, code128B, clinicBarcode};')();
}

test('code128Widths: start B, data, checksum, stop', () => {
  const { code128Widths } = load();
  const r = code128Widths('CL000012');
  // 104 + 1*35 + 2*44 + 3*16 + 4*16 + 5*16 + 6*16 + 7*17 + 8*18 = 778; 778 mod 103 = 57
  assert.equal(r.check, 57);
  assert.equal(r.widths.reduce((a, b) => a + b, 0), 11 * ('CL000012'.length + 3) + 2);
  assert.deepEqual(r.widths.slice(0, 6), [2, 1, 1, 2, 1, 4]);           // start B
  assert.deepEqual(r.widths.slice(-7), [2, 3, 3, 1, 1, 1, 2]);          // stop
});

test('code128B renders an SVG with the text under the bars', () => {
  const { code128B } = load();
  const svg = code128B('CL000012-10');
  assert.match(svg, /^<svg[^>]*viewBox/);
  assert.match(svg, />CL000012-10</);
  assert.throws(() => code128B('ยา'), /อักษรอังกฤษ/);
});

test('clinicBarcode: CL + id padded to 6 digits, units when more than one', () => {
  const { clinicBarcode } = load();
  assert.equal(clinicBarcode(12, 1), 'CL000012');
  assert.equal(clinicBarcode(12, 10), 'CL000012-10');
});
