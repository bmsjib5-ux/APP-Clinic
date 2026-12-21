# Drug barcodes, attached files, results to patients: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the clinic scan drug barcodes so a scan adds the drug, bills it and prints its label. Attach scanned doctor's sheets to visits. Send a patient a private link to their result.

**Architecture:** The clinic app stays one Express server (`server.js` plus `server/*`) serving the single page `index.html`. New behaviour that needs atomicity or must hide data gets dedicated routes in front of the generic `api/:table` routes. Barcodes and files live in the clinic database. Results go to a separate small Express app in `results/`, deployed on Render, which holds only the snapshots the clinic sends.

**Tech Stack:** Node 24, Express 5, pg / mysql2 through `server/db.js`, node:test. Vanilla JS in `index.html`. Vendored `assets/qrcode.js` (qrcode-generator, MIT).

**Spec:** `docs/superpowers/specs/2026-12-21-barcode-files-results-design.md`

## Global Constraints

- **Databases.** Everything must work on PostgreSQL and MySQL. SQL goes through `db.query` with `?` placeholders and `db.quote` identifiers. Transactions use `db.transaction(fn)`.
- **Schema changes.** New tables and columns go in `db-schema.json`. `repo.ensureTables` creates them on existing databases.
- **Paid lock.** A paid visit's charges never change: use `checkPaidLock`, which returns 409 `PAID`.
- **Copy.** All user-facing text is Thai, in the existing tone. Error bodies are `{error, code}`.
- **Demo mode.** Every new `api/...` route has a `mock-api.js` answer, or returns the message "ไม่มีในโหมดตัวอย่าง".
- **No new runtime dependencies** in the clinic app, apart from the vendored `assets/qrcode.js`. `results/package.json` depends only on express and pg.
- **Test rows.** Tests delete every row they create. They never pay or call a queue on real data except rows they made.
- **Committing.** Commit with `git commit -- <paths>` and the message trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Every edit to `index.html`:**
  - It must pass the parse check: `node -e "const s=require('fs').readFileSync('index.html','utf8');new Function(s.split('<script>').pop().split('</script>')[0]);console.log('parses')"`.
  - It must pass `npm test`.

## Review Focus

These are the cases most likely to hurt a real user that no task's tests would otherwise cover. Each has a test added to the task that owns it.

1. **A scanner sends a trailing CR/LF or spaces**, or the same box is scanned twice within 100 ms. Expected: it is trimmed, and both scans count once each into one row. (Task 1)
2. **A barcode is scanned on a visit paid moments ago in another tab.** Expected: 409 and no row change. The input shows the paid message. (Task 1)
3. **A phone photo of 12 MP (about 6 MB) is attached.** Expected: it is resized in the browser to 1600 px and stored, never rejected for size. A 6 MB PDF is rejected with a clear 413 message. (Tasks 6 and 7)
4. **The patient enters their birth date in the Buddhist year (2530) or the Christian year (1987).** Expected: both match the stored date. (Task 8)
5. **"ส่งผล" is pressed while the clinic has no internet.** Expected: 502 with the Thai message, and no `result_shares` row is left behind. (Task 9)

---

## Phase 1: Drug barcodes

### Task 1: Barcode table and scan endpoint

**Files:**
- Modify: `db-schema.json` (new table `medicine_barcodes`)
- Modify: `server/repo.js`: `UNIQUE`, barcode trimming in `create` and `update`, and a new `scanBarcode`
- Modify: `server.js` (route)
- Test: `test/api.test.js`

**Interfaces:**
- Produces:
  - **Table** `medicine_barcodes(medicine_id integer required ref medicines, barcode text required, qty_per_scan integer required, note text)`, with label "บาร์โค้ดยา".
  - **`repo.scanBarcode(db, schema, visitId, barcode) -> {prescription, medicine, created: boolean, added: number}`**
    - Throws `ApiError(404,'NO_BARCODE')`, `ApiError(409,'PAID')` and `ApiError(422,'NO_USAGE')`.
    - The `NO_USAGE` error has the property `medicine_id`, and the route returns it in the body.
  - **Route** `POST /api/visits/:id/scan`, body `{barcode}`. It returns 200 with the object above.

- [ ] **Step 1: Write the failing tests** in `test/api.test.js`. Use the fixture's visit and medicine, and give the medicine `default_usage: 'ครั้งละ 1 เม็ด'`.

