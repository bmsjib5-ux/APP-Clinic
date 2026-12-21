'use strict';
// The daily close-out (ข้อ 8): money taken that day by payment method, the day's patients and who has
// not paid, drugs that left the shelf, and other charges.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dailySummary } = require('../report-rules');

const medicines = [{ id: 1, drug_name: 'พาราเซตามอล', unit: 'เม็ด', price_per_unit: 1 }, { id: 2, drug_name: 'อะม็อกซีซิลลิน', unit: 'แคปซูล', price_per_unit: 3 }];
const charge_items = [{ id: 3, item_name: 'ค่าพ่นยา', unit: 'ครั้ง' }];
const patients = [{ id: 7, full_name: 'ก ไก่', hn: '69-00007' }, { id: 8, full_name: 'ข ไข่', hn: '69-00008' }];
const OUT = ['ตรวจแล้ว จ่ายยาแล้ว', 'ชำระเงินแล้ว'];

test('dailySummary: income by method, the day\'s patients, unpaid visits, drugs out and charges', () => {
  const visits = [
    { id: 10, patient_id: 7, queue_no: 1, status: 'ชำระเงินแล้ว', visit_date: '2026-12-21 08:00:00' },
    { id: 11, patient_id: 8, queue_no: 2, status: 'ตรวจแล้ว รอจ่ายยา', visit_date: '2026-12-21 09:00:00' },
    { id: 12, patient_id: 8, queue_no: 3, status: 'ตรวจแล้ว จ่ายยาแล้ว', visit_date: '2026-12-21 10:00:00' }
  ];
  const payments = [ // what was paid that day; the 2nd is for a visit of an earlier day
    { id: 1, visit_id: 10, method: 'เงินสด', medicine_total: '40', service_total: '150', other_total: '150', discount: '10', grand_total: '330' },
    { id: 2, visit_id: 5, method: 'โอนเงิน / พร้อมเพย์', medicine_total: 20, service_total: 100, other_total: 0, discount: null, grand_total: 120 },
    { id: 3, visit_id: 9, method: 'เงินสด', medicine_total: 0, service_total: 50, other_total: null, discount: 0, grand_total: 50 }
  ];
  const prescriptions = [
    { visit_id: 10, medicine_id: 1, quantity: 10 }, { visit_id: 10, medicine_id: 2, quantity: 10 },
    { visit_id: 11, medicine_id: 1, quantity: 6 }, // not dispensed yet
    { visit_id: 12, medicine_id: 1, quantity: '20' }
  ];
  const visit_charges = [{ visit_id: 10, charge_item_id: 3, quantity: 1, unit_price: 150 }, { visit_id: 12, charge_item_id: 3, quantity: 2, unit_price: '150' }];
  const s = dailySummary({ payments, visits, paidVisitIds: [10, 5, 9], prescriptions, visit_charges, medicines, charge_items, patients, outStatuses: OUT });

  assert.deepEqual(s.income.byMethod, [
    { method: 'เงินสด', count: 2, total: 380 },
    { method: 'โอนเงิน / พร้อมเพย์', count: 1, total: 120 }
  ]);
  assert.deepEqual([s.income.count, s.income.medicine, s.income.service, s.income.other, s.income.discount, s.income.grand], [3, 60, 300, 150, 10, 500]);

  assert.equal(s.patients.visits, 3);
  assert.equal(s.patients.people, 2, 'one person seen twice counts once');
  assert.deepEqual(s.patients.byStatus.find(x => x.status === 'ตรวจแล้ว รอจ่ายยา'), { status: 'ตรวจแล้ว รอจ่ายยา', count: 1 });
  assert.deepEqual(s.patients.unpaid.map(u => [u.visit.id, u.patient.hn]), [[11, '69-00008'], [12, '69-00008']]);

  assert.deepEqual(s.drugs.map(d => [d.name, d.qty, d.unit, d.value]), [['พาราเซตามอล', 30, 'เม็ด', 30], ['อะม็อกซีซิลลิน', 10, 'แคปซูล', 30]],
    'only visits whose drugs were handed out; most first');
  assert.deepEqual(s.charges.map(c => [c.name, c.qty, c.total]), [['ค่าพ่นยา', 3, 450]]);
});

test('dailySummary: an empty day is all zeros, not errors', () => {
  const s = dailySummary({ outStatuses: OUT });
  assert.equal(s.income.grand, 0);
  assert.deepEqual(s.income.byMethod, []);
  assert.equal(s.patients.visits, 0);
  assert.deepEqual(s.drugs, []);
  assert.deepEqual(s.charges, []);
});
