'use strict';
// Reads db-schema.json and turns it into the whitelist the API uses.
// Table and column names in SQL only ever come from here.
const fs = require('fs');
const path = require('path');

const SCHEMA_FILE = path.join(__dirname, '..', 'db-schema.json');
const TEXT_TYPES = new Set(['text', 'longtext', 'select']);

function loadSchema(file = SCHEMA_FILE) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tables = new Map();
  for (const t of raw.tables) {
    const columns = new Map();
    for (const c of t.columns) {
      columns.set(c.name, {
        name: c.name,
        type: c.type,
        required: !!c.required,
        options: c.type === 'select' && Array.isArray(c.options) ? c.options : null,
        ref: c.ref || c.references || null
      });
    }
    tables.set(t.table, { name: t.table, pk: t.pk || 'id', columns });
  }
  return tables;
}

// Declared order matters: referenced tables first.
function tableOrder(schema) {
  const done = [];
  const seen = new Set();
  const visit = name => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const c of schema.get(name).columns.values()) if (c.ref && schema.has(c.ref)) visit(c.ref);
    done.push(name);
  };
  for (const name of schema.keys()) visit(name);
  return done;
}

module.exports = { loadSchema, tableOrder, TEXT_TYPES };