```js
test('scan adds a drug by barcode, then adds qty_per_scan again to the same row', async () => {
  const code = 'TEST-BC-' + Date.now();
  const bc = await call('POST', 'api/medicine_barcodes', { medicine_id: M, barcode: ' ' + code + '\r\n', qty_per_scan: 10 });
  created.push(['medicine_barcodes', bc.data.id]);
  assert.equal(bc.data.barcode, code);                       // trimmed on save
  const a = await call('POST', `api/visits/${V}/scan`, { barcode: code + '\n' });
  assert.equal(a.status, 200); assert.equal(a.data.created, true); assert.equal(a.data.prescription.quantity, 10);
  created.push(['prescriptions', a.data.prescription.id]);
  const b = await call('POST', `api/visits/${V}/scan`, { barcode: code });
  assert.equal(b.data.created, false); assert.equal(b.data.prescription.quantity, 20);
  assert.equal(b.data.prescription.sticker_printed, false);
});
test('two barcodes of one drug and parallel scans land in one row', /* 2 rows for M, Promise.all of 3 scans -> one prescription row, quantity = sum */);
test('scan errors: unknown 404 NO_BARCODE, no default usage 422 NO_USAGE with medicine_id, paid visit 409 PAID and unchanged', /* ... */);
test('barcode is unique across drugs: 409 DUPLICATE "บาร์โค้ดนี้ใช้กับยาอื่นแล้ว"', /* ... */);
```

- [ ] **Step 2: Run the tests and check they fail.** Run `npm test`. Expected: FAIL, because the `medicine_barcodes` table does not exist.

- [ ] **Step 3: Implement.**
  - **Schema.** Add the `medicine_barcodes` entry to `db-schema.json`, using the same shape as `visit_charges`.
  - **Unique barcodes.** Add `medicine_barcodes: { cols: ['barcode'], msg: 'บาร์โค้ดนี้ใช้กับยาอื่นแล้ว' }` to `UNIQUE`.
  - **Trimming.** In `create` and `update`, trim `body.barcode`, including CR/LF, when the table is `medicine_barcodes`. `qty_per_scan` below 1 gives 400 "จำนวนต่อการสแกนต้องอย่างน้อย 1".
  - **`scanBarcode`** runs inside `db.transaction(tx => …)`:
    1. Lock the visit row: `SELECT id FROM visits WHERE id=? FOR UPDATE` (both dialects).
    2. Look up the barcode row, then the medicine.
    3. Check `isPaid`.
    4. Find the prescription with that `visit_id` and `medicine_id`.
    5. If it exists, update `quantity += qty`, `sticker_printed=false`. If not, insert, and if `default_usage` is empty throw `NO_USAGE`.
    6. Return the row through `get`.

    Pass `tx` to every query, not `db`.
  - **Route.** Add it to `server.js` *above* `app.post('/api/:table')`.

- [ ] **Step 4: Run `npm test`.** Expected: all pass, 25 plus the new tests.

- [ ] **Step 5: Commit** `db-schema.json server/repo.js server.js test/api.test.js` with the message "Scan a drug barcode into a visit".

### Task 2: Scan input on the label page, label-only print window

**Files:** Modify `index.html`: `renderSticker`, `printHTML`, the receipt print path, and startup.

**Interfaces:**
- Consumes: `POST api/visits/:id/scan` from Task 1.
- Produces:
  - `PRINT_LABEL_ONLY` (boolean, from `sessionStorage['clinic-print']==='label'`, set when the URL has `?print=label`).
  - `printHTML(html, kind)`, where `kind` is `'label'|'receipt'|'other'`. Existing callers pass their kind.

- [ ] **Step 1: Implement the scan input.** At the top of `renderSticker` add an `<input id="scan" inputmode="none" autocomplete="off" placeholder="สแกนบาร์โค้ดยา">`.
  - Focus it on render and after `openForm` closes.
  - On Enter: disable the input, then POST.
  - **When `created`:** call `render()`, then print just that row's sticker with `printHTML(..., 'label')`, then PUT `sticker_printed:true`.
  - **When not `created`:** show the toast "เพิ่ม <ชื่อยา> +<added> เป็น <quantity> — กดพิมพ์ฉลากใหม่" and call `render()`.
  - **404:** toast with the error.
  - **409:** toast with the paid message.
  - **422 `NO_USAGE`:** `openForm('prescriptions', null, {visit_id, medicine_id, quantity: added, …})`.
  - Re-enable the input and clear it afterwards.
  - Hide the input when the visit is paid.
