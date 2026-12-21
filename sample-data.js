/*
 * Sample clinic data, shared by the browser demo (mock-api.js) and the
 * server's first-run seed (server/repo.js). Dates are relative to `now`
 * so there are always patients waiting "today".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClinicSampleData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const pad = n => String(n).padStart(2, '0');

  function buildSampleData(now) {
    const base = now ? new Date(now) : new Date();
    const day = daysAgo => { const d = new Date(base); d.setDate(d.getDate() - daysAgo); return d; };
    const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const dt = (daysAgo, hh, mm) => `${ymd(day(daysAgo))} ${pad(hh)}:${pad(mm)}:00`;

    const HN = n => String((base.getFullYear() + 543) % 100).padStart(2, '0') + '-' + String(n).padStart(5, '0'); // 69-00001
    const patients = [
      [HN(1), 'สมชาย ใจดี', 'ชาย', '1968-03-12', '081-234-5678', 'เพนิซิลลิน', 'ความดันโลหิตสูง', '12/3 ถ.สุขุมวิท ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      [HN(2), 'สมหญิง รักสุข', 'หญิง', '1975-07-21', '089-876-5432', '', 'เบาหวานชนิดที่ 2', '45 หมู่ 2 ต.บ้านเป็ด อ.เมือง จ.ขอนแก่น'],
      [HN(3), 'วิชัย ทองดี', 'ชาย', '1990-11-02', '086-111-2233', 'แอสไพริน', '', '88/9 ถ.มิตรภาพ ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      [HN(4), 'มาลี แสงจันทร์', 'หญิง', '1958-01-30', '092-345-6789', '', 'ไขมันในเลือดสูง, ความดันโลหิตสูง', '7 ซ.ศรีจันทร์ 3 ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      [HN(5), 'ด.ช.ภูมิ รักเรียน', 'ชาย', '2016-05-14', '083-555-0101', 'ซัลฟา', 'หอบหืด', '102 หมู่ 5 ต.ศิลา อ.เมือง จ.ขอนแก่น'],
      [HN(6), 'ประเสริฐ บุญมา', 'ชาย', '1982-09-08', '087-222-4455', '', '', '9/1 ถ.กลางเมือง ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      [HN(7), 'นภา ศรีสุข', 'หญิง', '1995-12-25', '095-678-1234', '', 'ภูมิแพ้อากาศ', '33 หมู่ 8 ต.พระลับ อ.เมือง จ.ขอนแก่น'],
      [HN(8), 'บุญเรือน คำมี', 'หญิง', '1949-04-17', '080-999-8877', 'ไอบูโพรเฟน', 'โรคไตเรื้อรัง', '15 หมู่ 1 ต.บ้านค้อ อ.เมือง จ.ขอนแก่น'],
      [HN(9), 'ธนพล วงศ์ใหญ่', 'ชาย', '2001-02-03', '061-444-7788', '', '', '220 ถ.ประชาสโมสร ต.ในเมือง อ.เมือง จ.ขอนแก่น'],
      [HN(10), 'กาญจนา พรหมมา', 'หญิง', '1987-06-09', '063-321-6547', '', 'ไมเกรน', '5/7 ซ.หน้าเมือง 12 ต.ในเมือง อ.เมือง จ.ขอนแก่น']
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
    ].map((r, i) => ({ id: i + 1, drug_name: r[0], strength: r[1], unit: r[2], price_per_unit: r[3], default_usage: r[4], warning: r[5], stock_qty: r[6], min_stock: ({ 'เม็ด': 100, 'แคปซูล': 50, 'ซอง': 30 })[r[2]] || 10 }));

    const W = 'รอตรวจ', R = 'ตรวจแล้ว รอจ่ายยา', P = 'ชำระเงินแล้ว';
    // Vital signs written as "BP 120/78, T 38.1, P 92, RR 26" become separate fields.
    const vitals = text => {
      const m = re => { const x = text.match(re); return x ? x[1] : null; };
      const n = v => v === null ? null : Number(v);
      return { bp: m(/BP (\d+\/\d+)/), temperature: n(m(/\bT ([\d.]+)/)), pulse: n(m(/\bP (\d+)/)), resp_rate: n(m(/RR (\d+)/)) };
    };
    // [weight kg, height cm] by patient id
    const body = { 1: [72, 168], 2: [66, 156], 3: [70, 174], 4: [61, 152], 5: [28, 128], 6: [80, 176], 7: [52, 160], 8: [48, 150], 9: [64, 172], 10: [55, 158] };
    // [HPI, PE, nursing note] by visit order; waiting patients have no PE yet.
    const notes = [
      ['ปวดศีรษะบริเวณท้ายทอย เวียนศีรษะ 2 วัน ขาดยาความดัน 1 สัปดาห์', '', 'วัดความดันซ้ำหลังนั่งพัก 10 นาที 156/94'],
      ['คัดจมูก น้ำมูกใส จามมากตอนเช้า 3 วัน ไม่มีไข้', '', ''],
      ['เจ็บคอมาก กลืนลำบาก มีไข้ 1 วัน', '', 'ให้ยาลดไข้และเช็ดตัวก่อนพบแพทย์'],
      ['ไข้ ไอมีเสมหะสีเหลือง 4 วัน ไม่เหนื่อย', 'ฟังปอดมี rhonchi ทั้งสองข้าง ไม่มี wheezing', ''],
      ['ไอ หอบเหนื่อยตอนกลางคืน 2 คืน ยาพ่นหมด', 'หายใจเร็ว มี wheezing ทั้งสองข้าง', 'พ่นยาตามแผนการรักษา 1 ครั้ง อาการดีขึ้น'],
      ['ปวดศีรษะข้างขวาแบบตุบๆ คลื่นไส้ ไม่อาเจียน', 'ตรวจระบบประสาทปกติ', ''],
      ['มาตรวจติดตามตามนัด ทานยาสม่ำเสมอ', 'ไม่มีแผลที่เท้า ชีพจรเท้าปกติ', 'เจาะน้ำตาลปลายนิ้ว 142 มก./ดล.'],
      ['ถ่ายเหลว 5 ครั้ง ปวดท้องบิด หลังทานอาหารนอกบ้าน', 'ท้องนุ่ม กดเจ็บเล็กน้อยรอบสะดือ เสียงลำไส้เพิ่มขึ้น', 'ให้ดื่มเกลือแร่ระหว่างรอ'],
      ['มาตรวจติดตามตามนัด ไม่มีอาการผิดปกติ', 'ไม่มีขาบวม', ''],
      ['ผื่นคันที่แขนทั้งสองข้าง 1 สัปดาห์', 'ผื่นแดงนูน ขอบเขตชัด ที่แขนทั้งสองข้าง', ''],
      ['มาตรวจติดตามตามนัด', 'ตรวจร่างกายทั่วไปปกติ', ''],
      ['ผื่นนูนคันทั่วตัว หลังทานอาหารทะเล 2 ชั่วโมง ไม่หอบ', 'ผื่นลมพิษทั่วตัว ไม่มีปากบวม', ''],
      ['แสบร้อนกลางอก จุกเสียดหลังอาหาร 2 สัปดาห์', 'กดเจ็บเล็กน้อยใต้ลิ้นปี่', '']
    ];
    // the follow-up date the note names ("นัด 1 เดือน", "1 สัปดาห์"), counted from the visit day
    const apptOf = (daysAgo, note) => {
      const m = /(\d+)\s*(สัปดาห์|เดือน)/.exec(note || ''); if (!m) return null;
      const d = day(daysAgo); if (m[2] === 'สัปดาห์') d.setDate(d.getDate() + 7 * m[1]); else d.setMonth(d.getMonth() + Number(m[1]));
      return ymd(d);
    };
    const chronic = id => patients.find(p => p.id === id).chronic_disease || 'ปฏิเสธโรคประจำตัว';
    const screening = (i, pid) => ({ weight: body[pid][0], height: body[pid][1], hpi: notes[i][0], physical_exam: notes[i][1], nursing_note: notes[i][2], pmh: chronic(pid) });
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
    ].map((r, i) => ({ id: i + 1, patient_id: r[0], visit_date: dt(r[1], r[2], r[3]), symptoms: r[4], diagnosis: r[8] === W ? null : r[6], service_fee: r[7], status: r[8], note: r[9], _daysAgo: r[1], ...vitals(r[5]), ...screening(i, r[0]) }));

    const AF = 'หลังอาหาร', BF = 'ก่อนอาหาร', PRN = 'เมื่อมีอาการ', EXT = 'ใช้ภายนอก';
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
    const discounts = { 9: 50 };
    const payments = visits.filter(v => v.status === P).map((v, i) => {
      const med = prescriptions.filter(p => p.visit_id === v.id)
        .reduce((s, p) => s + p.quantity * medById[p.medicine_id].price_per_unit, 0);
      const disc = discounts[v.id] || 0;
      const hh = +v.visit_date.slice(11, 13), mm = Math.min(+v.visit_date.slice(14, 16) + 25, 59);
      const d = day(v._daysAgo);
      return {
        id: i + 1, visit_id: v.id,
        receipt_no: `RC${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(hh)}${pad(mm)}${pad(10 + i)}`,
        medicine_total: +med.toFixed(2), service_total: v.service_fee, discount: disc,
        grand_total: +(med + v.service_fee - disc).toFixed(2), method: methods[i % 3],
        paid_at: `${v.visit_date.slice(0, 11)}${pad(hh)}:${pad(mm)}:00`
      };
    });
    visits.forEach(v => { delete v._daysAgo; });
    // queue number: arrival order within the day
    const perDay = {};
    [...visits].sort((a, b) => String(a.visit_date).localeCompare(String(b.visit_date)) || a.id - b.id)
      .forEach(v => { const d = v.visit_date.slice(0, 10); v.queue_no = perDay[d] = (perDay[d] || 0) + 1; });

    const charge_items = [
      ['ค่าทำแผล', 100, 'ครั้ง'],
      ['ค่าฉีดยา', 50, 'ครั้ง'],
      ['ค่าพ่นยา', 150, 'ครั้ง'],
      ['ค่าเจาะน้ำตาลปลายนิ้ว', 60, 'ครั้ง'],
      ['ค่าใบรับรองแพทย์', 100, 'ฉบับ']
    ].map((r, i) => ({ id: i + 1, item_name: r[0], price: r[1], unit: r[2], active: true, auto_all: false,
      // words in the visit's notes that add the charge by itself (charge-rules.js)
      auto_words: ({ 'ค่าทำแผล': 'ทำแผล, ล้างแผล', 'ค่าฉีดยา': 'ฉีดยา', 'ค่าพ่นยา': 'พ่นยา, nebulizer', 'ค่าเจาะน้ำตาลปลายนิ้ว': 'เจาะน้ำตาล, dtx' })[r[0]] || '' }));
    // Visit 5 (asthma, not yet paid) had a nebuliser treatment.
    const visit_charges = [{ id: 1, visit_id: 5, charge_item_id: 3, quantity: 1, unit_price: 150 }];

    // the follow-ups those visits asked for, and one booked for today
    const today = ymd(base);
    const appointments = visits.map(v => ({ v, d: apptOf(Math.round((new Date(today + 'T00:00') - new Date(v.visit_date.slice(0, 10) + 'T00:00')) / 864e5), v.note) })).filter(x => x.d)
      .map((x, i) => ({ id: i + 1, patient_id: x.v.patient_id, visit_id: x.v.id, appt_date: x.d, appt_time: null, reason: x.v.note, status: x.d <= today ? 'มาตามนัด' : 'นัดไว้' }));
    appointments.push({ id: appointments.length + 1, patient_id: 6, visit_id: 8, appt_date: today, appt_time: '10:30', reason: 'ติดตามอาการถ่ายเหลว ถ้ายังถ่ายบ่อยให้มาก่อนนัด', status: 'นัดไว้' });
    payments.forEach(p => { p.other_total = 0; });

    // barcodes on the boxes / bags, as scanned at the label page (paracetamol comes in clinic bags of 10)
    const medicine_barcodes = [
      [1, '8850000000011', 10, 'ถุงแบ่ง 10 เม็ด'], [2, '8850000000028', 1, 'แผง'], [4, '8850000000042', 1, 'ขวด'], [7, '8850000000073', 1, 'ซอง']
    ].map((r, i) => ({ id: i + 1, medicine_id: r[0], barcode: r[1], qty_per_scan: r[2], note: r[3] }));
    // drug sets per diagnosis (ชุดยาตามโรค); the visit form offers the set whose words appear in the diagnosis
    const usage = id => medicines[id - 1].default_usage;
    const set = (id, set_name, diagnosis, days, items) => ({ id, set_name, diagnosis, days,
      items: JSON.stringify(items.map(([medicine_id, quantity, meal_timing]) => ({ medicine_id, quantity, usage_instruction: usage(medicine_id), meal_timing }))) });
    const drug_sets = [
      set(1, 'ไข้หวัด', 'ไข้หวัด, หวัด, common cold', 3, [[1, 10, 'หลังอาหาร'], [3, 9, 'หลังอาหาร']]),
      set(2, 'คออักเสบ', 'คออักเสบ, ทอนซิล, pharyngitis', 5, [[2, 15, 'หลังอาหาร'], [1, 10, 'หลังอาหาร']]),
      set(3, 'ท้องเสีย', 'ท้องเสีย, อุจจาระร่วง, diarrhea', 3, [[7, 5, null]]),
      set(4, 'กระเพาะอาหารอักเสบ', 'กระเพาะ, gastritis', 14, [[5, 14, 'ก่อนอาหาร']]),
      set(5, 'มีไข้ ปวดเมื่อยตัว', 'มีไข้, ไข้ไม่ทราบสาเหตุ, fever', 3, [[1, 10, 'หลังอาหาร']]),
      set(6, 'ปวดศีรษะ', 'ปวดศีรษะ, ปวดหัว, headache, ไมเกรน, migraine', 3, [[1, 10, 'หลังอาหาร']]),
      set(7, 'หลอดลมอักเสบ ไอ', 'หลอดลมอักเสบ, ไอมีเสมหะ, bronchitis, cough', 5, [[4, 1, 'หลังอาหาร'], [1, 10, 'หลังอาหาร']]),
      set(8, 'ภูมิแพ้อากาศ', 'ภูมิแพ้, แพ้อากาศ, น้ำมูกไหล, allergic rhinitis, rhinitis', 7, [[11, 7, 'หลังอาหาร']]),
      set(9, 'ลมพิษ', 'ลมพิษ, urticaria', 7, [[11, 7, 'หลังอาหาร']]),
      set(10, 'ผิวหนังอักเสบ ผื่นคัน', 'ผิวหนังอักเสบ, ผื่นคัน, ผื่นแพ้, dermatitis, eczema', 7, [[8, 1, 'ใช้ภายนอก'], [11, 7, 'หลังอาหาร']]),
      set(11, 'ปวดกล้ามเนื้อ', 'ปวดกล้ามเนื้อ, กล้ามเนื้ออักเสบ, ปวดหลัง, ปวดคอ, myalgia', 5, [[6, 15, 'หลังอาหาร']]),
      set(12, 'ปวดประจำเดือน', 'ปวดประจำเดือน, dysmenorrhea', 3, [[6, 9, 'หลังอาหาร']]),
      set(13, 'หอบหืด', 'หอบหืด, asthma', 30, [[12, 1, 'เมื่อมีอาการ']]),
      set(14, 'กรดไหลย้อน', 'กรดไหลย้อน, gerd, reflux', 30, [[5, 30, 'ก่อนอาหาร']]),
      set(15, 'เบาหวาน (ยาต่อเนื่อง)', 'เบาหวาน, diabetes, t2dm', 30, [[9, 60, 'หลังอาหาร']]),
      set(16, 'ความดันโลหิตสูง (ยาต่อเนื่อง)', 'ความดันโลหิตสูง, ความดันสูง, hypertension', 30, [[10, 30, 'หลังอาหาร']])
    ];

    return { patients, medicines, medicine_barcodes, visits, prescriptions, payments, charge_items, visit_charges, appointments, drug_sets };
  }

  // Clinic settings shown before anything is saved in the settings menu.
  const SETTINGS_DEFAULTS = {
    clinic_name: 'คลินิกง่าย',
    clinic_address: '',
    clinic_phone: '',
    clinic_tax_id: '',
    doctor_name: '',
    doctor_license: '',
    default_service_fee: null,
    receipt_footer: 'ขอบคุณที่ใช้บริการ ขอให้หายป่วยไว ๆ',
    // Ready-made phrases offered in the visit form, by field.
    quick_phrases: JSON.stringify({
      symptoms: ['ไข้', 'ไอ', 'เจ็บคอ', 'น้ำมูกไหล', 'ปวดศีรษะ', 'ปวดท้อง', 'ถ่ายเหลว', 'ผื่นคัน', 'มาตรวจตามนัด'],
      hpi: ['เป็นมา 1 วัน', 'เป็นมา 2-3 วัน', 'เป็นมา 1 สัปดาห์', 'ไม่มีไข้', 'ทานยาเองแล้วไม่ดีขึ้น', 'ทานยาสม่ำเสมอ'],
      pmh: ['ปฏิเสธโรคประจำตัว', 'ความดันโลหิตสูง', 'เบาหวาน', 'ไขมันในเลือดสูง', 'หอบหืด', 'ภูมิแพ้'],
      nursing_note: ['วัดสัญญาณชีพแล้ว', 'เช็ดตัวลดไข้', 'ให้ยาลดไข้ก่อนพบแพทย์', 'ให้ดื่มน้ำเกลือแร่', 'ทำแผลแล้ว', 'พ่นยาตามแผนการรักษา', 'แนะนำการปฏิบัติตัว'],
      physical_exam: ['ตรวจร่างกายทั่วไปปกติ', 'คอแดง', 'ทอนซิลโต', 'ฟังปอดปกติ', 'มี wheezing', 'ท้องนุ่ม ไม่กดเจ็บ', 'ผื่นแดงนูน'],
      diagnosis: ['ไข้หวัด', 'คออักเสบ', 'ต่อมทอนซิลอักเสบ', 'หลอดลมอักเสบเฉียบพลัน', 'กระเพาะอาหารอักเสบ', 'ลำไส้อักเสบเฉียบพลัน', 'ความดันโลหิตสูง', 'เบาหวานชนิดที่ 2'],
      note: ['นัดติดตามอาการ 1 สัปดาห์', 'นัด 1 เดือน', 'ถ้าอาการไม่ดีขึ้นให้กลับมาพบแพทย์', 'ดื่มน้ำมากๆ พักผ่อนให้เพียงพอ']
    })
  };

  return { buildSampleData, SETTINGS_DEFAULTS, TABLE_ORDER: ['patients', 'medicines', 'medicine_barcodes', 'visits', 'prescriptions', 'payments', 'charge_items', 'visit_charges', 'appointments', 'drug_sets'] };
});
