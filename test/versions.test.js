'use strict';
// index.html names each script with a stamp of its contents (appt-rules.js?v=1a2b3c4d). A browser that
// kept an older copy then fetches the new one, so a new page never runs against an old script.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { stamp, stampOf } = require('../scripts/stamp');

const ROOT = path.join(__dirname, '..');

test('every script of the page carries the stamp of its current contents', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok((html.match(/<script src="[^"]+\?v=[0-9a-f]{8}"/g) || []).length >= 9);
  assert.equal(stamp(html, ROOT) === html, true, 'a script changed: run "npm run stamp" and commit index.html');
});

test('the stamp follows the contents, not the line endings of the checkout', () => {
  assert.equal(stampOf('a\nb\n'), stampOf('a\r\nb\r\n'));
  assert.notEqual(stampOf('a'), stampOf('b'));
});
