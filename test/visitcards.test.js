'use strict';
// The exam room list can be shown as cards. What one card says lives in index.html
// between /*visitcard*/ markers; the table beside it must fit without scrolling sideways.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function load() {
  const m = /\/\*visitcard\*\/([\s\S]*?)\/\*\/visitcard\*\//.exec(src);
  assert.ok(m, 'index.html has the /*visitcard*/ … /*/visitcard*/ block');
  return new Function('esc', 'thDate', 'money', 'badge', 'allergyTag', m[1] + '\nreturn visitCard;')(
    esc, d => 'D' + String(d).slice(0, 10), n => Number(n).toFixed(2), s => `[${esc(s)}]`, p => (p && p.drug_allergy ? `!${esc(p.drug_allergy)}!` : ''));
}
const row = { id: 7, queue_no: 3, visit_date: '2026-12-22 08:15:00', nursing_note: 'ไข้ <2 วัน>', physical_exam: '', diagnosis: 'หวัด', _rx: 2, _vc: 1, _files: 0, _total: 350, status: 'รอตรวจ' };
const pat = { full_name: 'สมชาย ใจดี', hn: '69-00001', drug_allergy: 'เพนิซิลลิน' };

test('a card names the patient, the queue, the time, the status and the total', () => {
  const h = load()(row, pat);
  for (const s of ['สมชาย ใจดี', 'HN 69-00001', '08:15 น.', '[รอตรวจ]', '350.00', '!เพนิซิลลิน!']) assert.ok(h.includes(s), s);
  assert.match(h, /class="qbox">3</);
  assert.match(h, /data-row="7"/);
  assert.match(h, /data-e="7"/);
});

test('notes are escaped, and a note not written yet takes no room', () => {
  const h = load()(row, pat);
  assert.ok(h.includes('ไข้ &lt;2 วัน&gt;'));
  assert.ok(h.includes('หวัด'));
  assert.ok(!h.includes('ตรวจร่างกาย'));
});

test('a visit whose patient record is missing still gets a card', () => {
  const h = load()({ id: 9, visit_date: null, status: 'รอตรวจ', _total: 0 }, undefined);
  assert.match(h, /data-e="9"/);
  assert.ok(!/undefined|null|NaN/.test(h), h);
});

test('the exam room table has no minimum width that forces a sideways scrollbar', () => {
  assert.doesNotMatch(src, /table\.t-visits\{[^}]*min-width/);
});
