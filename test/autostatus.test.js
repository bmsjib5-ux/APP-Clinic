'use strict';
// The queue status moves on its own: a diagnosis (with the doctor's fee) means the exam is done,
// and every drug label printed means the drugs were handed over. Rules live in index.html
// between /*autostatus*/ markers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const STATUSES = ['รอตรวจ', 'ตรวจแล้ว รอจ่ายยา', 'ตรวจแล้ว จ่ายยาแล้ว', 'ชำระเงินแล้ว'];
const [WAIT, RX, DISP, PAID] = STATUSES;
function load() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = /\/\*autostatus\*\/([\s\S]*?)\/\*\/autostatus\*\//.exec(src);
  assert.ok(m, 'index.html has the /*autostatus*/ … /*/autostatus*/ block');
  return new Function('STATUSES', m[1] + '\nreturn {examStatus, dispenseStatus};')(STATUSES);
}
const { examStatus, dispenseStatus } = load();

test('a diagnosis with the doctor\'s fee moves รอตรวจ to รอจ่ายยา', () => {
  assert.equal(examStatus(WAIT, 'คอหอยอักเสบ', '200'), RX);
  assert.equal(examStatus(WAIT, 'คอหอยอักเสบ', 0), RX, 'a fee of 0 is filled in');
});

test('no diagnosis, or no fee yet, stays รอตรวจ', () => {
  assert.equal(examStatus(WAIT, '', '200'), WAIT);
  assert.equal(examStatus(WAIT, '   ', '200'), WAIT);
  assert.equal(examStatus(WAIT, 'คอหอยอักเสบ', ''), WAIT, 'saving would be refused without the fee');
  assert.equal(examStatus(WAIT, 'คอหอยอักเสบ', null), WAIT);
});

test('a later status is never moved back', () => {
  for (const s of [RX, DISP, PAID]) assert.equal(examStatus(s, 'คอหอยอักเสบ', '200'), s);
});

test('all labels printed moves รอจ่ายยา to จ่ายยาแล้ว', () => {
  assert.equal(dispenseStatus(RX, [{ sticker_printed: true }, { sticker_printed: true }]), DISP);
});

test('a label still unprinted, or no drugs, stays as it is', () => {
  assert.equal(dispenseStatus(RX, [{ sticker_printed: true }, { sticker_printed: false }]), RX);
  assert.equal(dispenseStatus(RX, []), RX);
});

test('only รอจ่ายยา moves: not before the exam, not after paying', () => {
  const all = [{ sticker_printed: true }];
  assert.equal(dispenseStatus(WAIT, all), WAIT);
  assert.equal(dispenseStatus(DISP, all), DISP);
  assert.equal(dispenseStatus(PAID, all), PAID);
});
