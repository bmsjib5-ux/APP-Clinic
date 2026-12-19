# Charge items and the settings menu group — short design

**Intent:** Price list of services billed to patients besides medicines and
the doctor's fee (wound dressing, injection, medical certificate), kept in
settings next to the medicine list, and used on the billing page.

**Decided (approved in chat):**
- Left menu: new group "ตั้งค่า" = ข้อมูลคลินิก / รายการยา / รายการค่าใช้จ่าย /
  ฐานข้อมูล. "จัดการข้อมูล" keeps ผู้ป่วย, การตรวจ, รายการสั่งยา, การชำระเงิน.
- `charge_items(item_name, price, unit, active)`; inactive items stay for
  history but are not offered when billing. An item in use cannot be deleted.
- `visit_charges(visit_id, charge_item_id, quantity, unit_price)`: the price is
  copied from the item when chosen (editable), so later price changes do not
  rewrite past bills.
- `payments.other_total` stores the sum; grand total = medicines + other +
  doctor's fee − discount. The receipt lists the charge lines and their total.

**Approaches:** (1) separate per-visit table with copied price (picked: past
bills stay correct). (2) store charges inside payments as text: no editing
before payment, no reporting. (3) reuse the medicine list for services: mixes
stock with services and prints them on drug stickers.

**Migration:** `ensureTables` now also adds columns missing from existing
tables (nullable), so existing databases gain `payments.other_total`.
