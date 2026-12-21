/*
 * Charges that add themselves to a visit (ค่าบริการอัตโนมัติ), shared by the page, the server
 * (server/repo.js) and the browser demo (mock-api.js). A charge item can be set to
 *   auto_all    added to every new visit (e.g. a consultation fee)
 *   auto_words  added when the visit's notes come to mention one of these words (e.g. "พ่นยา, nebulizer")
 * A word adds its item only when it newly appears, so a charge removed by hand is not brought back by
 * the next save; a paid visit is never touched (the server checks that).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicCharges = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // what happened at this visit; not past history (pmh, hpi) or the next appointment's note
  const TEXT_FIELDS = ['symptoms', 'nursing_note', 'physical_exam', 'diagnosis'];
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  const isOn = v => v === true || v === 1 || v === '1' || v === 't' || v === 'true';

  const wordsOf = item => String((item && item.auto_words) || '').split(/[,;\n]/).map(norm).filter(w => w.length >= 2);
  const visitText = v => TEXT_FIELDS.map(k => norm(v && v[k])).filter(Boolean).join(' \n ');
  const wordIn = (item, text) => wordsOf(item).find(w => text.includes(w)) || null;
  const touchesText = v => !!v && TEXT_FIELDS.some(k => k in v);

  // Items to add to a visit, as [{item, why}]. before: the visit as it was (null for a new one);
  // after: the visit as saved (for an update, only the fields sent are needed: the rest are
  // taken from before); have: charge_item ids already on the visit.
  function autoCharges(items, before, after, have) {
    const isNew = !before;
    if (!isNew && !touchesText(after)) return [];
    const now = visitText(isNew ? after : Object.assign({}, before, after));
    const was = isNew ? '' : visitText(before);
    const got = new Set((have || []).map(Number));
    const out = [];
    for (const item of items || []) {
      if (!item || item.active === false || got.has(Number(item.id))) continue;
      if (isNew && isOn(item.auto_all)) { out.push({ item, why: 'ทุกการตรวจ' }); continue; }
      const w = wordIn(item, now);
      if (w && !(was && wordIn(item, was))) out.push({ item, why: w });
    }
    return out;
  }

  return { TEXT_FIELDS, wordsOf, visitText, autoCharges, isOn };
});