- [ ] **Step 2: Implement the label-only guard.** If `PRINT_LABEL_ONLY` and `kind !== 'label'`, show the toast "หน้าต่างนี้พิมพ์ฉลากยาอย่างเดียว — พิมพ์ใบเสร็จจากหน้าต่างปกติ" and do not call `window.print`.
- [ ] **Step 3: Verify.**
  - Run the parse check and `npm test`.
  - In the browser at `?print=label`, type a barcode and Enter in the demo server ("clinic-static", after Task 4) or against a test visit you created.
  - Expected: the sticker appears and the print dialog is called. Stub `window.print` to count calls.
  - Expected: a second scan raises the quantity and does not print.
  - Expected: the receipt print button on the bill page is refused with the toast.
- [ ] **Step 4: Commit** `index.html` with the message "Label page: scan a barcode to add, bill and print".

### Task 3: Barcodes in the medicine form, clinic barcode labels

**Files:** Modify `index.html` (`openForm` for `medicines`, the medicine list, and a new Code 128 encoder).

**Interfaces:**
- Consumes: `api/medicine_barcodes` (generic CRUD) and `api/medicine_barcodes?medicine_id=…`.
- Produces:
  - `code128B(text) -> string`, an SVG string of the bars plus the human-readable text.
  - `clinicBarcode(medicineId, qty) -> string`, which returns `CL` + the id padded to 6 digits, with `-<qty>` added when `qty > 1`.

- [ ] **Step 1: Write the test** `code128B('CL000012')`. The checksum must be correct: the value is 104 plus the weighted sum, mod 103. Compute it in a node one-liner with the function copied out, then assert the computed checksum symbol and that the bar width total is `11*(n+3)+2` modules.
- [ ] **Step 2: Implement the editing form.** When editing a saved medicine, add a "บาร์โค้ด" section after the fields.
  - **Table:** barcode, units per scan, note, delete. Plus an add row: a barcode input (scanner-friendly, where Enter adds), a units input (default 1) and a note.
  - **For a new medicine:** show the text "บันทึกยาก่อน แล้วจึงเพิ่มบาร์โค้ดได้".
- [ ] **Step 3: Implement the "พิมพ์บาร์โค้ดของคลินิก" button.**
  - Ask for the units per scan, with a prompt dialog in the existing style and default 1.
  - Create the `medicine_barcodes` row with `clinicBarcode`. Reuse it if it exists already.
  - Print `code128B` with `printHTML(..., 'label')`. The label also shows the drug name and "×N".
- [ ] **Step 4: Add a computed "บาร์โค้ด" count column** (`_bc`) on the medicine table. Fill it in `loadTable` the same way as `addVisitTotals`, using `medicine_id_in`.
- [ ] **Step 5: Verify.**
  - Run the parse check and `npm test`.
  - In the browser, add and delete a barcode on a test medicine.
  - Print a clinic barcode with `print` stubbed and check the SVG renders.
- [ ] **Step 6: Commit** `index.html` with the message "Medicine barcodes in settings; print clinic barcodes".

### Task 4: Demo mode for barcodes

**Files:** Modify `mock-api.js` and `sample-data.js`.

- [ ] **Step 1:** `sample-data.js`: add `medicine_barcodes` to `TABLE_ORDER` and give 3 drugs barcodes. One of them has `qty_per_scan: 10`.
- [ ] **Step 2:** `mock-api.js`:
  - Bump `STORE_KEY` to `clinic-demo-v4`.
  - Handle `POST visits/:id/scan` with the same rules: trim, paid lock, increment, and the `NO_USAGE` and `NO_BARCODE` errors.
  - Make the generic handler enforce barcode uniqueness.
- [ ] **Step 3: Verify** with the "clinic-static" preview.
  - Scan a sample barcode on the label page; it adds the drug and bills it.
  - Afterwards, reset `localStorage['clinic-demo-v4']`.
- [ ] **Step 4: Commit** `mock-api.js sample-data.js` with the message "Demo mode: drug barcodes".

### Task 5: Shortcuts for the dispensing computer

