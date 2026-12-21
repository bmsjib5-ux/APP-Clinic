# Drug barcodes, scanned doctor's notes, results sent to patients: design

Status: approved in chat on 2026-12-21. Build order: 1. barcodes, 2. files,
3. results.

## Intent and why

The clinic wants less paper and less typing.
- **At the dispensing counter:** scanning a drug box should do three jobs in
  one action. It adds the drug to the visit, puts it on the bill, and prints
  its label. Today the drug is picked from a list and the label is printed in
  a separate step.
- **The doctor's handwritten sheet** should be kept with the visit as a file,
  not in a paper folder.
- **The patient** should get their result on their phone through a link,
  without having to take paper home.

## Goals

1. **Drug barcodes.**
   - A drug in the medicine list can hold a barcode.
   - Scanning it on the label page adds the drug to the visit, or adds 1 to
     its quantity if it is already there.
   - The bill follows automatically, and the label prints.
2. **Attached files.**
   - Photos or PDFs, such as the doctor's handwritten sheet, can be attached
     to a visit.
   - They can be viewed full screen and deleted.
3. **Results sent to patients.**
   - The clinic presses "ส่งผล" on a visit and gets a private link and a QR
     code to give the patient.
   - The patient opens the link on their phone, confirms their birth date,
     and sees their result.

## Non-goals

- Login and user roles. This is chosen approach B, so the clinic system stays
  on the clinic computer.
- Reading handwriting into text (OCR). Files are kept and viewed as images
  only.
- LINE Official Account integration. The link is sent by hand through LINE or
  SMS for now.
- Stock deduction on scan. `stock_qty` is not touched today and stays that
  way.

## Anti-goals

These would make the work a failure even if it ran.
- Any patient data reaching the internet other than the result the clinic
  chose to send.
- A scan that charges a paid visit. The paid lock stays absolute.
- A results link that opens without the birth date check, or that can be
  guessed.
- Two quick scans of the same box creating two rows, or losing a count.

## Constraints

- **Stack.** Node 24, Express 5, the `pg`/`mysql2` layer in `server/db.js`,
  and `node:test`. No front-end build step: the page is the single
  `index.html`.
- **Schema.** Columns come from `db-schema.json`. `repo.ensureTables` adds
  new columns and tables to existing databases (nullable). It must work on
  both PostgreSQL and MySQL.
- **Demo mode.** `mock-api.js` answers `api/...` in the browser on GitHub
  Pages and the Render static site. Each new endpoint needs a mock
  equivalent, or a clear "not available in demo" message.
- **Paid lock.** `PAID_LOCK` in `server/repo.js` blocks changes to the
  charges of a paid visit. The scan must go through the same check.
- **Printing.** Browsers cannot print without a dialog. Printing with no
  dialog needs Chrome started with `--kiosk-printing`.
- **Hosting.** Render's free Postgres is deleted after 30 days, so the
  results service needs a paid database.
- **Cost.** Creating paid Render resources needs the user's explicit OK at
  deploy time.

## Approaches considered

**Getting results online.** Approach B was picked by the user.
- **A.** Move the whole system to the cloud and add login. Rejected for now:
  it is more work before anything is gained, and the system cannot go online
  without login.
- **B. (picked)** The clinic system stays local. When "ส่งผล" is pressed, the
  clinic server pushes a snapshot of that one result to a small separate
  results service on Render. Only what was sent leaves the clinic.
- **C.** A tunnel that exposes the clinic computer. Rejected: it exposes
  everything with no login, and needs the computer always on.

**How the barcode scan writes data.**
- **(picked)** One server endpoint that looks up the drug and adds or
  increments the row in one transaction. It is safe against double scans and
  testable with `node:test`.
- **Alternative:** the browser does the lookup, then a POST or PUT. Two
  fast scans race, and the second POST hits the 409 duplicate rule.

**Where files are stored.**
- **(picked)** A table in the clinic database: one backup, nothing new to run.
- **Alternative:** a folder on disk. Rejected: it is outside the database
  backup.

**How the patient's link is protected.**
- **(picked)** A random token plus a birth date check on the server, with a
  limit on tries.
- **Alternative:** the result encrypted inside the link itself, with no
  server. Rejected: it cannot expire or be revoked, a birth date is too weak
  a key to protect against an offline brute force, and the links get long.

## Design

### 1. Drug barcodes

