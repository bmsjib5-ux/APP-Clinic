/*
 * The Thai national ID card (บัตรประชาชน), shared by the server (server/idcard.js reads the chip),
 * the page and the browser demo.
 *   cidValid / cidDigits / formatCid   the 13-digit number and its check digit
 *   tis620                             the card's Thai text encoding to a string
 *   parseCard                          the chip's fields (hex, as read) to a patient's details
 * Fields on the chip are '#'-separated: name "นาย#สมชาย##ใจดี" (title, first, middle, last),
 * address "บ้านเลขที่#หมู่#ตรอก#ซอย#ถนน#ตำบล#อำเภอ#จังหวัด"; birth date is Buddhist-era YYYYMMDD,
 * with 00 for a day or month the registry does not know; gender is 1 (male) or 2 (female).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicIdCard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const cidDigits = s => String(s == null ? '' : s).replace(/\D/g, '');
  function cidValid(s) {
    const d = cidDigits(s);
    if (!/^\d{13}$/.test(d)) return false;
    const sum = [...d.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (13 - i), 0);
    return (11 - sum % 11) % 10 === Number(d[12]);
  }
  const formatCid = s => { const d = cidDigits(s); return d.length === 13 ? `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}` : d; };

  // TIS-620: 0xA1–0xFB are Thai letters U+0E01–U+0E5B; below 0x80 is ASCII
  function tis620(bytes) {
    let s = '';
    for (const b of bytes) {
      if (b >= 0xA1 && b <= 0xFB) s += String.fromCharCode(b + 0x0D60);
      else if (b >= 0x20 && b < 0x7F) s += String.fromCharCode(b);
    }
    return s;
  }
  const fromHex = h => {
    const out = [];
    for (let i = 0; i + 1 < String(h || '').length; i += 2) out.push(parseInt(h.substr(i, 2), 16));
    return out;
  };
  const text = h => tis620(fromHex(h)).trim();
  const parts = s => s.split('#').map(x => x.trim());

  // Everyday titles are left out of the name, as the clinic writes names; others (ด.ช., ด.ญ., ranks) stay.
  const PLAIN_TITLES = new Set(['นาย', 'นาง', 'นางสาว', 'น.ส.']);

  function birthDate(s) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s || '').trim());
    if (!m || m[2] === '00' || m[3] === '00') return null;
    const y = Number(m[1]) - 543, mo = Number(m[2]), d = Number(m[3]);
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
    return `${y}-${m[2]}-${m[3]}`;
  }

  function parseCard(f) {
    const citizen_id = cidDigits(text(f.cid));
    if (!cidValid(citizen_id)) throw new Error('อ่านเลขบัตรประชาชนจากบัตรไม่ได้ ลองถอดบัตรแล้วเสียบใหม่');
    const [title = '', first = '', middle = '', last = ''] = parts(text(f.th));
    const given = [first, middle].filter(Boolean).join(' ');
    const full_name = ((PLAIN_TITLES.has(title) ? '' : title) + given + (last ? ' ' + last : '')).trim();
    const en = f.en ? parts(text(f.en)).filter(Boolean).join(' ') : '';
    const g = text(f.gender);
    return {
      citizen_id, title, first_name: given, last_name: last, full_name, name_en: en,
      gender: g === '1' ? 'ชาย' : g === '2' ? 'หญิง' : '',
      birth_date: birthDate(text(f.dob)),
      address: f.address ? parts(text(f.address)).filter(Boolean).join(' ') : ''
    };
  }

  return { cidValid, cidDigits, formatCid, tis620, parseCard, birthDate };
});
