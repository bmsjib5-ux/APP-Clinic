/*
 * Prescription helpers, shared by the page, the server (server/repo.js) and the browser demo
 * (mock-api.js):
 *   rxQty         how many units a usage text needs for some days ("ครั้งละ 1 เม็ด วันละ 3 ครั้ง" × 5 = 15)
 *   setMatches    whether a drug set (ชุดยาตามโรค) fits a diagnosis
 *   cleanSetItems checks and tidies the drugs of a set
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicRx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MEALS = ['ก่อนอาหาร', 'หลังอาหาร', 'ก่อนนอน', 'เมื่อมีอาการ', 'ใช้ภายนอก'];
  // taken only when needed: no fixed amount a day, so the quantity is the doctor's call
  const AS_NEEDED = /เวลามี|เมื่อมี|ถ้ามี|หากมี|เวลาปวด|เวลาไข้|เมื่อปวด|เมื่อจำเป็น|\bprn\b/i;
  const thaiDigits = s => s.replace(/[๐-๙]/g, d => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
  const num = s => { const f = /^(\d+)\/(\d+)$/.exec(s); return f ? Number(f[1]) / Number(f[2]) : Number(s); };

  // Units for `days` days, rounded up; null when the text does not say how much and how often in
  // the drug's own unit (spoons from a bottle, cream, "when needed").
  function rxQty(usage, unit, days) {
    const d = Number(days);
    if (!(Number.isInteger(d) && d > 0 && d <= 365) || !unit) return null;
    const t = thaiDigits(String(usage || '')).replace(/ครึ่ง/g, ' 1/2 ');
    if (AS_NEEDED.test(t)) return null;
    const dose = /ครั้งละ\s*(\d+\/\d+|\d+(?:\.\d+)?)(?:\s*-\s*(\d+\/\d+|\d+(?:\.\d+)?))?\s*(\S+)/.exec(t);
    if (!dose || !dose[3].startsWith(String(unit).trim())) return null;
    const each = Math.max(num(dose[1]), dose[2] ? num(dose[2]) : 0);
    let times = null;
    const perDay = /วันละ\s*(\d+)?\s*ครั้ง/.exec(t);
    const hours = /ทุก\s*(\d+)(?:\s*-\s*(\d+))?\s*ชั่วโมง/.exec(t);
    if (perDay) times = perDay[1] ? Number(perDay[1]) : 1;
    else if (hours) times = Math.floor(24 / Number(hours[1]));
    else {
      const slots = [/เช้า/, /กลางวัน|เที่ยง/, /เย็น/, /ก่อนนอน/].filter(r => r.test(t)).length;
      if (slots) times = slots;
    }
    if (!(each > 0 && times > 0)) return null;
    return Math.ceil(each * times * d - 1e-9);
  }

  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
  function setMatches(set, diagnosis) {
    const dx = norm(diagnosis);
    if (!dx || !set) return false;
    return [set.set_name, ...String(set.diagnosis || '').split(/[,;\n]/)].map(norm).some(k => k.length >= 2 && dx.includes(k));
  }

  const fail = msg => Object.assign(new Error(msg), { code: 'BAD_SET' });
  function cleanSetItems(items) {
    let list = items;
    if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = null; } }
    if (!Array.isArray(list) || !list.length) throw fail('ชุดยาต้องมียาอย่างน้อย 1 รายการ');
    if (list.length > 30) throw fail('ชุดยามียาได้ไม่เกิน 30 รายการ');
    const seen = new Set();
    return list.map(r => {
      r = r || {};
      const medicine_id = Number(r.medicine_id), quantity = Number(r.quantity);
      if (!(Number.isInteger(medicine_id) && medicine_id > 0) || r.medicine_id === '') throw fail('เลือกยาให้ครบทุกแถว');
      if (!(Number.isInteger(quantity) && quantity >= 1)) throw fail('จำนวนยาต้องเป็นจำนวนเต็มอย่างน้อย 1');
      const usage_instruction = String(r.usage_instruction || '').trim();
      if (!usage_instruction) throw fail('กรอกวิธีใช้ให้ครบทุกแถว');
      const meal_timing = r.meal_timing ? String(r.meal_timing) : null;
      if (meal_timing && !MEALS.includes(meal_timing)) throw fail(`เวลาทาน “${meal_timing}” ไม่มีในรายการ`);
      if (seen.has(medicine_id)) throw fail('มียาซ้ำในชุดยา — แต่ละยาใส่ได้ครั้งเดียว');
      seen.add(medicine_id);
      return { medicine_id, quantity, usage_instruction, meal_timing };
    });
  }

  return { MEALS, rxQty, setMatches, cleanSetItems };
});