**Schema.** *(user decided: one drug can have several barcodes, and each
barcode sets how many units one scan adds)*

New table `medicine_barcodes`:
- `medicine_id` (ref medicines, required)
- `barcode` (text, required, unique across all drugs). Add it to `UNIQUE` in
  `server/repo.js` with the message "บาร์โค้ดนี้ใช้กับยาอื่นแล้ว".
- `qty_per_scan` (integer, required, default 1, at least 1). For example, a
  pre-packed bag of 10 tablets sets 10.
- `note` (text), e.g. "แผง 10 เม็ด" or "กล่องบริษัท ก".

The barcode is trimmed before it is saved and before a lookup.

**Endpoint: `POST /api/visits/:id/scan`** with body `{barcode}`.
- **Lookup:** finds the `medicine_barcodes` row whose barcode matches, after
  trimming spaces, and so finds its medicine and `qty_per_scan`.
- **Not found:** 404 with code `NO_BARCODE` and the message
  "ไม่พบยาที่มีบาร์โค้ดนี้ — เพิ่มบาร์โค้ดที่หน้าตั้งค่า → รายการยา".
- **Paid visit:** 409 `PAID`, from the existing paid-lock check.
- **Write, in one transaction:**
  - If the visit already has this drug: `quantity + qty_per_scan`, and
    `sticker_printed = false`, because the printed label now shows the old
    quantity.
  - If not: insert with `quantity = qty_per_scan`, `usage_instruction` = the
    drug's
    `default_usage`, `meal_timing` = 'หลังอาหาร', `sticker_printed = false`.
- **No default usage:** 422 `NO_USAGE`. The page then opens the normal
  prescription form prefilled with that drug, so the usage can be typed.
- **Response:** `{prescription, medicine, created: true|false}`.

**Label page (`renderSticker`).**
- A "สแกนยา" input at the top. It is focused on load and refocused after each
  scan and after the form closes. USB scanners type the code and then Enter.
- **On a new row:** the page re-renders and prints that one label straight
  away (`printHTML`), then marks it printed. This matches what the print
  button does today.
- **On an increment:** it shows a toast "เพิ่ม <ยา> +qty เป็น N — กดพิมพ์ฉลากใหม่"
  and does not print, so ten scans do not print ten labels.
- Scans arrive one at a time: input is disabled while a request is in flight.
- *(builder call)* `UNIQUE` is checked in application code, not by a database
  constraint, so the scan transaction locks the visit row first
  (`SELECT … FOR UPDATE`). Two parallel scans are then serialised.

**Medicine list (settings).**
- **Editing a saved drug:** the form has a "บาร์โค้ด" section listing that
  drug's barcodes, each with its units per scan and note. Barcodes can be
  added, edited and deleted there.
  - A scanner can fill the barcode field, since it works as a keyboard.
- **A new drug:** the section says "บันทึกยาก่อน แล้วจึงเพิ่มบาร์โค้ดได้".
- **Medicine table:** shows a "บาร์โค้ด" count column.
- **"พิมพ์บาร์โค้ดของคลินิก":** prints a Code 128 label for a drug that has no
  barcode of its own, e.g. a drug the clinic repacks.
  - It creates a barcode row first: `CL` + the drug id padded to 6 digits
    (e.g. `CL000012`), with the units per scan the user enters (default 1).
  - With several such rows, each gets a suffix: `CL000012-10`, where 10 is
    the units per scan.
- The Code 128 encoder (subset B, rendered as SVG) is written in `index.html`.
  There are no new dependencies.

**Printing at the dispensing computer.** *(user decided: it is another
computer on the clinic LAN, and it prints labels and receipts on two
different printers)*
- **Two shortcuts:** `scripts/kiosk/` holds two shortcuts to copy to the
  dispensing computer. Both read the server address from one line at the
  top, `set CLINIC_URL=http://<server LAN IP>:3000`.
  - **`clinic-labels.cmd` (immediate label printing):** starts Chrome with
    `--kiosk-printing` and its own profile (`--user-data-dir`), so that
    profile always prints to the printer last used in it: the label
    printer. It opens `CLINIC_URL/?print=label`.
  - **`clinic.cmd` (normal window):** starts Chrome normally, with the print
    dialog, for receipts and A4 pages.