**Files:**
- Create: `scripts/kiosk/clinic-labels.cmd`, `scripts/kiosk/clinic.cmd`, `docs/kiosk-setup.md`
- Modify: `server/dbadmin.js` (`status` gains `lan: string[]`) and `index.html` (show it on the database settings page)

**Interfaces:**
- Produces: `GET /api/system/db` → `.lan`, the server's non-internal IPv4 addresses as `http://<ip>:<port>`, taken from `os.networkInterfaces()`.

- [ ] **Step 1: Write the failing test:** `GET api/system/db` returns `lan` as an array of strings starting with `http://`.
- [ ] **Step 2: Implement.**
  - **`clinic-labels.cmd`:**
    - It starts with `set CLINIC_URL=http://192.168.1.10:3000`.
    - It finds `chrome.exe` in `%ProgramFiles%`, `%ProgramFiles(x86)%` or `%LocalAppData%`.
    - It runs `start "" chrome --kiosk-printing --user-data-dir="%LocalAppData%\ClinicLabels" --app=%CLINIC_URL%/?print=label`.
  - **`clinic.cmd`:** the same without `--kiosk-printing`, and with its own `--user-data-dir`.
  - **`docs/kiosk-setup.md`,** in Thai:
    - the steps: find the IP on the settings page, open the firewall port, edit `CLINIC_URL`
    - choose the label printer once in the label window
    - how to test it
  - **The database settings page** shows "ที่อยู่สำหรับเครื่องอื่นในคลินิก: …", with a copy button.
- [ ] **Step 3:** Run `npm test` and the parse check. Run `scripts/kiosk/clinic.cmd` with `CLINIC_URL=http://localhost:3000` and check that it opens the app.
- [ ] **Step 4: Commit** with the message "Shortcuts for the dispensing computer; show the server's LAN address".

## Phase 2: Attached files

### Task 6: File storage and routes

**Files:**
- Modify: `db-schema.json` (new `visit_files` table) and `server.js` (routes, and the generic-route block)
- Create: `server/files.js`
- Test: `test/api.test.js`

**Interfaces:**
- Produces:
  - **Table** `visit_files(visit_id integer required ref visits, file_name text required, mime text required, size integer required, data longtext required, created_at datetime)`.
  - **Functions in `server/files.js`:**
    - `listFiles(db, visitId) -> [{id, visit_id, file_name, mime, size, created_at}]`
    - `addFile(db, visitId, {file_name, mime, data}) -> meta`
    - `getFile(db, id) -> {mime, file_name, buffer}`
    - `removeFile(db, id)`
    - `countFiles(db, visitIds) -> {[visitId]: n}`
  - **Routes:**
    - `GET /api/visits/:id/files`
    - `POST /api/visits/:id/files` with `express.json({limit:'8mb'})` on this route only
    - `GET /api/files/:id` for the raw file, with `Content-Disposition: inline; filename*=UTF-8''…`
    - `DELETE /api/files/:id`
    - `GET /api/visit_files/counts?visit_id_in=1,2`
    - Any other `/api/visit_files…` request gets 404 "ไม่พบ API นี้".

- [ ] **Step 1: Write the failing tests.**
  - Upload a 1×1 PNG as base64 and check the response.
  - Check the list has no `data` key.
  - Check the raw GET returns identical bytes and the `Content-Type`.
  - Counts return `{[V]:1}`.
  - A `text/plain` upload gets 415.
  - A 5 MB + 1 byte upload gets 413 "ไฟล์ใหญ่เกิน 5 MB".
  - `GET api/visit_files` gets 404.
  - Delete, then the list is empty.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Allowed mime types: `image/jpeg`, `image/png`, `application/pdf`.
  - The size is the decoded byte length.
  - `created_at` uses the server's local time in the same format as `nowSQL`.
  - Register the routes before the generic ones. The global `express.json({limit:'1mb'})` must not run first on the upload route: register the upload route before `app.use(express.json(...))`, or skip that path in the global parser.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** with the message "Store files attached to a visit".

### Task 7: Attachments in the visit form; files column

**Files:** Modify `index.html` (visit `openForm`, `addVisitTotals` and `META.visits`) and `mock-api.js`.

**Interfaces:**
- Consumes: the Task 6 routes.
- Produces:
  - `resizeImage(file, maxSide=1600, quality=0.85) -> Promise<{data: base64, mime:'image/jpeg'}>`
  - The visits column `{k:'_files', l:'ไฟล์แนบ', tl:'ไฟล์', t:'count', calc:1}`

