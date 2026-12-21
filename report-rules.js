/*
 * The daily close-out (สรุปปิดยอดประจำวัน), worked out from the day's rows; shared by the page and the
 * tests. Nothing here reads the database: the page fetches the rows and passes them in.
 *   income    money taken that day (payments paid that day, whatever day the visit was), by method
 *   patients  the day's visits, by status, and those with no receipt yet
 *   drugs     drugs that left the shelf for the day's visits (status in outStatuses), most first
 *   charges   other charges (ค่าบริการอื่น) of the day's visits
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicReport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const n = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const r2 = v => Math.round(v * 100) / 100;
  const byId = rows => new Map((rows || []).map(r => [Number(r.id), r]));

  function dailySummary(o) {
    const payments = o.payments || [], visits = o.visits || [];
    const meds = byId(o.medicines), items = byId(o.charge_items), people = byId(o.patients);
    const out = new Set(o.outStatuses || []);

    const methods = new Map();
    const income = { count: payments.length, medicine: 0, service: 0, other: 0, discount: 0, grand: 0, byMethod: [] };
    for (const p of payments) {
      const m = p.method || 'ไม่ระบุ', g = n(p.grand_total);
      const row = methods.get(m) || { method: m, count: 0, total: 0 };
      row.count++; row.total = r2(row.total + g); methods.set(m, row);
      income.medicine += n(p.medicine_total); income.service += n(p.service_total); income.other += n(p.other_total);
      income.discount += n(p.discount); income.grand += g;
    }
    for (const k of ['medicine', 'service', 'other', 'discount', 'grand']) income[k] = r2(income[k]);
    income.byMethod = [...methods.values()].sort((a, b) => b.total - a.total);

    const paid = new Set((o.paidVisitIds || []).map(Number));
    const status = new Map();
    visits.forEach(v => status.set(v.status || '-', (status.get(v.status || '-') || 0) + 1));
    const order = (a, b) => String(a.visit_date || '').localeCompare(String(b.visit_date || '')) || n(a.queue_no) - n(b.queue_no);
    const patients = {
      visits: visits.length,
      people: new Set(visits.map(v => Number(v.patient_id))).size,
      byStatus: [...status].map(([s, count]) => ({ status: s, count })),
      unpaid: visits.filter(v => !paid.has(Number(v.id))).sort(order).map(v => ({ visit: v, patient: people.get(Number(v.patient_id)) || {} }))
    };

    const handed = new Set(visits.filter(v => out.has(v.status)).map(v => Number(v.id)));
    const drugs = new Map();
    for (const r of o.prescriptions || []) {
      if (!handed.has(Number(r.visit_id))) continue;
      const m = meds.get(Number(r.medicine_id)) || {};
      const d = drugs.get(Number(r.medicine_id)) || { medicine_id: Number(r.medicine_id), name: m.drug_name || 'ยา #' + r.medicine_id, strength: m.strength || '', unit: m.unit || '', qty: 0, value: 0 };
      d.qty += n(r.quantity); d.value = r2(d.qty * n(m.price_per_unit));
      drugs.set(d.medicine_id, d);
    }

    const charges = new Map();
    const day = new Set(visits.map(v => Number(v.id)));
    for (const r of o.visit_charges || []) {
      if (!day.has(Number(r.visit_id))) continue;
      const it = items.get(Number(r.charge_item_id)) || {};
      const c = charges.get(Number(r.charge_item_id)) || { charge_item_id: Number(r.charge_item_id), name: it.item_name || 'ค่าใช้จ่าย', unit: it.unit || '', qty: 0, total: 0 };
      c.qty += n(r.quantity); c.total = r2(c.total + n(r.quantity) * n(r.unit_price));
      charges.set(c.charge_item_id, c);
    }

    return {
      income, patients,
      drugs: [...drugs.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'th')),
      charges: [...charges.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'th'))
    };
  }

  return { dailySummary };
});
