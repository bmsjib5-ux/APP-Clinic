/*
 * Reminding patients of their appointments (เตือนนัด), shared by the page and the tests.
 *   nextDay       the calendar day after a 'YYYY-MM-DD' day
 *   dueList       a day's appointments: booked ones to remind, in time order, and the rest
 *   reminderText  the message to paste into LINE or SMS
 *   confirmPlan   which booked appointments open a visit, and which are only marked as kept
 *   visitFromAppt the visit a confirmed appointment opens
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicAppt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BOOKED = 'นัดไว้';
  const pad = n => String(n).padStart(2, '0');

  function nextDay(ymd) {
    const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + 1));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }

  const hhmm = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim()); return m ? pad(m[1]) + ':' + m[2] : ''; };

  function dueList(appts, patients) {
    const people = new Map((patients || []).map(p => [Number(p.id), p]));
    const rows = (appts || []).map(a => ({ appt: a, patient: people.get(Number(a.patient_id)) || {}, time: hhmm(a.appt_time) }));
    const order = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') ||
      String(a.patient.full_name || '').localeCompare(String(b.patient.full_name || ''), 'th') || a.appt.id - b.appt.id;
    const due = rows.filter(r => r.appt.status === BOOKED).sort(order);
    return { due, other: rows.filter(r => r.appt.status !== BOOKED).sort(order), reminded: due.filter(r => r.appt.reminded_at).length };
  }

  // dayText: the day as the page shows it (วัน/เดือน/ปี พ.ศ.), passed in so this file needs no calendar of its own
  function reminderText(appt, patient, clinic, dayText) {
    const time = hhmm(appt.appt_time);
    const reason = String(appt.reason || '').trim();
    const phone = String((clinic && clinic.clinic_phone) || '').trim();
    return [
      `เรียน คุณ${(patient && patient.full_name) || ''}`,
      `${(clinic && clinic.clinic_name) || 'คลินิก'} ขอเรียนเตือนนัดวันที่ ${dayText}${time ? ` เวลา ${time} น.` : ''}`,
      reason ? `เรื่อง: ${reason}` : '',
      phone ? `หากไม่สะดวกมาตามนัด กรุณาโทรแจ้ง ${phone}` : 'หากไม่สะดวกมาตามนัด กรุณาแจ้งคลินิก'
    ].filter(Boolean).join('\n');
  }

  // One visit per patient a day: someone already in today's queue, or booked twice, is only marked as kept.
  function confirmPlan(appts, visitsToday) {
    const here = new Set((visitsToday || []).map(v => Number(v.patient_id)));
    const open = [], mark = [];
    for (const { appt } of dueList(appts, []).due) {
      const pid = Number(appt.patient_id);
      if (here.has(pid)) mark.push(appt); else { here.add(pid); open.push(appt); }
    }
    return { open, mark };
  }

  function visitFromAppt(appt, patient) {
    const reason = String(appt.reason || '').trim(), pmh = String((patient && patient.chronic_disease) || '').trim();
    return { patient_id: appt.patient_id, symptoms: 'มาตามนัด' + (reason ? ': ' + reason : ''), ...(pmh ? { pmh } : {}) };
  }

  return { BOOKED, confirmPlan, visitFromAppt, nextDay, dueList, reminderText, hhmm };
});
