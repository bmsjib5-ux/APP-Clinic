# Visit record: nurse screening, then doctor — short design

**Intent:** Each visit is recorded in two parts. The nurse first takes the
history and vital signs. The doctor then adds the physical exam and the
diagnosis on the same visit. (User chose "nurse first, then doctor".)

**Decided (approved in chat):**
- The visit form shows two sections side by side, both fitting on the
  screen with no scrolling:
  1. ซักประวัติ / บันทึกการพยาบาล:
     - น้ำหนัก (kg), ส่วนสูง (cm), BMI (computed and shown, not stored)
     - อุณหภูมิ (°C), BP (text, e.g. 120/80), ชีพจร, หายใจ
     - CC (the existing `symptoms` column), HPI, PMH
     - บันทึกการพยาบาล
  2. ตรวจร่างกายและวินิจฉัย:
     - PE, การวินิจฉัย, ค่าบริการแพทย์, สถานะ, หมายเหตุ / นัด
- New columns on `visits`:
  - `weight`, `height`, `temperature` (number)
  - `bp` (text)
  - `pulse`, `resp_rate` (integer)
  - `hpi`, `pmh`, `nursing_note`, `physical_exam` (longtext)
- Required fields:
  - Always: patient, date and time, CC.
  - The diagnosis is required once the status moves past "รอตรวจ".
  - `visits.diagnosis` is no longer NOT NULL. `ensureTables` now drops NOT
    NULL from any column that the schema no longer marks required, so
    existing PG13/MySQL databases accept a nurse-only save.
- PMH is pre-filled from the patient's "โรคประจำตัว" when it is empty.
- Old visits keep their free-text `vital_signs`. It is shown when the new
  vital fields are empty. The column stays, but it is not in the form.
- The patient record shows each visit's vitals summary (BP, T, P, RR, BW,
  BMI), CC, HPI, PE and the diagnosis.

**Approaches:**
1. One form in two sections, with a conditional diagnosis rule. Picked:
   - Both people open the same visit.
   - No new status or page.
2. Separate "screening" and "doctor" dialogs, each with its own button. This
   means more buttons and two partial forms on one record.
3. A new status "ซักประวัติแล้ว รอพบแพทย์". This changes the home queue, the
   billing filters and the existing data. It was not asked for.
