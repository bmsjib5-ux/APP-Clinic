'use strict';
// Clinic-wide settings (name, address, receipt text, ...) kept as key/value
// rows in clinic_settings, so every computer sees the same values.
const { SETTINGS_DEFAULTS } = require('../sample-data');
const { ApiError } = require('./repo');

// Allowed keys and their limits. Anything else sent to PUT is ignored.
const RULES = {
  clinic_name: { max: 120, required: true },
  clinic_address: { max: 500 },
  clinic_phone: { max: 60 },
  clinic_tax_id: { max: 30 },
  doctor_name: { max: 120 },
  doctor_license: { max: 60 },
  default_service_fee: { number: true },
  receipt_footer: { max: 300 },
  // {field: [phrase, ...]} as JSON text: ready-made phrases for the visit form.
  quick_phrases: { max: 20000, json: true }
};
const LABELS = {
  clinic_name: 'ชื่อคลินิก', clinic_address: 'ที่อยู่คลินิก', clinic_phone: 'เบอร์โทรคลินิก',
  clinic_tax_id: 'เลขประจำตัวผู้เสียภาษี', doctor_name: 'ชื่อแพทย์ผู้ตรวจ', doctor_license: 'เลขใบอนุญาต',
  default_service_fee: 'ค่าบริการแพทย์เริ่มต้น', receipt_footer: 'ข้อความท้ายใบเสร็จ',
  quick_phrases: 'ข้อความสำเร็จรูป'
};

// Parses quick phrases and returns them tidy: trimmed, no blanks, no repeats.
function phraseJson(text, label) {
  let o;
  try { o = JSON.parse(text); } catch (e) { o = null; }
  const bad = () => new ApiError(400, `"${label}" ต้องเป็นรายการข้อความ`, 'BAD_VALUE');
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad();
  const out = {};
  for (const [k, list] of Object.entries(o)) {
    if (!Array.isArray(list) || list.some(x => typeof x !== 'string')) throw bad();
    out[k] = [...new Set(list.map(x => x.trim()).filter(Boolean))];
  }
  return JSON.stringify(out);
}

async function ensureSettingsTable(db) {
  const q = db.quote;
  await db.query(
    `CREATE TABLE IF NOT EXISTS ${q('clinic_settings')} (${q('setting_key')} VARCHAR(64) PRIMARY KEY, ${q('setting_value')} TEXT)` +
    (db.dialect === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '')
  );
}

function decode(key, raw) {
  if (RULES[key].number) return raw === null || raw === '' ? null : Number(raw);
  return raw ?? '';
}

async function getSettings(db) {
  const q = db.quote;
  const { rows } = await db.query(`SELECT ${q('setting_key')} AS k, ${q('setting_value')} AS v FROM ${q('clinic_settings')}`);
  const out = { ...SETTINGS_DEFAULTS };
  for (const r of rows) if (RULES[r.k]) out[r.k] = decode(r.k, r.v);
  return out;
}

// Validates every known key in body; returns [key, storedText] pairs.
function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'ข้อมูลที่ส่งมาไม่ถูกต้อง');
  const pairs = [];
  for (const [key, rule] of Object.entries(RULES)) {
    if (!(key in body)) continue;
    const v = body[key];
    if (rule.number) {
      if (v === null || v === '') { pairs.push([key, null]); continue; }
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw new ApiError(400, `"${LABELS[key]}" ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`, 'BAD_VALUE');
      pairs.push([key, String(n)]);
      continue;
    }
    const text = v == null ? '' : String(v).trim();
    if (rule.required && !text) throw new ApiError(400, `กรุณากรอก "${LABELS[key]}"`, 'REQUIRED');
    if (text.length > rule.max) throw new ApiError(400, `"${LABELS[key]}" ยาวเกิน ${rule.max} ตัวอักษร`, 'TOO_LONG');
    pairs.push([key, rule.json ? phraseJson(text, LABELS[key]) : text]);
  }
  return pairs;
}

async function saveSettings(db, body) {
  const pairs = validate(body);
  const q = db.quote;
  const upsert = db.dialect === 'pg'
    ? `INSERT INTO ${q('clinic_settings')} (${q('setting_key')}, ${q('setting_value')}) VALUES (?, ?) ON CONFLICT (${q('setting_key')}) DO UPDATE SET ${q('setting_value')} = EXCLUDED.${q('setting_value')}`
    : `INSERT INTO ${q('clinic_settings')} (${q('setting_key')}, ${q('setting_value')}) VALUES (?, ?) ON DUPLICATE KEY UPDATE ${q('setting_value')} = VALUES(${q('setting_value')})`;
  await db.transaction(async tx => {
    for (const [k, v] of pairs) await tx.query(upsert, [k, v]);
  });
  return getSettings(db);
}

module.exports = { ensureSettingsTable, getSettings, saveSettings, SETTINGS_RULES: RULES };
