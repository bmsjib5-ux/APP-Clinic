'use strict';
// Results on the clinic LAN, without Render: the clinic server runs the results service
// (results/app.js) itself on another port. Links use this computer's LAN address, so a
// patient whose phone is on the clinic Wi-Fi can scan the QR code and open their result.
const crypto = require('crypto');
const os = require('os');
const { createResultsApp, ensureResultsTable, purgeExpired } = require('../results/app');

// Several adapters are common (VPN, WSL, Hyper-V): prefer the usual Wi-Fi/office ranges.
const rank = a => (/^192\.168\./.test(a) ? 0 : /^10\./.test(a) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3);
const sortLanAddresses = addresses => [...addresses].sort((x, y) => rank(x) - rank(y));
const pickLanAddress = addresses => sortLanAddresses(addresses)[0] || '127.0.0.1';
function lanIPv4() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
  return out;
}

// `state.db` can be swapped from the settings page: always use the current connection.
const liveDb = state => ({
  get dialect() { return state.db.dialect; },
  quote: n => state.db.quote(n),
  query: (sql, params) => state.db.query(sql, params),
  transaction: fn => state.db.transaction(fn),
});

// Starts the service and points the clinic's "ส่งผล" at it (RESULTS_URL / RESULTS_KEY for this process only).
async function startLocalResults(state, { port = 3100, publicHost = process.env.RESULTS_PUBLIC_HOST || pickLanAddress(lanIPv4()) } = {}) {
  const db = liveDb(state);
  await ensureResultsTable(db);
  const key = crypto.randomBytes(24).toString('base64url');
  let publicUrl = '';
  const app = createResultsApp(db, { key, publicUrl: () => publicUrl });
  const server = await new Promise((ok, bad) => { const s = app.listen(port, '0.0.0.0', () => ok(s)); s.on('error', bad); });
  const actual = server.address().port;
  publicUrl = `http://${publicHost}:${actual}`;
  process.env.RESULTS_URL = `http://127.0.0.1:${actual}`;
  process.env.RESULTS_KEY = key;
  process.env.RESULTS_LOCAL_MODE = '1';
  const purge = () => purgeExpired(db).catch(e => console.error('ลบลิงก์ผลตรวจที่หมดอายุไม่สำเร็จ:', e.message));
  purge();
  setInterval(purge, 6 * 3600000).unref();
  return { server, key, publicUrl };
}

module.exports = { pickLanAddress, sortLanAddresses, startLocalResults };
