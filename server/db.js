'use strict';
// One small interface over PostgreSQL (pg) and MySQL (mysql2).
// SQL is written with `?` placeholders; for PostgreSQL they become $1, $2, ...
// The URL's scheme picks the driver: postgres:// / postgresql:// or mysql://.

function dialectOf(url) {
  const scheme = String(url || '').split(':')[0].toLowerCase();
  if (scheme === 'postgres' || scheme === 'postgresql') return 'pg';
  if (scheme === 'mysql' || scheme === 'mariadb') return 'mysql';
  throw new Error('DATABASE_URL ต้องขึ้นต้นด้วย postgres:// หรือ mysql://');
}

function toPgPlaceholders(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + (++i));
}

async function connect(url, { ssl } = {}) {
  const dialect = dialectOf(url);

  if (dialect === 'pg') {
    const { Pool, types } = require('pg');
    // Return BIGINT (COUNT(*)) and NUMERIC as JS numbers.
    types.setTypeParser(20, v => Number(v));
    types.setTypeParser(1700, v => Number(v));
    const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /[?&]sslmode=disable/.test(url);
    const useSsl = ssl ?? !isLocal;
    const pool = new Pool({ connectionString: url, ssl: useSsl ? { rejectUnauthorized: false } : false, max: 10, connectionTimeoutMillis: 5000 });
    pool.on('error', () => {}); // idle client dropped by the server; the next query reconnects
    try { await pool.query('SELECT 1'); } catch (e) { await pool.end().catch(() => {}); throw e; }
    const wrap = runner => ({
      dialect,
      quote: id => `"${id}"`,
      async query(sql, params = []) {
        const r = await runner.query(toPgPlaceholders(sql), params);
        return { rows: r.rows, insertId: null, affected: r.rowCount };
      }
    });
    return {
      ...wrap(pool),
      // Runs fn(tx) inside BEGIN/COMMIT on one connection; rolls back on error.
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = await fn(wrap(client));
          await client.query('COMMIT');
          return out;
        } catch (e) {
          await client.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      },
      close: () => pool.end()
    };
  }

  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({ uri: url, charset: 'utf8mb4', dateStrings: true, decimalNumbers: true, connectionLimit: 10, connectTimeout: 5000 });
  try { await pool.query('SELECT 1'); } catch (e) { await pool.end().catch(() => {}); throw e; }
  const wrap = runner => ({
    dialect,
    quote: id => '`' + id + '`',
    async query(sql, params = []) {
      const [res] = await runner.query(sql, params);
      if (Array.isArray(res)) return { rows: res, insertId: null, affected: res.length };
      return { rows: [], insertId: res.insertId, affected: res.affectedRows };
    }
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const out = await fn(wrap(conn));
        await conn.commit();
        return out;
      } catch (e) {
        await conn.rollback().catch(() => {});
        throw e;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end()
  };
}

module.exports = { connect, dialectOf, toPgPlaceholders };
