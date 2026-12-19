# Visit form layout and auto fill — short design

**Intent:** Writing a visit should be quick. The nurse's and the doctor's
free-text notes get large boxes, and the text boxes can be filled without
retyping. The user asked for all three ways of filling text.

**Layout (from the user's mock-up):**
- Left column: "บันทึกการพยาบาล" (nursing note) and "บันทึกแพทย์" (PE).
  Each is a large box with phrase buttons under it.
- Right column:
  - "1. ซักประวัติ": patient, date, vitals, BMI, CC, HPI, PMH.
  - "2. การวินิจฉัยของแพทย์": diagnosis, fee, status, note.
- The form fits the screen with no scrolling at 1910×946 and 1366×768.
  Phones get one column.

**Auto fill:**
1. *Suggestions from past entries.* These text boxes get a suggestion list
   as you type: CC, HPI, PMH, nursing note, PE, diagnosis, note.
   - The list matches the part after the last comma or line break.
   - Picking an item replaces that part.
   - Source: up to 500 recent visits, loaded when the form opens.
   - Order: this patient's own entries first (marked "ผู้ป่วยรายนี้"), then
     the most used. Matching ready-made phrases also appear in the list.
   - Keyboard: ↑/↓ to move, Enter to pick, Esc to close. The box is an ARIA
     combobox.
2. *Ready-made phrases.*
   - The new setting `quick_phrases` is a JSON object: field → list of
     phrases. Defaults live in `SETTINGS_DEFAULTS`.
   - A settings card "ข้อความสำเร็จรูป" edits the list for each box, one
     phrase per line.
   - Buttons under the nursing note and PE boxes append a phrase, separated
     by ", ".
3. *Use previous visit.*
   - A button in section 1 fills weight, height and PMH from this patient's
     latest earlier visit.
   - Only empty boxes are filled.
   - The button shows that visit's date, and is hidden when there is no
     earlier visit.

**Approaches:**
- Suggestions: client-side from recent visits (picked: no new endpoint, and
  it works the same in the demo). The alternative was a server
  "distinct values" endpoint for PG, MySQL and the mock. It only pays off
  with far more data.
- Phrases: stored in the existing key/value settings (picked). The
  alternative was a new table, which is more API and UI for a short list.
