'use strict';
// Tomorrow's appointments (ข้อ 9): who to remind, in time order, and the message to send them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextDay, dueList, reminderText } = require('../appt-rules');

test('nextDay: the calendar day after, across month and year ends', () => {
  assert.equal(nextDay('2026-12-22'), '2026-12-23');
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
  assert.equal(nextDay('2028-02-28'), '2028-02-29');
});

test('dueList: booked ones to remind, by time (no time last), the rest apart', () => {
  const patients = [{ id: 1, full_name: 'ข ไข่', phone: '081' }, { id: 2, full_name: 'ก ไก่' }];
  const appts = [
    { id: 10, patient_id: 1, appt_time: '', status: 'นัดไว้' },
    { id: 11, patient_id: 2, appt_time: '13:00', status: 'นัดไว้' },
    { id: 12, patient_id: 1, appt_time: '09:30', status: 'นัดไว้', reminded_at: '2026-12-22 15:00:00' },
    { id: 13, patient_id: 2, appt_time: '08:00', status: 'ยกเลิก' }
  ];
  const l = dueList(appts, patients);
  assert.deepEqual(l.due.map(x => x.appt.id), [12, 11, 10]);
  assert.deepEqual(l.other.map(x => x.appt.id), [13]);
  assert.equal(l.due[0].patient.phone, '081');
  assert.equal(l.reminded, 1);
});

test('reminderText: names the patient, the day, the time, what to prepare and how to reach the clinic', () => {
  const t = reminderText({ appt_date: '2026-12-23', appt_time: '09:30', reason: 'ตรวจน้ำตาล งดอาหารหลังเที่ยงคืน' },
    { full_name: 'สมชาย ใจดี' }, { clinic_name: 'คลินิกง่าย', clinic_phone: '02-123-4567' }, '23/12/2569');
  assert.match(t, /คุณสมชาย ใจดี/);
  assert.match(t, /คลินิกง่าย/);
  assert.match(t, /23\/12\/2569 เวลา 09:30 น\./);
  assert.match(t, /งดอาหารหลังเที่ยงคืน/);
  assert.match(t, /02-123-4567/);
  const bare = reminderText({ appt_date: '2026-12-23' }, { full_name: 'ก' }, { clinic_name: 'ค' }, '23/12/2569');
  assert.doesNotMatch(bare, /เวลา|โทร|undefined|null/);
});

// ---------- API: the "โทรแล้ว" tick is kept on the appointment (DATABASE_URL; deletes what it makes) ----------
const { before, after } = require('node:test');
const { connect } = require('../server/db');
const { loadSchema } = require('../server/schema');
const repo = require('../server/repo');
const { createApp } = require('../server');
let db, server, base;
const made = [];
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
before(async () => {
  db = await connect(process.env.DATABASE_URL);
  const schema = loadSchema();
  await repo.ensureTables(db, schema);
  server = createApp(db, schema, { url: process.env.DATABASE_URL, envFile: null }).listen(0);
  base = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  for (const [t, id] of made.reverse()) await call('DELETE', `api/${t}/${id}`);
  server.close();
  await db.close();
});

test('API: ticking "โทรแล้ว" saves the time on the appointment, and unticking clears it', async () => {
  const p = await call('POST', 'api/patients', { full_name: 'ผู้ป่วยทดสอบเตือนนัด', gender: 'ชาย', phone: '080-000-0000' });
  made.push(['patients', p.data.id]);
  const a = await call('POST', 'api/appointments', { patient_id: p.data.id, appt_date: '2099-01-02', appt_time: '09:00', reason: 'ทดสอบ', status: 'นัดไว้' });
  assert.equal(a.status, 201);
  made.push(['appointments', a.data.id]);
  const on = await call('PUT', `api/appointments/${a.data.id}`, { reminded_at: '2099-01-01 15:30:00' });
  assert.equal(on.status, 200);
  assert.match(String(on.data.reminded_at), /^2099-01-01 15:30/);
  const day = await call('GET', 'api/appointments?appt_date=2099-01-02&limit=10');
  assert.deepEqual(day.data.rows.map(r => r.id), [a.data.id], 'found by its day, as the page asks');
  const off = await call('PUT', `api/appointments/${a.data.id}`, { reminded_at: null });
  assert.equal(off.data.reminded_at, null);
});

// Confirming appointments (ยืนยันนัด) opens visits
{
  const { confirmPlan, visitFromAppt } = require('../appt-rules');
  const a = (id, patient_id, o = {}) => ({ id, patient_id, appt_date: '2026-12-22', status: 'นัดไว้', ...o });

  test('confirming opens one visit per patient, in appointment time order', () => {
    const p = confirmPlan([a(1, 10, { appt_time: '10:00' }), a(2, 11, { appt_time: '09:00' }), a(3, 12)], []);
    assert.deepEqual(p.open.map(x => x.id), [2, 1, 3]);
    assert.deepEqual(p.mark, []);
  });
  test('a patient already in today\'s queue, or booked twice, does not get a second visit', () => {
    const p = confirmPlan([a(1, 10), a(2, 11), a(3, 11)], [{ patient_id: '10', queue_no: 4 }]);
    assert.deepEqual(p.open.map(x => x.id), [2]);
    assert.deepEqual(p.mark.map(x => x.id), [1, 3]);
  });
  test('appointments already kept, missed or cancelled are not confirmed again', () => {
    const p = confirmPlan([a(1, 10, { status: 'มาตามนัด' }), a(2, 11, { status: 'ยกเลิก' }), a(3, 12, { status: 'ไม่มาตามนัด' })], []);
    assert.deepEqual([p.open, p.mark], [[], []]);
  });
  test('the visit takes its complaint from the reason, and past history from the patient', () => {
    assert.deepEqual(visitFromAppt(a(1, 10, { reason: ' ติดตามความดัน ' }), { chronic_disease: 'ความดันสูง' }),
      { patient_id: 10, symptoms: 'มาตามนัด: ติดตามความดัน', pmh: 'ความดันสูง' });
    assert.deepEqual(visitFromAppt(a(1, 10), null), { patient_id: 10, symptoms: 'มาตามนัด' });
  });
}