- [ ] **Step 1: Implement the form section.** In the visit edit form (saved visits only), add a "ไฟล์แนบ" section:
  - thumbnails: `<img src="api/files/:id">` for images, and a PDF icon that opens in a new tab
  - an "แนบไฟล์" button with `<input type=file accept="image/*,application/pdf" multiple>`
  - a full-screen viewer, and delete with a confirm step
  - For a new visit, show the text "บันทึกการตรวจก่อน แล้วจึงแนบไฟล์ได้".

  Images go through `resizeImage`; PDFs are sent as they are.
- [ ] **Step 2: Implement the column.** `addVisitTotals` also fetches `api/visit_files/counts` and sets `r._files`. Add `_files` to `META.visits.list` before `status`.
- [ ] **Step 3: Implement demo mode.** `mock-api.js` stores the files in the demo store under `visit_files`, with a 1 MB limit per file. It returns 413 "โหมดตัวอย่างรับไฟล์ไม่เกิน 1 MB".
- [ ] **Step 4: Verify.**
  - In the browser, on a visit you create, attach a generated 4000×3000 canvas JPEG. Check it was stored at ≤1600 px, using the raw GET and `naturalWidth`.
  - Check the column shows 1.
  - Delete the file, then delete the visit.
- [ ] **Step 5: Commit** `index.html mock-api.js` with the message "Attach files to a visit".

## Phase 3: Results sent to patients

### Task 8: Results service

**Files:**
- Create: `results/package.json` (express, pg; start `node server.js`), `results/app.js`, `results/server.js`, `results/page.html`
- Test: `test/results.test.js`

**Interfaces:**
- Produces:
  - **`createResultsApp(db, {key, publicUrl, now = () => new Date()}) -> express app`.** `db` is a `server/db.js` connection, so the tests reuse the local PG.
  - **Table** `rs_shares(token text primary key, payload text, birth_hash text, expires_at varchar(19), revoked boolean, fails integer, created_at varchar(19))`. It is created by `ensureResultsTable(db)`.
  - **`normBirth(input) -> 'YYYY-MM-DD'|null`.** It accepts `YYYY-MM-DD` and `DD/MM/YYYY`; a year above 2400 is treated as Buddhist and has 543 taken off.
  - **Routes** (all exactly as in the spec):
    - `POST /v1/shares` and `DELETE /v1/shares/:token`, both with the bearer key
    - `GET /r/:token`, which serves `page.html`, or a Thai message for expired, revoked or locked links
    - `POST /r/:token/open`

- [ ] **Step 1: Write the failing tests.**
  - Create a share, then open it with the right date. Check both forms, `1987-05-20` and `20/05/2530`, return the payload.
  - Wrong date ×5 gives 401 "วันเกิดไม่ถูกต้อง" four times, then 423 "ลิงก์ถูกล็อก…".
  - A share past its expiry (inject `now`) gets 410 on both GET and POST.
  - A revoked share gets 410.
  - Missing or bad bearer gets 401.
  - An unknown token: `GET` returns 200 with the form, and `POST` returns 401 "วันเกิดไม่ถูกต้อง".
  - Clean up `rs_shares` rows.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Token: `crypto.randomBytes(16).toString('base64url')`.
  - `birth_hash`: `crypto.scryptSync(normBirth(b), token, 32).toString('hex')`.
  - Compare with `crypto.timingSafeEqual`.
  - Purge expired rows (older than expiry + 30 days) on startup and every 6 h.
  - **`page.html`:** a self-contained Thai page that is mobile-first.
    - It has the birth date input (day, month, Buddhist year).
    - It renders the payload: clinic header, visit date, diagnosis, the drug list with usage, a receipt block or "ยังไม่ได้ชำระเงิน", the next appointment.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `results/ test/results.test.js` with the message "Results service for patient links".

### Task 9: Sending a result from the clinic server

**Files:**
- Modify: `db-schema.json` (new `result_shares` table) and `server.js` (routes)
- Create: `server/share.js`
- Test: `test/api.test.js`

