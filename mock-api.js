/*
 * Demo data layer for static hosting (Render static site, GitHub Pages).
 *
 * The page talks to a REST API at api/<table>. When that API is not
 * available (a plain static host returns 404 / non-JSON), this script
 * answers those requests in the browser from sample data kept in
 * localStorage, so the app can be tried out. When a real API answers,
 * nothing here is used.
 */
(function () {
  'use strict';
  const STORE_KEY = 'clinic-demo-v3'; // v2: visits gained screening fields; v3: appointment date
  const realFetch = window.fetch.bind(window);

  const seed = () => window.ClinicSampleData.buildSampleData();

  let db;
  function load() {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { db = null; }
    if (!db || !db.patients) { db = seed(); save(); }
    // Demo data saved before a table existed: add that table from the sample.
    const fresh = seed();
    let added = false;
    for (const name of window.ClinicSampleData.TABLE_ORDER) {
      if (!Array.isArray(db[name])) { db[name] = name === 'visit_charges' ? [] : fresh[name]; added = true; }
    }
    // charge items saved before they could add themselves: take the sample's words for the same item
    (db.charge_items || []).forEach(c => {
      if ('auto_words' in c) return;
      const f = (fresh.charge_items || []).find(x => x.id === c.id && x.item_name === c.item_name);
      c.auto_words = f ? f.auto_words : ''; c.auto_all = false; added = true;
    });
    // visits saved before queue numbers existed: number them by arrival time within the day, as the server does
    if ((db.visits || []).some(v => v.queue_no == null)) {
      const top = {};
      db.visits.forEach(v => { if (v.queue_no != null) { const d = String(v.visit_date).slice(0, 10); top[d] = Math.max(top[d] || 0, +v.queue_no); } });
      [...db.visits].sort((a, b) => String(a.visit_date).localeCompare(String(b.visit_date)) || a.id - b.id)
        .forEach(v => { if (v.queue_no == null) { const d = String(v.visit_date).slice(0, 10); v.queue_no = top[d] = (top[d] || 0) + 1; } });
      added = true;
    }
    if (added) save();
    return db;
  }
  // another tab (the queue display) changed the demo data: read it again
  window.addEventListener('storage', e => { if (e.key === STORE_KEY) db = null; });
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked: keep in memory */ } }

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const CONTROL = new Set(['q', 'sort', 'order', 'limit', 'offset']);

  function cmp(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a).localeCompare(String(b), 'th');
  }

  function handle(method, path, params, body) {
    const data = load();
    // Stock, as on the server (rules in stock-rules.js): drugs leave the shelf once the visit is
    // dispensed or paid; a removed or switched prescription puts back what it took.
    const counted = m => m && m.stock_qty != null && m.stock_qty !== '';
    const syncStock = vid => {
      const v = data.visits.find(x => x.id === Number(vid));
      if (!v) return;
      for (const m of window.ClinicStock.stockMoves(v.status, data.prescriptions.filter(r => Number(r.visit_id) === v.id))) {
        const med = data.medicines.find(x => x.id === Number(m.medicine_id));
        if (counted(med)) med.stock_qty = Number(med.stock_qty) - m.delta;
        data.prescriptions.find(r => r.id === m.id).stock_out = m.target;
      }
    };
    const putBack = r => {
      const n = Number(r && r.stock_out) || 0, med = n && data.medicines.find(x => x.id === Number(r.medicine_id));
      if (counted(med)) med.stock_qty = Number(med.stock_qty) + n;
    };
    if (path.split('/')[0] === 'prescriptions' && body && 'stock_out' in body) { body = Object.assign({}, body); delete body.stock_out; }
    const [table, rawId] = path.split('/');
    // No card reader in the browser demo: a made-up card, so the flow can be tried.
    if (table === 'idcard' && !rawId) {
      const d12 = '199000100010'; // the same card every time, as a real one would be
      const cid = d12 + (11 - [...d12].reduce((s, d, i) => s + Number(d) * (13 - i), 0) % 11) % 10;
      return json(200, { demo: true, citizen_id: cid, title: 'นางสาว', first_name: 'ทดลอง', last_name: 'อ่านบัตร', full_name: 'ทดลอง อ่านบัตร',
        name_en: 'Miss Thodlong Anbat', gender: 'หญิง', birth_date: '1995-06-15', address: '99/9 หมู่ที่ 1 ตำบลตัวอย่าง อำเภอตัวอย่าง จังหวัดตัวอย่าง', reader: 'ตัวอย่าง' });
    }
    // Same rule as the server: the ID number kept as 13 digits with a correct check digit, once per patient.
    if (table === 'patients' && body && typeof body === 'object' && 'citizen_id' in body && window.ClinicIdCard) {
      const d = window.ClinicIdCard.cidDigits(body.citizen_id);
      if (d && !window.ClinicIdCard.cidValid(d)) return json(400, { error: 'เลขบัตรประชาชนไม่ถูกต้อง ตรวจ 13 หลักอีกครั้ง (หลักสุดท้ายไม่ตรงกับเลขตรวจสอบ)', code: 'BAD_CID' });
      if (d && (data.patients || []).some(p => String(p.citizen_id || '') === d && p.id !== Number(rawId))) return json(409, { error: 'เลขบัตรประชาชนนี้มีทะเบียนผู้ป่วยอยู่แล้ว ค้นเวชระเบียนด้วยเลขบัตรเพื่อเปิดทะเบียนเดิม', code: 'DUPLICATE' });
      body = Object.assign({}, body, { citizen_id: d || null });
    }
    if (table === 'settings' && !rawId) {
      const defaults = window.ClinicSampleData.SETTINGS_DEFAULTS;
      if (method === 'PUT' && body && typeof body === 'object') {
        const next = {};
        for (const k of Object.keys(defaults)) if (k in body) next[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
        if ('clinic_name' in next && !next.clinic_name) return json(400, { error: 'กรุณากรอก "ชื่อคลินิก"' });
        data.settings = Object.assign({}, data.settings, next);
        save();
      } else if (method !== 'GET') return json(405, { error: 'ไม่รองรับคำสั่งนี้' });
      return json(200, Object.assign({}, defaults, data.settings));
    }
    // POST visits/:id/scan — same rules as the server's scanBarcode
    const sub = path.split('/')[2];
    if (table === 'visits' && sub === 'scan' && method === 'POST') {
      const vid = Number(rawId), code = String((body || {}).barcode || '').replace(/[\r\n\t]/g, '').trim();
      if (!data.visits.some(v => v.id === vid)) return json(404, { error: 'ไม่พบการตรวจนี้', code: 'NOT_FOUND' });
      const bc = (data.medicine_barcodes || []).find(b => b.barcode === code);
      if (!bc) return json(404, { error: 'ไม่พบยาที่มีบาร์โค้ดนี้ — เพิ่มบาร์โค้ดที่หน้าตั้งค่า → รายการยา', code: 'NO_BARCODE' });
      const medicine = data.medicines.find(m => m.id === Number(bc.medicine_id));
      const added = Math.max(1, Number(bc.qty_per_scan) || 1);
      if ((data.payments || []).some(p => Number(p.visit_id) === vid)) return json(409, { error: 'การตรวจนี้ชำระเงินและออกใบเสร็จแล้ว จึงเพิ่ม แก้ไข หรือลบค่าใช้จ่ายไม่ได้', code: 'PAID' });
      const have = data.prescriptions.find(r => Number(r.visit_id) === vid && Number(r.medicine_id) === medicine.id);
      if (have) { have.quantity = Number(have.quantity || 0) + added; have.sticker_printed = false; syncStock(vid); save(); return json(200, { prescription: have, medicine, created: false, added }); }
      if (!String(medicine.default_usage || '').trim()) return json(422, { error: `ยา “${medicine.drug_name}” ยังไม่ได้ตั้งวิธีใช้ — กรอกวิธีใช้ในฟอร์มที่เปิดขึ้น`, code: 'NO_USAGE', medicine_id: medicine.id, added });
      const row = { id: data.prescriptions.reduce((m, r) => Math.max(m, r.id), 0) + 1, visit_id: vid, medicine_id: medicine.id, quantity: added, usage_instruction: medicine.default_usage, meal_timing: 'หลังอาหาร', sticker_printed: false };
      data.prescriptions.push(row); syncStock(vid); save();
      return json(200, { prescription: row, medicine, created: true, added });
    }
    // files attached to a visit: kept in the demo store, 1 MB each (browser storage is small)
    if ((table === 'visits' && sub === 'files') || table === 'files' || table === 'visit_files') {
      const files = data.visit_files = data.visit_files || [];
      const metaOf = f => ({ id: f.id, visit_id: f.visit_id, file_name: f.file_name, mime: f.mime, size: f.size, created_at: f.created_at, url: `data:${f.mime};base64,${f.data}` });
      if (table === 'visit_files') {
        if (rawId !== 'counts' || method !== 'GET') return json(404, { error: 'ไม่พบ API นี้' });
        const want = new Set(String(params.get('visit_id_in') || '').split(',').map(Number));
        const out = {};
        files.forEach(f => { if (want.has(Number(f.visit_id))) out[f.visit_id] = (out[f.visit_id] || 0) + 1; });
        return json(200, out);
      }
      if (table === 'visits') {
        const vid = Number(rawId);
        if (!data.visits.some(v => v.id === vid)) return json(404, { error: 'ไม่พบการตรวจนี้', code: 'NOT_FOUND' });
        if (method === 'GET') return json(200, files.filter(f => Number(f.visit_id) === vid).map(metaOf));
        if (method !== 'POST') return json(405, { error: 'ไม่รองรับคำสั่งนี้' });
        const b = body || {};
        if (!['image/jpeg', 'image/png', 'application/pdf'].includes(b.mime)) return json(415, { error: 'แนบได้เฉพาะรูปภาพ (JPG, PNG) หรือไฟล์ PDF', code: 'BAD_TYPE' });
        const size = Math.floor(String(b.data || '').length * 3 / 4);
        if (size > 1024 * 1024) return json(413, { error: 'โหมดตัวอย่างรับไฟล์ไม่เกิน 1 MB', code: 'TOO_LARGE' });
        const d = new Date(), p2 = n => String(n).padStart(2, '0');
        const f = { id: files.reduce((m, x) => Math.max(m, x.id), 0) + 1, visit_id: vid, file_name: String(b.file_name || 'ไฟล์แนบ'), mime: b.mime, size, data: String(b.data || ''),
          created_at: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}` };
        files.push(f);
        try { save(); } catch (e) { files.pop(); return json(413, { error: 'พื้นที่เก็บข้อมูลของเบราว์เซอร์เต็ม ลบไฟล์เก่าก่อน', code: 'TOO_LARGE' }); }
        return json(201, metaOf(f));
      }
      const i = files.findIndex(f => f.id === Number(rawId));
      if (i < 0) return json(404, { error: 'ไม่พบไฟล์', code: 'NOT_FOUND' });
      if (method === 'GET') return json(200, metaOf(files[i]));
      if (method === 'DELETE') { files.splice(i, 1); save(); return json(200, { ok: true }); }
      return json(405, { error: 'ไม่รองรับคำสั่งนี้' });
    }
    // sending results online needs the clinic server and the internet
    if (table === 'visits' && sub === 'share') {
      if (method === 'GET' && path.split('/')[3] !== 'preview') return json(200, null);
      return json(501, { error: 'ไม่มีในโหมดตัวอย่าง — การส่งผลออนไลน์ใช้ได้เมื่อรันกับเซิร์ฟเวอร์ของคลินิก', code: 'DEMO' });
    }
    if (table === 'system') return json(404, { error: 'โหมดตัวอย่าง: ยังไม่ได้เชื่อมต่อฐานข้อมูลจริง ข้อมูลทั้งหมดเก็บอยู่ในเบราว์เซอร์นี้' });
    const rows = Array.isArray(data[table]) ? data[table] : null;
    if (!rows) return json(404, { error: `ไม่พบตาราง ${table}` });
    const id = rawId != null && rawId !== '' ? Number(decodeURIComponent(rawId)) : null;

    if (method === 'GET' && id == null) {
      let list = rows.slice();
      for (const [k, v] of params) {
        if (CONTROL.has(k) || (v === '' && !k.endsWith('_in'))) continue;
        const inList = /^(.+)_in$/.exec(k); // visit_id_in=3,8,12, as on the server
        if (inList) { const set = new Set(v.split(',').map(x => x.trim()).filter(Boolean)); list = list.filter(r => set.has(String(r[inList[1]] ?? ''))); continue; }
        const range = /^(.+)_(from|to)$/.exec(k); // appt_date_from / appt_date_to, as on the server
        if (range) { list = list.filter(r => r[range[1]] != null && (range[2] === 'from' ? String(r[range[1]]) >= v : String(r[range[1]]) <= v)); continue; }
        list = list.filter(r => String(r[k] ?? '') === v);
      }
      const q = (params.get('q') || '').trim().toLowerCase();
      if (q) list = list.filter(r => Object.entries(r).some(([k, v]) => k !== 'id' && typeof v === 'string' && v.toLowerCase().includes(q)));
      const sort = params.get('sort') || 'id';
      const dir = (params.get('order') || 'asc').toLowerCase() === 'desc' ? -1 : 1;
      list.sort((a, b) => dir * cmp(a[sort], b[sort]) || a.id - b.id);
      const total = list.length;
      const offset = Number(params.get('offset')) || 0;
      const limit = params.has('limit') ? Number(params.get('limit')) : total;
      return json(200, { rows: list.slice(offset, offset + limit), total });
    }

    const idx = id == null ? -1 : rows.findIndex(r => r.id === id);
    if (method === 'GET') return idx < 0 ? json(404, { error: 'ไม่พบข้อมูล' }) : json(200, rows[idx]);

    // Same rule as the server: one drug once in a visit.
    const dupOf = (row, selfId) => table === 'prescriptions' && row.visit_id != null && row.medicine_id != null &&
      rows.some(r => r.id !== selfId && Number(r.visit_id) === Number(row.visit_id) && Number(r.medicine_id) === Number(row.medicine_id));
    const DUP = { error: 'มียานี้ในการตรวจนี้แล้ว แก้จำนวนที่รายการเดิมแทน', code: 'DUPLICATE' };
    // Same rule as the server: a paid visit's charges are final.
    const LOCK = { prescriptions: ['visit_id', 'medicine_id', 'quantity'], visit_charges: ['visit_id', 'charge_item_id', 'quantity', 'unit_price'], visits: ['service_fee'] }[table];
    const PAID = { error: 'การตรวจนี้ชำระเงินและออกใบเสร็จแล้ว จึงเพิ่ม แก้ไข หรือลบค่าใช้จ่ายไม่ได้', code: 'PAID' };
    const paid = vid => vid != null && vid !== '' && (data.payments || []).some(p => Number(p.visit_id) === Number(vid));
    const same = (a, b) => { const e = v => v == null || v === ''; if (e(a) || e(b)) return e(a) && e(b); return (isFinite(a) && isFinite(b)) ? +a === +b : String(a) === String(b); };
    const locked = (before, after) => {
      if (!LOCK) return false;
      if (before && after && LOCK.every(c => !(c in after) || same(before[c], after[c]))) return false;
      return (table === 'visits' ? [before && before.id] : [before && before.visit_id, after && after.visit_id]).some(paid);
    };
    // Same rule as the server (charge-rules.js): charge items a visit now calls for add themselves,
    // never to a paid visit. Returns the names added.
    const autoAdd = (vid, before, after) => {
      if (!window.ClinicCharges || paid(vid)) return [];
      const vc = data.visit_charges = data.visit_charges || [];
      const have = vc.filter(r => Number(r.visit_id) === Number(vid)).map(r => r.charge_item_id);
      return window.ClinicCharges.autoCharges(data.charge_items || [], before, after, have).map(({ item }) => {
        vc.push({ id: vc.reduce((m, r) => Math.max(m, r.id), 0) + 1, visit_id: Number(vid), charge_item_id: item.id, quantity: 1, unit_price: Number(item.price) || 0 });
        return item.item_name;
      });
    };
    // Same rules as the server for drug sets: checked drugs kept as JSON, one set per name.
    if (table === 'drug_sets' && body && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      body = Object.assign({}, body);
      if ('set_name' in body) body.set_name = String(body.set_name || '').trim();
      if (method === 'POST' && !body.set_name) return json(400, { error: 'กรุณากรอก "ชื่อชุดยา"', code: 'REQUIRED' });
      if ('items' in body) { try { body.items = JSON.stringify(window.ClinicRx.cleanSetItems(body.items)); } catch (e) { return json(400, { error: e.message, code: 'BAD_SET' }); } }
      else if (method === 'POST') return json(400, { error: 'ชุดยาต้องมียาอย่างน้อย 1 รายการ', code: 'BAD_SET' });
      if (body.set_name != null && rows.some(r => r.id !== id && r.set_name === body.set_name)) return json(409, { error: 'มีชุดยาชื่อนี้แล้ว ตั้งชื่ออื่น หรือแก้ชุดยาเดิมแทน', code: 'DUPLICATE' });
    }
    // Same rules as the server for barcodes: trimmed, unique, at least 1 unit a scan.
    if (table === 'medicine_barcodes' && body && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      body = Object.assign({}, body);
      if ('barcode' in body) body.barcode = String(body.barcode || '').replace(/[\r\n\t]/g, '').trim();
      if ('qty_per_scan' in body && !(Number.isInteger(Number(body.qty_per_scan)) && Number(body.qty_per_scan) >= 1)) return json(400, { error: 'จำนวนต่อการสแกนต้องเป็นจำนวนเต็มอย่างน้อย 1', code: 'BAD_QTY' });
      if (body.barcode != null && rows.some(r => r.id !== id && r.barcode === body.barcode)) return json(409, { error: 'บาร์โค้ดนี้ใช้กับยาอื่นแล้ว', code: 'DUPLICATE' });
    }
    if (method === 'POST') {
      if (table === 'patients' && !String((body || {}).hn || '').trim()) { // this year's prefix, run carried on across years, as on the server
        const pre = String((new Date().getFullYear() + 543) % 100).padStart(2, '0') + '-';
        const top = rows.map(r => /^\d{2}-(\d{5,})$/.exec(String(r.hn || ''))).filter(Boolean).reduce((m, x) => Math.max(m, +x[1]), 0);
        body = Object.assign({}, body, { hn: pre + String(top + 1).padStart(5, '0') });
      }
      if (table === 'visits' && body && body.queue_no == null) { // next queue number of that day
        const d = String(body.visit_date || '').slice(0, 10);
        body = Object.assign({}, body, { queue_no: rows.filter(r => String(r.visit_date).slice(0, 10) === d).reduce((m, r) => Math.max(m, +r.queue_no || 0), 0) + 1 });
      }
      if (table === 'patients' && rows.some(r => String(r.hn) === String(body.hn))) return json(409, { error: 'เลข HN นี้มีผู้ป่วยใช้แล้ว', code: 'DUPLICATE' });
      if (dupOf(body || {})) return json(409, DUP);
      if (locked(null, body || {})) return json(409, PAID);
      const row = Object.assign({}, body || {}, { id: rows.reduce((m, r) => Math.max(m, r.id), 0) + 1 });
      rows.push(row);
      if (table === 'prescriptions') syncStock(row.visit_id);
      const added = table === 'visits' ? autoAdd(row.id, null, row) : [];
      save();
      return json(201, added.length ? Object.assign({}, row, { auto_added: added }) : row);
    }
    if (method === 'PUT' || method === 'PATCH') {
      if (idx < 0) return json(404, { error: 'ไม่พบข้อมูล' });
      if (dupOf(Object.assign({}, rows[idx], body || {}), id)) return json(409, DUP);
      if (table === 'patients' && body && body.hn != null && rows.some(r => r.id !== id && String(r.hn) === String(body.hn))) return json(409, { error: 'เลข HN นี้มีผู้ป่วยใช้แล้ว', code: 'DUPLICATE' });
      if (locked(rows[idx], body || {})) return json(409, PAID);
      const before = rows[idx];
      rows[idx] = Object.assign({}, rows[idx], body || {}, { id });
      if (table === 'prescriptions') {
        if (['medicine_id', 'visit_id'].some(c => !same(before[c], rows[idx][c])) && Number(before.stock_out)) { putBack(before); rows[idx].stock_out = 0; }
        syncStock(rows[idx].visit_id);
      } else if (table === 'visits' && body && 'status' in body) syncStock(id);
      const added = table === 'visits' ? autoAdd(id, before, body || {}) : [];
      save();
      return json(200, added.length ? Object.assign({}, rows[idx], { auto_added: added }) : rows[idx]);
    }
    if (method === 'DELETE') {
      if (idx < 0) return json(404, { error: 'ไม่พบข้อมูล' });
      if (table !== 'visits' && locked(rows[idx], null)) return json(409, PAID);
      const [gone] = rows.splice(idx, 1);
      if (table === 'prescriptions') putBack(gone);
      save();
      return json(200, { ok: true });
    }
    return json(405, { error: 'ไม่รองรับคำสั่งนี้' });
  }

  // Use the demo data only when no real API answers.
  let modePromise = null;
  function demoMode() {
    if (!modePromise) {
      modePromise = realFetch('api/patients?limit=1', { headers: { Accept: 'application/json' } })
        .then(async r => {
          if (!r.ok) return true;
          try { const d = await r.json(); return !(d && Array.isArray(d.rows)); } catch (e) { return true; }
        })
        .catch(() => true)
        .then(demo => { if (demo) showBadge(); return demo; });
    }
    return modePromise;
  }

  function showBadge() {
    const add = () => {
      if (document.getElementById('demoBadge')) return;
      const b = document.createElement('div');
      b.id = 'demoBadge';
      b.setAttribute('role', 'note');
      b.innerHTML = 'โหมดตัวอย่าง: ข้อมูลเก็บในเบราว์เซอร์นี้เท่านั้น <button type="button">ล้างกลับเป็นข้อมูลตัวอย่าง</button>';
      b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;background:#fff8e1;color:#5d4300;border:1px solid #f0c36d;border-radius:10px;padding:8px 12px;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.12);max-width:calc(100vw - 24px)';
      const btn = b.querySelector('button');
      btn.style.cssText = 'margin-left:8px;font:inherit;font-size:13px;padding:3px 8px;border-radius:6px;border:1px solid #c9a043;background:#fff;cursor:pointer';
      btn.onclick = async () => {
        const msg = 'ล้างข้อมูลที่แก้ไขในเบราว์เซอร์นี้ แล้วกลับไปใช้ข้อมูลตัวอย่างใช่ไหม?';
        const ok = window.confirmBox // the page's own popup; the browser's only if the page has none
          ? await window.confirmBox(msg, { title: 'ล้างข้อมูลตัวอย่าง', yes: 'ล้างข้อมูล', no: 'ยกเลิก' })
          : confirm(msg);
        if (!ok) return;
        localStorage.removeItem(STORE_KEY); location.reload();
      };
      document.body.appendChild(b);
    };
    if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  }

  window.fetch = async function (input, init) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const base = new URL('api/', location.href).pathname;
    if (!url.pathname.startsWith(base) || !(await demoMode())) return realFetch(input, init);
    const method = ((init && init.method) || 'GET').toUpperCase();
    let body = null;
    if (init && init.body) { try { body = JSON.parse(init.body); } catch (e) { body = null; } }
    return handle(method, url.pathname.slice(base.length), url.searchParams, body);
  };
})();
