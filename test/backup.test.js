'use strict';
// Backups: one gzip'd JSON file per backup in BACKUP_DIR, made daily and kept 30 days.
// Restore runs against a recording fake database here (never the clinic's own data).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const bk = require('../server/backup');
const { loadSchema, tableOrder } = require('../server/schema');

test('backup file names carry the date and time, and only such names are accepted', () => {
  const n = bk.backupName(new Date(2026, 11, 21, 9, 5, 7));
  assert.equal(n, 'clinic-2026-12-21_090507.json.gz');
  assert.equal(bk.backupName(new Date(2026, 11, 21, 9, 5, 7), 'before-restore'), 'clinic-2026-12-21_090507-before-restore.json.gz');
  assert.deepEqual(bk.parseBackupName(n), { date: '2026-12-21', time: '09:05:07', tag: '' });
  assert.equal(bk.parseBackupName('clinic-2026-12-21_090507-before-restore.json.gz').tag, 'before-restore');
  for (const bad of ['../.env', 'clinic-2026-12-21.json.gz', 'clinic-2026-12-21_090507.json.gz/../x', 'x.json.gz', '']) {
    assert.equal(bk.parseBackupName(bad), null, bad);
  }
});

test('old backups are dropped after the days to keep, but the newest few always stay', () => {
  const names = ['2026-10-01', '2026-11-20', '2026-11-21', '2026-11-22', '2026-12-20', '2026-12-21']
    .map(d => `clinic-${d}_080000.json.gz`);
  assert.deepEqual(bk.pickToDelete(names, '2026-12-21', 30, 3), ['clinic-2026-10-01_080000.json.gz', 'clinic-2026-11-20_080000.json.gz']);
  // a clinic closed for two months: the last three are still kept
  const old = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'].map(d => `clinic-${d}_080000.json.gz`);
  assert.deepEqual(bk.pickToDelete(old, '2026-12-21', 30, 3), ['clinic-2026-09-01_080000.json.gz']);
});

// A fake database: answers SELECTs from `data`, records everything else.
function fakeDb(data) {
  const log = [];
  const db = {
    dialect: 'pg', quote: x => `"${x}"`, log,
    async query(sql, vals) {
      log.push([sql, vals]);
      const m = /^SELECT \* FROM "(\w+)"/.exec(sql);
      if (m) return { rows: (data[m[1]] || []).map(r => ({ ...r })) };
      if (/FROM "clinic_settings"/.test(sql)) return { rows: data.clinic_settings || [] };
      return { rows: [] };
    },
    async transaction(fn) { log.push(['BEGIN']); const r = await fn(db); log.push(['COMMIT']); return r; }
  };
  return db;
}

test('a backup holds every table, the settings, and what made it', async () => {
  const schema = loadSchema();
  const db = fakeDb({
    patients: [{ id: 1, hn: '69-00001', full_name: 'ทดสอบ', gender: 'ชาย' }],
    prescriptions: [{ id: 3, visit_id: 2, medicine_id: 1, quantity: 10, sticker_printed: 1 }],
    clinic_settings: [{ setting_key: 'clinic_name', setting_value: 'คลินิกทดสอบ' }]
  });
  const d = await bk.dumpAll(db, schema);
  assert.equal(d.app, 'clinic-backup');
  assert.equal(d.version, 1);
  assert.deepEqual(Object.keys(d.tables).sort(), [...schema.keys()].sort());
  assert.equal(d.tables.patients[0].full_name, 'ทดสอบ');
  assert.equal(d.tables.prescriptions[0].sticker_printed, true, 'values as the API gives them');
  assert.deepEqual(d.settings, { clinic_name: 'คลินิกทดสอบ' });
});

