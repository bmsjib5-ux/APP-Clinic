/*
 * Drug stock rules, shared by the server (server/repo.js), the browser demo
 * (mock-api.js) and the page (low-stock warning).
 *
 * A visit's drugs leave the shelf when it is dispensed (ตรวจแล้ว จ่ายยาแล้ว) or
 * paid (ชำระเงินแล้ว). Each prescription row remembers how much it took out
 * (stock_out), so saving again never takes it twice, a changed quantity takes
 * out only the difference, and moving the visit back puts the drugs back.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicStock = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const OUT_STATUSES = ['ตรวจแล้ว จ่ายยาแล้ว', 'ชำระเงินแล้ว'];

  // [{id, medicine_id, target, delta}] for the rows whose stock must change: medicine stock -= delta,
  // row.stock_out = target.
  function stockMoves(status, rows) {
    const out = OUT_STATUSES.includes(status);
    return (rows || []).map(r => {
      const target = out ? Math.max(0, Number(r.quantity) || 0) : 0;
      return { id: r.id, medicine_id: r.medicine_id, target, delta: target - (Number(r.stock_out) || 0) };
    }).filter(m => m.delta !== 0);
  }

  const blank = v => v == null || v === '';
  // Drugs whose stock is counted and is at or under their warning level (no level: out of stock).
  function lowStock(medicines) {
    return (medicines || []).filter(m => !blank(m.stock_qty) && Number(m.stock_qty) <= (blank(m.min_stock) ? 0 : Number(m.min_stock)));
  }

  return { OUT_STATUSES, stockMoves, lowStock };
});
