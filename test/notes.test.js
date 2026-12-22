'use strict';
// Vital signs and CC / HPI / PMH typed in the nursing note or the exam note fill their own boxes.
// The parsing lives in index.html between /*notes*/ markers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = /\/\*notes\*\/([\s\S]*?)\/\*\/notes\*\//.exec(src);
const { parseVitals, parseHistory } = m ? new Function(m[1] + '\nreturn {parseVitals,parseHistory};')() : {};

test('CC, HPI and PMH on one line each go to their own box', () => {
  assert.deepEqual(parseHistory('CC: ไข้ 2 วัน\nHPI: ไอ มีน้ำมูก, เจ็บคอ\nPMH: เบาหวาน'),
    { symptoms: 'ไข้ 2 วัน', hpi: 'ไอ มีน้ำมูก, เจ็บคอ', pmh: 'เบาหวาน' });
});

test('all on one line, any case, without colons', () => {
  assert.deepEqual(parseHistory('cc ปวดหัว, hpi ปวดขมับ 3 วัน, pmh HT DM'), { symptoms: 'ปวดหัว', hpi: 'ปวดขมับ 3 วัน', pmh: 'HT DM' });
});

test('vital signs beside them are left out, and still read', () => {
  const t = 'cc ไข้ 2 วัน bp 120/80 p 80, hpi ไอ, T 37.2';
  assert.deepEqual(parseHistory(t), { symptoms: 'ไข้ 2 วัน', hpi: 'ไอ' });
  assert.deepEqual(parseVitals(t), { bp: '120/80', pulse: '80', temperature: '37.2' });
});

test('the Thai names work, but not inside a sentence', () => {
  assert.deepEqual(parseHistory('อาการสำคัญ: ปวดท้อง\nโรคประจำตัว: ความดันสูง'), { symptoms: 'ปวดท้อง', pmh: 'ความดันสูง' });
  assert.deepEqual(parseHistory('ไม่มีโรคประจำตัว แข็งแรงดี'), {});
});

test('a volume in cc is not a chief complaint', () => {
  assert.deepEqual(parseHistory('NSS 500 cc iv, ฉีดยา 2cc ที่แขน'), {});
});

test('a word that only contains the letters, or a label with nothing after it, fills nothing', () => {
  assert.deepEqual(parseHistory('vaccine ครบ, success'), {});
  assert.deepEqual(parseHistory('CC:\nHPI: ไอ'), { hpi: 'ไอ' });
  assert.deepEqual(parseHistory(''), {});
});

test('the exam note heading PE ends the history, and the last mention wins', () => {
  assert.deepEqual(parseHistory('CC ไอ PE: lungs clear\nCC ไอแห้ง'), { symptoms: 'ไอแห้ง' });
  assert.deepEqual(parseHistory('CC ไอ PE: lungs clear'), { symptoms: 'ไอ' });
});