test('restore empties children first, fills parents first, keeps ids, all in one transaction', async () => {
  const schema = loadSchema();
  const db = fakeDb({});
  const data = { app: 'clinic-backup', version: 1, tables: {
    patients: [{ id: 7, hn: '69-00007', full_name: 'คืนค่า', gender: 'หญิง', not_a_column: 'x' }],
    visits: [{ id: 9, patient_id: 7, visit_date: '2026-12-21 08:00:00', status: 'รอตรวจ' }]
  }, settings: { clinic_name: 'คลินิกคืนค่า' } };
  const n = await bk.restoreAll(db, schema, data);
  assert.equal(n.rows, 2);
  const sql = db.log.map(x => x[0]);
  assert.equal(sql[0], 'BEGIN');
  assert.ok(sql.indexOf('COMMIT') > sql.findIndex(s => /INSERT INTO "visits"/.test(s)));
  const order = tableOrder(schema);
  const deletes = sql.filter(s => /^DELETE FROM "(\w+)"$/.test(s)).map(s => /"(\w+)"/.exec(s)[1]).filter(t => t !== 'clinic_settings');
  assert.deepEqual(deletes, [...order].reverse(), 'children emptied before their parents');
  assert.ok(sql.findIndex(s => /INSERT INTO "patients"/.test(s)) < sql.findIndex(s => /INSERT INTO "visits"/.test(s)));
  const ins = db.log.find(x => /INSERT INTO "patients"/.test(x[0]));
  assert.match(ins[0], /"id"/);
  assert.equal(ins[1][0], 7, 'the id is kept');
  assert.doesNotMatch(ins[0], /not_a_column/);
  assert.ok(db.log.some(x => /INSERT INTO "clinic_settings"/.test(x[0]) && x[1].includes('คลินิกคืนค่า')));
});

test('restore refuses a file that is not a clinic backup, before touching anything', async () => {
  const schema = loadSchema();
  for (const bad of [null, {}, { app: 'other', version: 1, tables: {} }, { app: 'clinic-backup', version: 99, tables: {} }, { app: 'clinic-backup', version: 1, tables: { nope: [] } }]) {
    const db = fakeDb({});
    await assert.rejects(bk.restoreAll(db, schema, bad), /ไฟล์สำรองข้อมูล/);
    assert.equal(db.log.length, 0);
  }
});

test('writeBackup writes a gzip file that reads back; listBackups shows newest first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-bk-'));
  const schema = loadSchema();
  const db = fakeDb({ patients: [{ id: 1, hn: '69-00001', full_name: 'ก', gender: 'ชาย' }] });
  const a = await bk.writeBackup(db, schema, dir, { now: new Date(2026, 11, 20, 8, 0, 0) });
  const b = await bk.writeBackup(db, schema, dir, { now: new Date(2026, 11, 21, 8, 0, 0) });
  assert.equal(a.name, 'clinic-2026-12-20_080000.json.gz');
  const back = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, b.name))).toString('utf8'));
  assert.equal(back.tables.patients[0].full_name, 'ก');
  assert.deepEqual((await bk.readBackup(dir, b.name)).tables.patients, back.tables.patients);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a backup');
  const list = await bk.listBackups(dir);
  assert.deepEqual(list.map(f => f.name), [b.name, a.name]);
  assert.ok(list[0].size > 0);
  await assert.rejects(bk.readBackup(dir, '../secret.json.gz'), /ไม่พบไฟล์สำรอง/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the daily check makes one backup a day and prunes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-bk-'));
  const schema = loadSchema();
  const db = fakeDb({});
  fs.writeFileSync(path.join(dir, 'clinic-2026-10-01_080000.json.gz'), zlib.gzipSync('{}'));
  for (const d of ['2026-12-18', '2026-12-19', '2026-12-20']) fs.writeFileSync(path.join(dir, `clinic-${d}_080000.json.gz`), zlib.gzipSync('{}'));
  const r1 = await bk.dailyBackup({ db }, schema, dir, { now: new Date(2026, 11, 21, 9, 0, 0), keepDays: 30 });
  assert.equal(r1.made, 'clinic-2026-12-21_090000.json.gz');
  assert.deepEqual(r1.deleted, ['clinic-2026-10-01_080000.json.gz']);
  const r2 = await bk.dailyBackup({ db }, schema, dir, { now: new Date(2026, 11, 21, 15, 0, 0), keepDays: 30 });
  assert.equal(r2.made, null, 'already one today');
  fs.rmSync(dir, { recursive: true, force: true });
});