- **Guard in the immediate-printing window:** the page keeps
  `?print=label` in `sessionStorage`. In that window, the receipt, the
  report pages and the "พิมพ์" buttons other than labels refuse to print,
  with the message "หน้าต่างนี้พิมพ์ฉลากยาอย่างเดียว — พิมพ์ใบเสร็จจาก
  หน้าต่างปกติ". This stops a receipt going to the label printer.
- **Server address:** the server listens on the LAN already (no `HOST`
  set). `docs/kiosk-setup.md` gives the steps, in Thai:
  - find the server's IP
  - allow port 3000 in Windows Firewall on the server
  - set `CLINIC_URL`
  - in the label window, print once and choose the label printer
- The settings → database page shows the server's LAN address, so it can
  be copied.

**Demo mode.** `mock-api.js` implements the same scan rules on localStorage.
`sample-data.js` gives a few drugs barcodes, including one with
`qty_per_scan` 10.

### 2. Attached files (doctor's sheet)

**Schema.** New table `visit_files`:
- `visit_id` (ref visits)
- `file_name` (text)
- `mime` (text)
- `size` (integer)
- `data` (longtext, base64)
- `created_at` (datetime)

**Endpoints.** The generic `/api/visit_files` routes are refused, so a list
never returns megabytes of base64. Use these instead:
- `GET /api/visits/:id/files`: metadata only, without `data`.
- `POST /api/visits/:id/files`, body `{file_name, mime, data}`:
  - Allowed types: `image/jpeg`, `image/png`, `application/pdf`.
  - Maximum 5 MB decoded, otherwise 413.
  - This route has its own JSON limit of 8 MB. The global limit stays 1 MB.
- `GET /api/files/:id`: the file itself, with its `Content-Type` and
  `Content-Disposition: inline`.
- `DELETE /api/files/:id`.

**Paid visits.** Files are clinical notes, not charges, so they are not under
the paid lock.

**Deleting a visit.** A visit that has files cannot be deleted while they
exist. The existing foreign key message covers this.

**Page.**
- **In the visit form:** when editing a saved visit, an "ไฟล์แนบ" section shows
  thumbnails and has an "แนบไฟล์" button.
  - `accept="image/*,application/pdf"`, so phones offer the camera.
  - Images are resized in the browser to at most 1600 px on the long side,
    as JPEG quality 0.85. PDFs are sent as they are.
  - Clicking a thumbnail opens a full-screen viewer; PDFs open in a new tab.
  - Each file has a delete button with a confirm step.
- **For a new visit:** the section says "บันทึกการตรวจก่อน แล้วจึงแนบไฟล์ได้".
- **Visits table:** a computed column "ไฟล์" (`_files`, a count).
  - *(builder call)* The generic `/api/visit_files` is refused, so
    `addVisitTotals` gets the counts from a small endpoint
    `GET /api/visit_files/counts?visit_id_in=…`, which returns
    `{visit_id: n}`.

**Demo mode.** Files are stored in localStorage, with a 1 MB per-file limit
in demo.

### 3. Results sent to patients

**Results service.** A separate app in `results/`, with its own
`package.json`, deployed as a Render web service from this repo
(root dir `results/`).

**Storage.** Its own Postgres, `RESULTS_DATABASE_URL`, with one table:
`shares(token PK, payload jsonb, birth_hash, expires_at, revoked, fails,
created_at)`.

**Endpoints:**
- `POST /v1/shares`:
  - Needs the header `Authorization: Bearer <RESULTS_KEY>`.
  - Body `{payload, birth_date, expires_days:7}`.
  - It stores `birth_hash` = scrypt(birth_date, token) and returns
    `{token, url, expires_at}`.
  - The token is 16 random bytes, base64url.
- `DELETE /v1/shares/:token` (bearer): revokes the link.
- `GET /r/:token`: a small Thai page that asks for the birth date (day,
  month, Buddhist year).
- `POST /r/:token/open`, body `{birth_date}`:
  - **Correct date:** returns the payload.
  - **Wrong date:** `fails + 1`. At 5 fails the link locks, with the message
    "ลิงก์ถูกล็อก กรุณาติดต่อคลินิก".
  - **Expired or revoked:** 410 with a clear message.
  - It answers in the same way and time whether a token exists or not.
  - *(my call)* **Order of checks:**
    - **Expired, revoked or locked:** these show at once on `GET /r/:token`,
      before any birth date is asked. Telling a real patient early is worth
      more than hiding that a link exists, since tokens are 128-bit.
    - **Unknown token:** it shows the birth date form like a live link, and
      every try answers "วันเกิดไม่ถูกต้อง". Nothing is counted, because
      there is no row.
