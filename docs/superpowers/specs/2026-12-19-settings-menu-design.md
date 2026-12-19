# Settings menu — short design

**Intent:** Printed stickers and receipts should carry the real clinic's
details instead of the hard-coded "คลินิกง่าย"; staff set them once for every
computer.

**Goals:** A "⚙️ ตั้งค่า" nav item opening one form with: clinic name (header,
sticker, receipt), address / phone / tax ID and doctor name / licence no.
(receipt; blank = not shown), default doctor fee (pre-filled on new visits),
receipt footer text. Save applies at once, on every machine.

**Non-goals:** Font size stays per machine (existing ก-/ก+ buttons). No logins.

**Approaches:** (1) key/value table `clinic_settings` + `GET/PUT api/settings`
(picked: schema-free to add keys later, one round trip). (2) One-row table in
db-schema.json: would show up in the generic data tables UI. (3) localStorage
only: not shared between machines.

**Decided:** Defaults equal today's text, so nothing changes until saved. Demo
mode (static hosting) keeps settings in the browser like other demo data.
Keys whitelisted server-side with length limits; fee must be a number ≥ 0.
