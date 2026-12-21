'use strict';
// Ordering a drug the patient is allergic to (by name, by spelling variant, or by drug group)
// must warn. The matching rules live in index.html between /*allergy*/ markers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function load() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = /\/\*allergy\*\/([\s\S]*?)\/\*\/allergy\*\//.exec(src);
  assert.ok(m, 'index.html has the /*allergy*/ … /*/allergy*/ block');
  return new Function(m[1] + '\nreturn {allergyHit};')();
}
const { allergyHit } = load();
const hit = (a, d) => allergyHit(a, d);

test('the same drug, in Thai or English, warns', () => {
  assert.ok(hit('ไอบูโพรเฟน', 'ไอบูโพรเฟน'));
  assert.ok(hit('paracetamol', 'พาราเซตามอล'));
  assert.ok(hit('พาราเซตามอล', 'Paracetamol'));
  assert.ok(hit('Acetaminophen', 'พาราเซตามอล'));
  assert.equal(hit('ไอบูโพรเฟน', 'ไอบูโพรเฟน').kind, 'drug');
});

test('a drug in the same group warns, and says why', () => {
  const h = hit('เพนิซิลลิน', 'อะม็อกซีซิลลิน');
  assert.ok(h);
  assert.equal(h.kind, 'group');
  assert.match(h.why, /เพนิซิลลิน/);
  assert.ok(hit('Penicillin', 'Amoxicillin'));
  assert.ok(hit('amoxicillin', 'แอมพิซิลลิน'), 'one penicillin named, another ordered');
  assert.ok(hit('แอสไพริน', 'ไอบูโพรเฟน'), 'aspirin and ibuprofen are both NSAIDs');
  assert.ok(hit('ซัลฟา', 'โคไตรม็อกซาโซล'));
});

test('spelling variants still match', () => {
  assert.ok(hit('เพนนิซิลิน', 'อะม็อกซีซิลลิน'));
  assert.ok(hit('เพ็นนิซิลลิน', 'อะมอกซีซิลลิน'));
  assert.ok(hit('แพ้ยาเพนิซิลลิน ผื่นขึ้นทั้งตัว', 'อะม็อกซีซิลลิน'));
});

test('penicillin and cephalosporins warn as a possible cross-allergy', () => {
  const h = hit('เพนิซิลลิน', 'เซฟาเลกซิน');
  assert.ok(h);
  assert.equal(h.kind, 'cross');
});

test('a free-text allergy outside the known groups matches by name', () => {
  assert.ok(hit('ไดโคลฟีแนค, กุ้ง', 'ไดโคลฟีแนค'));
  assert.ok(hit('แพ้ยา ยาฆ่าเชื้อXyzmycin', 'Xyzmycin'));
});

test('unrelated drugs do not warn', () => {
  assert.equal(hit('ซัลฟา', 'ซัลบูทามอล (ยาพ่น)'), null, 'sulfa is not salbutamol');
  assert.equal(hit('เพนิซิลลิน', 'พาราเซตามอล'), null);
  assert.equal(hit('แอสไพริน', 'พาราเซตามอล'), null);
  assert.equal(hit('แพ้อาหารทะเล กุ้ง', 'พาราเซตามอล'), null);
  assert.equal(hit('ยา', 'พาราเซตามอล'), null, 'a bare word is not a drug');
});

test('no allergy written means no warning', () => {
  for (const a of ['', null, undefined, '-', 'ไม่มี', 'ไม่มีประวัติแพ้ยา', 'ปฏิเสธการแพ้ยา', 'ไม่แพ้ยา', 'NKDA']) {
    assert.equal(hit(a, 'อะม็อกซีซิลลิน'), null, String(a));
  }
});