**Interfaces:**
- Consumes: the Task 8 API at `process.env.RESULTS_URL` with `RESULTS_KEY`.
- Produces:
  - **Table** `result_shares(visit_id integer required ref visits, token text required, url text required, expires_at datetime, sent_at datetime, revoked boolean)`.
  - **`buildPayload(db, visitId) -> object`,** with exactly these keys:
    - `clinic{name,address,phone}`
    - `patient{full_name,hn}`
    - `visit_date`, `diagnosis`
    - `drugs[{name,strength,quantity,unit,usage,meal_timing,warning}]`
    - `receipt{lines[{name,qty,unit,sub}],service_total,other_total,discount,grand_total,receipt_no,paid_at}|null`
    - `next_appt{date,time,reason}|null`
  - **`shareVisit(db, visitId, {url, key, fetch}) -> {url, expires_at, sent_at}`**
  - **`revokeShare(db, visitId, …)`**
  - **Routes:**
    - `POST /api/visits/:id/share`
    - `DELETE /api/visits/:id/share`
    - `GET /api/visits/:id/share` → the live share or `null`

- [ ] **Step 1: Write the failing tests.** Use a stub results app (`createResultsApp` on port 0, with the env set in the test). Check:
  - The payload has no `nursing_note`, `physical_exam`, `hpi`, `pmh`, `vital_signs` or file data.
  - A visit with no diagnosis gets 422.
  - A patient with no birth date gets 422 "กรุณากรอกวันเกิดผู้ป่วยก่อนส่งผล".
  - Sending twice revokes the first token, so the first link gives 410.
  - With `RESULTS_URL` pointing at a closed port: 502 and no new row.
  - With `RESULTS_URL` unset: 503 `NO_RESULTS_CONFIG`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The `fetch` timeout is 10 s.
  - Insert the `result_shares` row only after the service returns 201.
  - Revoking marks the row and calls `DELETE` on the service. A failure there is logged, not thrown, and the local row is still marked.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** with the message "Send a visit's result to the results service".

### Task 10: The "ส่งผล" button

**Files:**
- Create: `assets/qrcode.js`, vendored from qrcode-generator 1.4.4 with its MIT header kept. Read the whole file before committing.
- Modify: `index.html` (bill page, patient page visit row, `mock-api.js` message)

**Interfaces:**
- Consumes: the Task 9 routes.
- Produces: `openShareDialog(visitId)`.

- [ ] **Step 1: Implement the button.**
  - **Placement:** on the bill page and on each visit row of the patient page.
  - **Label:** "ส่งผล", or "ส่งผลใหม่ (ข้อมูลเปลี่ยนหลังส่ง)" when the visit, its prescriptions, payment or next appointment have a newer row or change than `sent_at`. Use the latest of those rows' `id` and timestamps that the page has loaded. When unsure, show "ส่งใหม่".
  - **Dialog:**
    - a preview of what will be sent
    - a required checkbox "ผู้ป่วยยินยอมให้ส่งผลทางออนไลน์"
    - "ส่ง"
  - **Result:** the link with "คัดลอก", a QR code (`assets/qrcode.js`), the expiry date, and "ยกเลิกลิงก์".
  - **Errors:**
    - 503 explains the `.env` setup.
    - 502 shows "ส่งผลไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต".
    - In demo mode it shows "ไม่มีในโหมดตัวอย่าง".
- [ ] **Step 2: Verify.**
  - Run the results service locally:

    ```powershell
    node results/server.js
    ```

    with `RESULTS_DATABASE_URL` = the local PG and port 3100.
  - Set `RESULTS_URL=http://localhost:3100` and `RESULTS_KEY` in `.env` and restart the clinic server.
  - On a test visit you create, send, open the link in a mobile viewport, enter the birth date, and see the result.
  - Revoke it and check the link shows that it was revoked.
  - Clean up the rows.
- [ ] **Step 3: Commit** with the message "Send results to patients: link and QR code".

### Task 11: Deploy the results service (needs the user's OK)

- [ ] **Step 1:** Ask the user before creating paid Render resources. Name each one and its monthly cost: a web service from this repo with root `results/`, and Postgres basic.
- [ ] **Step 2:** After the user says yes:
  - create the resources and set `RESULTS_DATABASE_URL`, `RESULTS_KEY` (random, 32 bytes) and `PUBLIC_URL`
  - put `RESULTS_URL` and `RESULTS_KEY` in the clinic `.env`, which is never committed, and mask them in any output
- [ ] **Step 3:** Send one test result end to end from a test visit, open it on the public URL, then revoke it and delete the test rows.