- Rows are purged 30 days after they expire.

**Clinic server.**
- **Configuration:** `RESULTS_URL` and `RESULTS_KEY` in `.env`. When they are
  missing, the share button explains how to set them up.
- **New local table `result_shares`:** `visit_id` (ref), `token`, `url`,
  `expires_at`, `revoked` (bool), `created_at`.
- **`POST /api/visits/:id/share`:**
  - It builds the payload on the server: the browser never sees
    `RESULTS_KEY`.
  - It needs a birth date on the patient, otherwise 422 "กรุณากรอกวันเกิด
    ผู้ป่วยก่อนส่งผล".
  - It revokes any earlier live share of the same visit, so there is one live
    link per visit.
  - It returns `{url, expires_at}`.
  - With no internet it returns 502 "ส่งผลไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต".
- **`DELETE /api/visits/:id/share`:** revokes the live link.
- *(my call)* **When "ส่งผล" can be pressed:** any time after a diagnosis is
  recorded, paid or not. Before payment, the patient's page says "ยังไม่ได้
  ชำระเงิน" in place of receipt lines.
- *(my call)* **Changes after sending:** `result_shares` stores `sent_at`.
  - If the visit, its drugs, its payment or the next appointment changed
    after `sent_at`, the button reads "ส่งผลใหม่ (ข้อมูลเปลี่ยนหลังส่ง)".
  - Sending again revokes the old link, as above.
  - The check uses the latest `id` and `updated` information the page
    already has. When it cannot tell, it errs towards showing "ส่งใหม่".

**What the patient sees** (the payload).
- They see:
  - the clinic name, address and phone
  - the patient's name and HN
  - the visit date
  - the diagnosis
  - their drugs, with name, strength, quantity, usage, meal timing and
    warning
  - the receipt lines and net total, only if paid
  - the next upcoming appointment (date, time, reason), if any
- They never see the nursing note, the PE, history fields, attached files,
  or vital signs.

**Page.**
- **The "ส่งผล" button** is on the billing page and the patient page's visit
  row.
- **Before sending,** a confirm dialog shows what will be sent and the
  sentence "ผู้ป่วยยินยอมให้ส่งผลทางออนไลน์".
- **After sending,** it shows the link with "คัดลอก", a QR code, and "ยกเลิกลิงก์".
- The QR code uses vendored `assets/qrcode.js` (qrcode-generator, MIT
  licence).
- In demo mode, sending says "ไม่มีในโหมดตัวอย่าง".

**Cost and deploy.**
- A Render web service plus Postgres, about 500 บาท/เดือน.
- The free web plan can be used if a cold start of about 50 seconds on the
  first open is acceptable. The database must be paid.
- Creating these resources is done only with the user's OK.

## Testing

- **`test/api.test.js`:**
  - Scan: creates the row with `qty_per_scan`, then increments it by the same
    amount. Two barcodes of one drug add to the same row.
  - Scan: unknown barcode gives 404, a paid visit gives 409, a drug with no
    default usage gives 422.
  - Two parallel scans of the same drug end as quantity 2 in one row.
  - Barcode uniqueness.
  - File upload: size and type limits.
  - File list has no `data`; raw download returns the same bytes.
  - Generic `/api/visit_files` is refused.
  - Share: with the results service stubbed, check the payload has no
    nursing note or PE, the old share is revoked, and no birth date gives
    422.
- **`results/test`:**
  - Create, open with the right date, and a wrong date 5 times locks it.
  - Expired and revoked links give 410.
  - A missing or bad bearer key gives 401.
  - The answer for an unknown token looks like the answer for a wrong date.
- **Browser checks:**
  - Simulate a scanner: type the code and Enter.
  - Check the label prints and the bill updates.
  - Upload a photo from the visit form.
  - Open the share link on a mobile viewport.

## Left to the builder

- How the components are laid out inside `index.html`, as long as they fit the
  existing helpers (`openForm`, `printHTML`, `toast`, `api`).
- The exact error copy, as long as it is in Thai and in the existing tone.
- How the results service structures its code. It is small: Express plus
  `pg`.
- The Code 128 implementation details.
