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
  const STORE_KEY = 'clinic-demo-v1';
  const realFetch = window.fetch.bind(window);

  const pad = n => String(n).padStart(2, '0');
  function dt(daysAgo, hh, mm) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(hh)}:${pad(mm)}:00`;
  }
  function rc(daysAgo, hh, mm, ss) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return `RC${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(hh)}${pad(mm)}${pad(ss)}`;
  }

  function seed() {
    const patients = [
      ['HN-0001', 'สมชาย ใจดี', 'ชาย', '1968-03-12', '081-234-5678', 'เพนิซิลลิน', 'ความดันโลหิตสูง', '12/3 ถ.สุขุมวิท ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      ['HN-0002', 'สมหญิง รักสุข', 'หญิง', '1975-07-21', '089-876-5432', '', 'เบาหวานชนิดที่ 2', '45 หมู่ 2 ต.บ้านเป็ด อ.เมือง จ.ขอนแก่น'],
      ['HN-0003', 'วิชัย ทองดี', 'ชาย', '1990-11-02', '086-111-2233', 'แอสไพริน', '', '88/9 ถ.มิตรภาพ ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      ['HN-0004', 'มาลี แสงจันทร์', 'หญิง', '1958-01-30', '092-345-6789', '', 'ไขมันในเลือดสูง, ความดันโลหิตสูง', '7 ซ.ศรีจันทร์ 3 ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      ['HN-0005', 'ด.ช.ภูมิ รักเรียน', 'ชาย', '2016-05-14', '083-555-0101', 'ซัลฟา', 'หอบหืด', '102 หมู่ 5 ต.ศิลา อ.เมือง จ.ขอนแก่น'],
      ['HN-0006', 'ประเสริฐ บุญมา', 'ชาย', '1982-09-08', '087-222-4455', '', '', '9/1 ถ.กลางเมือง ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      ['HN-0007', 'นภา ศรีสุข', 'หญิง', '1995-12-25', '095-678-1234', '', 'ภูมิแพ้อากาศ', '33 หมู่ 8 ต.พระลับ อ.เมือง จ.ขอนแก่น'],
      ['HN-0008', 'บุญเรือน คำมี', 'หญิง', '1949-04-17', '080-999-8877', 'ไอบูโพรเฟน', 'โรคไตเรื้อรัง', '15 หมู่ 1 ต.บ้านค้อ อ.เมือง จ.ขอนแก่น'],
      ['HN-0009', 'ธนพล วงศ์ใหญ่', 'ชาย', '2001-02-03', '061-444-7788', '', '', '220 ถ.ประชาสโมสร ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      ['HN-0010', 'กาญจนา พรหมมา', 'หญิง', '1987-06-09', '063-321-6547', '', 'ไมเกรน', '5/7 ซ.หน้าเมือง 12 ต.ในเมือง อ.เมือง จ.ขอนแก่น']
    ].map((r, i) => ({ id: i + 1, hn: r[0], full_name: r[1], gender: r[2], birth_date: r[3], phone: r[4], drug_allergy: r[5], chronic_disease: r[6], address: r[7] }));

    const medicines = [
      ['พาราเซตามอล', '500 มก.', 'เม็ด', 1, 'ครั้งละ 1-2 เม็ด ทุก 4-6 ชั่วโมง เวลามีไข้หรือปวด', 'ไม่ควรเกินวันละ 8 เม็ด', 1200],
      ['อะม็อกซีซิลลิน', '500 มก.', 'แคปซูล', 3, 'ครั้งละ 1 แคปซูล วันละ 3 ครั้ง', 'ทานจนหมด ห้ามหยุดยาเอง', 400],
      ['คลอร์เฟนิรามีน', '4 มก.', 'เม็ด', 0.5, 'ครั้งละ 1 เม็ด วันละ 3 ครั้ง', 'ทำให้ง่วง ห้ามขับรถ', 800],
      ['ยาแก้ไอน้ำดำ', '60 มล.', 'ขวด', 35, 'ครั้งละ 1 ช้อนชา วันละ 3 ครั้ง', 'เขย่าขวดก่อนใช้', 60],
      ['โอเมพราโซล', '20 มก.', 'แคปซูล', 4, 'ครั้งละ 1 แคปซูล วันละ 1 ครั้ง', 'ทานก่อนอาหารเช้า 30 นาที', 300],
      ['ไอบูโพรเฟน', '400 มก.', 'เม็ด', 2, 'ครั้งละ 1 เม็ด วันละ 3 ครั้ง', 'ทานหลังอาหารทันที ระวังในผู้ป่วยโรคไต', 500],
      ['ผงเกลือแร่ ORS', '1 ซอง', 'ซอง', 6, 'ละลายน้ำ 250 มล. จิบบ่อยๆ', '', 150],
      ['ครีมไตรแอมซิโนโลน', '0.1% 5 กรัม', 'หลอด', 45, 'ทาบางๆ บริเวณที่เป็น วันละ 2 ครั้ง', 'ห้ามทาบริเวณใบหน้า', 40],
      ['เมทฟอร์มิน', '500 มก.', 'เม็ด', 1.5, 'ครั้งละ 1 เม็ด วันละ 2 ครั้ง', '', 900],
      ['แอมโลดิปีน', '5 มก.', 'เม็ด', 2, 'ครั้งละ 1 เม็ด วันละ 1 ครั้ง', 'อาจมีอาการข้อเท้าบวม', 600],
      ['ลอราทาดีน', '10 มก.', 'เม็ด', 2, 'ครั้งละ 1 เม็ด วันละ 1 ครั้ง', '', 350],
      ['ซัลบูทามอล (ยาพ่น)', '100 ไมโครกรัม', 'ขวด', 120, 'พ่น 1-2 ครั้ง เมื่อมีอาการหอบ', 'บ้วนปากหลังใช้', 25]
    ].map((r, i) => ({ id: i + 1, drug_name: r[0], strength: r[1], unit: r[2], price_per_unit: r[3], default_usage: r[4], warning: r[5], stock_qty: r[6] }));

    const W = 'รอตรวจ', R = 'ตรวจแล้ว รอจ่ายยา', P = 'ชำระเงินแล้ว';
    // [patient_id, daysAgo, hh, mm, symptoms, vitals, diagnosis, fee, status, note]
    const visits = [
      [1, 0, 8, 45, 'ปวดศีรษะ เวียนหัว 2 วัน', 'BP 158/96, T 36.8, P 88', 'ความดันโลหิตสูงควบคุมไม่ได้', 200, W, ''],
      [7, 0, 9, 10, 'คัดจมูก น้ำมูกใส จาม 3 วัน', 'BP 112/70, T 37.2, P 80', 'โรคจมูกอักเสบจากภูมิแพ้', 150, W, ''],
      [9, 0, 9, 30, 'เจ็บคอ ไข้ กลืนลำบาก', 'BP 118/76, T 38.4, P 96', 'ต่อมทอนซิลอักเสบ', 200, W, ''],
      [3, 0, 8, 15, 'ไข้ ไอ มีเสมหะ 4 วัน', 'BP 120/78, T 38.1, P 92', 'หลอดลมอักเสบเฉียบพลัน', 200, R, 'นัดติดตามอาการ 1 สัปดาห์'],
      [5, 0, 8, 30, 'ไอ หอบเหนื่อยตอนกลางคืน', 'T 37.0, P 104, RR 26', 'หอบหืดกำเริบ', 200, R, 'สอนวิธีใช้ยาพ่นให้ผู้ปกครองแล้ว'],
      [10, 0, 7, 50, 'ปวดศีรษะข้างเดียว คลื่นไส้', 'BP 124/80, T 36.7, P 78', 'ไมเกรน', 150, R, ''],
      [2, 1, 10, 0, 'ตรวจติดตามเบาหวาน', 'BP 130/82, FBS 142', 'เบาหวานชนิดที่ 2', 200, P, 'นัด 1 เดือน เจาะเลือดก่อนมา'],
      [6, 1, 14, 20, 'ถ่ายเหลว 5 ครั้ง ปวดท้อง', 'BP 110/70, T 37.5, P 98', 'ลำไส้อักเสบเฉียบพลัน', 150, P, 'ดื่มน้ำเกลือแร่บ่อยๆ'],
      [4, 2, 9, 40, 'ตรวจติดตามความดัน ไขมัน', 'BP 138/86, P 74', 'ความดันโลหิตสูง, ไขมันในเลือดสูง', 200, P, 'นัด 2 เดือน'],
      [8, 3, 11, 15, 'ผื่นคันที่แขนทั้งสองข้าง', 'BP 142/88, T 36.6', 'ผื่นผิวหนังอักเสบ', 150, P, 'หลีกเลี่ยงยากลุ่ม NSAIDs'],
      [1, 30, 9, 0, 'ตรวจติดตามความดัน', 'BP 146/90, P 82', 'ความดันโลหิตสูง', 200, P, 'นัด 1 เดือน'],
      [7, 45, 16, 30, 'ผื่นคัน ลมพิษ หลังทานอาหารทะเล', 'BP 116/72, T 36.9', 'ลมพิษเฉียบพลัน', 150, P, ''],
      [3, 60, 13, 45, 'ปวดท้องใต้ลิ้นปี่ แสบร้อนกลางอก', 'BP 122/80, T 36.8', 'กรดไหลย้อน', 150, P, 'งดกาแฟ อาหารเผ็ด']
    ].map((r, i) => ({ id: i + 1, patient_id: r[0], visit_date: dt(r[1], r[2], r[3]), symptoms: r[4], vital_signs: r[5], diagnosis: r[6], service_fee: r[7], status: r[8], note: r[9] }));

    const AF = 'หลังอาหาร', BF = 'ก่อนอาหาร', BN = 'ก่อนนอน', PRN = 'เมื่อมีอาการ', EXT = 'ใช้ภายนอก';
    // [visit_id, medicine_id, quantity, meal_timing, printed]
    const rx = [
      [4, 2, 21, AF, false], [4, 1, 10, PRN, false], [4, 4, 1, AF, false],
      [5, 12, 1, PRN, false], [5, 1, 6, PRN, true],
      [6, 1, 10, PRN, false], [6, 6, 9, AF, false],
      [7, 9, 60, AF, true],
      [8, 7, 5, PRN, true], [8, 1, 10, PRN, true],
      [9, 10, 60, AF, true],
      [10, 8, 1, EXT, true], [10, 3, 15, AF, true],
      [11, 10, 30, AF, true],
      [12, 11, 10, AF, true], [12, 3, 10, AF, true],
      [13, 5, 14, BF, true]
    ];
    const medById = Object.fromEntries(medicines.map(m => [m.id, m]));
    const prescriptions = rx.map((r, i) => ({
      id: i + 1, visit_id: r[0], medicine_id: r[1], quantity: r[2],
      usage_instruction: medById[r[1]].default_usage, meal_timing: r[3], sticker_printed: r[4]
    }));

    const methods = ['เงินสด', 'โอนเงิน / พร้อมเพย์', 'บัตรเครดิต'];
    const discounts = { 9: 50, 11: 0 };
    const payments = visits.filter(v => v.status === P).map((v, i) => {
      const med = prescriptions.filter(p => p.visit_id === v.id)
        .reduce((s, p) => s + p.quantity * medById[p.medicine_id].price_per_unit, 0);
      const disc = discounts[v.id] || 0;
      const t = v.visit_date;
      const hh = +t.slice(11, 13), mm = Math.min(+t.slice(14, 16) + 25, 59);
      const daysAgo = Math.round((new Date(todayStr()) - new Date(t.slice(0, 10))) / 86400000);
      return {
        id: i + 1, visit_id: v.id, receipt_no: rc(daysAgo, hh, mm, 10 + i),
        medicine_total: +med.toFixed(2), service_total: v.service_fee, discount: disc,
        grand_total: +(med + v.service_fee - disc).toFixed(2), method: methods[i % 3],
        paid_at: `${t.slice(0, 11)}${pad(hh)}:${pad(mm)}:00`
      };
    });

    return { patients, medicines, visits, prescriptions, payments };
  }
  function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

  let db;
  function load() {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { db = null; }
    if (!db || !db.patients) { db = seed(); save(); }
    return db;
  }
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
    const [table, rawId] = path.split('/');
    const rows = data[table];
    if (!rows) return json(404, { error: `ไม่พบตาราง ${table}` });
    const id = rawId != null && rawId !== '' ? Number(decodeURIComponent(rawId)) : null;

    if (method === 'GET' && id == null) {
      let list = rows.slice();
      for (const [k, v] of params) {
        if (CONTROL.has(k) || v === '') continue;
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

    if (method === 'POST') {
      const row = Object.assign({}, body || {}, { id: rows.reduce((m, r) => Math.max(m, r.id), 0) + 1 });
      rows.push(row); save();
      return json(201, row);
    }
    if (method === 'PUT' || method === 'PATCH') {
      if (idx < 0) return json(404, { error: 'ไม่พบข้อมูล' });
      rows[idx] = Object.assign({}, rows[idx], body || {}, { id });
      save();
      return json(200, rows[idx]);
    }
    if (method === 'DELETE') {
      if (idx < 0) return json(404, { error: 'ไม่พบข้อมูล' });
      rows.splice(idx, 1); save();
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
      btn.onclick = () => {
        if (!confirm('ล้างข้อมูลที่แก้ไขในเบราว์เซอร์นี้ แล้วกลับไปใช้ข้อมูลตัวอย่างใช่ไหม?')) return;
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
