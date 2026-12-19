# Formal look — short design

**Intent:** The clinic screens should look like a professional clinic or
hospital system when patients or others see them. Approved in chat as proposed.

**Decided:**
- Icons: all emoji replaced by single-colour line icons (inline SVG sprite in
  the page, no external files). Page titles and buttons are text only.
- Colour: navy as the only accent on a light grey background; green / red /
  yellow only for status. Drug-allergy alerts stay prominent red.
- Shape: 6px corners, 1px borders, clear table rules.
- Home: no illustration. Title + date, summary figures, then the queue of
  patients waiting (examine / dispense / pay) with actions.
- Wording: "หน้าแรก" → "หน้าหลัก", "สติ๊กเกอร์" → "ฉลากยา", subtitle
  "ระบบบริหารงานคลินิก". The receipt footer is the user's own setting: untouched.
- Printouts: receipt laid out as a formal document (header, rules, right-
  aligned figures, receiver signature line); drug label unchanged in content.
- Unchanged: large text, large touch targets, ก-/ก+ buttons, all behaviour.

**Approaches:** (1) restyle in place: one CSS pass + icon sprite (picked:
no new dependencies, behaviour untouched). (2) adopt a UI framework such as
Bootstrap: large rewrite of markup for the same visual result. (3) icon font
from a CDN: external dependency, fails offline in the clinic.
