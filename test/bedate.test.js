'use strict';
// Dates are shown and typed as dd/mm/yyyy in the Buddhist year (พ.ศ.). The helpers live in
// index.html between /*bedate*/ markers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function load() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = /\/\*bedate\*\/([\s\S]*?)\/\*\/bedate\*\//.exec(src);
  assert.ok(m, 'index.html has the /*bedate*/ … /*/bedate*/ block');
  return new Function(m[1] + '\nreturn {beText, parseBE};')();
}

test('beText shows an ISO date as dd/mm/yyyy พ.ศ.', () => {
  const { beText } = load();
  assert.equal(beText('2026-12-21'), '21/12/2569');
  assert.equal(beText('2027-01-05 08:30:00'), '05/01/2570');
  assert.equal(beText('2026-03-09T14:05'), '09/03/2569');
  assert.equal(beText(''), '');
  assert.equal(beText(null), '');
});

test('parseBE reads what people type', () => {
  const { parseBE } = load();
  assert.equal(parseBE('21/12/2569'), '2026-12-21');
  assert.equal(parseBE('5/1/2570'), '2027-01-05');
  assert.equal(parseBE('05-01-2570'), '2027-01-05');
  assert.equal(parseBE('21.12.2569'), '2026-12-21');
  assert.equal(parseBE('21122569'), '2026-12-21', 'eight digits, no separators');
  assert.equal(parseBE('21/12/2026'), '2026-12-21', 'a ค.ศ. year is understood too');
  assert.equal(parseBE(' 21 / 12 / 2569 '), '2026-12-21');
  assert.equal(parseBE(''), '', 'empty clears the date');
});

test('parseBE takes a two-digit year only when asked to (when the box is left)', () => {
  const { parseBE } = load();
  assert.equal(parseBE('21/12/69'), null, 'while typing, 2569 could still be on its way');
  assert.equal(parseBE('21/12/69', true), '2026-12-21');
});

test('parseBE refuses dates that do not exist', () => {
  const { parseBE } = load();
  assert.equal(parseBE('31/02/2569'), null);
  assert.equal(parseBE('29/02/2569'), null, '2026 is not a leap year');
  assert.equal(parseBE('29/02/2567'), '2024-02-29');
  assert.equal(parseBE('13/13/2569'), null);
  assert.equal(parseBE('abc'), null);
  assert.equal(parseBE('21/12/256'), null);
});
