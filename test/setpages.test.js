'use strict';
// Every settings card names its page and the page's parameters: table pages look through the cards
// (c.go[1].t) to show "back to settings", so a card without parameters broke every table page.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('every settings card carries page parameters', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const block = html.slice(html.indexOf('const SET_PAGES=['), html.indexOf('function renderSettingsHub'));
  const gos = block.match(/go:\[[^\]]*\]/g) || [];
  assert.ok(gos.length >= 5, 'cards found');
  for (const g of gos) assert.match(g, /^go:\['[a-z]+',\{.*\}\]$/, g);
});
