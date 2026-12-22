'use strict';
// Puts a stamp of each script's contents in index.html: <script src="appt-rules.js?v=1a2b3c4d">.
// Run "npm run stamp" after changing a script; test/versions.test.js fails when it was forgotten.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Line endings are ignored: git may check the same file out as LF or CRLF.
const stampOf = text => crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);
const stamp = (html, root) => html.replace(/(<script src=")([^"?:]+\.js)(?:\?v=[0-9a-f]*)?"/g,
  (m, pre, file) => `${pre}${file}?v=${stampOf(fs.readFileSync(path.join(root, file), 'utf8'))}"`);

module.exports = { stamp, stampOf };

if (require.main === module) {
  const root = path.join(__dirname, '..'), file = path.join(root, 'index.html');
  const html = fs.readFileSync(file, 'utf8'), out = stamp(html, root);
  if (out !== html) fs.writeFileSync(file, out);
  console.log(out === html ? 'index.html: up to date' : 'index.html: script stamps updated');
}
