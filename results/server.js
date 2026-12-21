'use strict';
// Starts the results service. Environment:
//   RESULTS_DATABASE_URL  PostgreSQL connection (Render: the database's internal URL)
//   RESULTS_KEY           shared secret the clinic server sends as "Authorization: Bearer ..."
//   PUBLIC_URL            this service's address, used in the links (default: Render's RENDER_EXTERNAL_URL)
//   PORT                  (Render sets it)
const { Pool } = require('pg');
const { createResultsApp, ensureResultsTable, purgeExpired } = require('./app');

// The small piece of the clinic's db layer the app uses: ? placeholders, quoted names, transactions.
function pgDb(url) {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 5 });
  const toPg = sql => { let i = 0; return sql.replace(/\?/g, () => '$' + ++i); };
  const wrap = c => ({
    dialect: 'pg',
    quote: n => '"' + String(n).replace(/"/g, '""') + '"',
    async query(sql, params = []) { const r = await c.query(toPg(sql), params); return { rows: r.rows, insertId: null, affected: r.rowCount }; },
  });
  const db = wrap(pool);
  db.transaction = async fn => {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const out = await fn(wrap(c)); await c.query('COMMIT'); return out; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    finally { c.release(); }
  };
  db.close = () => pool.end();
  return db;
}

async function main() {
  const url = process.env.RESULTS_DATABASE_URL, key = process.env.RESULTS_KEY;
  if (!url || !key) { console.error('ต้องตั้งค่า RESULTS_DATABASE_URL และ RESULTS_KEY'); process.exit(1); }
  const db = pgDb(url);
  await ensureResultsTable(db);
  const purge = () => purgeExpired(db).then(n => n && console.log(`ลบลิงก์ที่หมดอายุเกิน 30 วันแล้ว ${n} รายการ`), e => console.error(e));
  await purge();
  setInterval(purge, 6 * 3600000).unref();
  const app = createResultsApp(db, { key, publicUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '' });
  const port = Number(process.env.PORT) || 4000;
  app.listen(port, () => console.log(`บริการส่งผลพร้อมใช้งานที่พอร์ต ${port}`));
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { pgDb };
