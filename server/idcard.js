'use strict';
// Reading a Thai ID card in the reader plugged into this computer (the one running the clinic
// server), for any computer on the clinic's network that asks: GET /api/idcard.
// The chip is read by server/idcard.ps1 (Windows' winscard.dll); idcard-rules.js turns its
// fields into a patient's details. One read at a time, as a reader serves one request at a time.
const { execFile } = require('child_process');
const path = require('path');
const { parseCard } = require('../idcard-rules');
const { ApiError } = require('./repo');

const SCRIPT = path.join(__dirname, 'idcard.ps1');
const PROBLEMS = {
  NO_READER: [503, 'ไม่พบเครื่องอ่านบัตรประชาชน ตรวจว่าเสียบสาย USB ไว้ที่เครื่องที่เปิดโปรแกรมคลินิก แล้วลองอีกครั้ง'],
  NO_CARD: [422, 'ยังไม่ได้เสียบบัตรประชาชน หรือเสียบกลับด้าน เสียบบัตรให้ชิปสีทองเข้าไปในเครื่องอ่านแล้วลองอีกครั้ง'],
  NOT_THAI_ID: [422, 'บัตรที่เสียบไม่ใช่บัตรประชาชนไทย หรือชิปอ่านไม่ได้'],
  BUSY: [503, 'เครื่องอ่านบัตรถูกโปรแกรมอื่นใช้อยู่ ปิดโปรแกรมนั้นแล้วลองอีกครั้ง'],
  READ_FAIL: [502, 'อ่านบัตรไม่สำเร็จ ลองถอดบัตรแล้วเสียบใหม่']
};
const problem = (code, detail) => {
  const [status, msg] = PROBLEMS[code] || PROBLEMS.READ_FAIL;
  const e = new ApiError(status, msg, code in PROBLEMS ? code : 'READ_FAIL');
  if (detail) console.warn('อ่านบัตรประชาชน:', code, detail);
  return e;
};

function runScript() {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT],
      { timeout: 20000, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout) => {
        const line = String(stdout || '').trim().split(/\r?\n/).pop();
        try { return resolve(JSON.parse(line)); } catch (e) { /* not JSON: the script did not run */ }
        reject(problem('READ_FAIL', err ? err.message : 'no output'));
      });
  });
}

let queue = Promise.resolve();
// readCard({ run }) — run is for tests; it returns what the script prints, as an object
function readCard({ run = runScript, platform = process.platform } = {}) {
  if (platform !== 'win32' && run === runScript) {
    return Promise.reject(new ApiError(501, 'การอ่านบัตรประชาชนใช้ได้เมื่อโปรแกรมคลินิกรันบน Windows', 'UNSUPPORTED'));
  }
  const job = queue.then(async () => {
    const out = await run();
    if (out.error) throw problem(out.error, out.detail);
    try { return Object.assign(parseCard(out.fields || {}), { reader: out.reader || '' }); } catch (e) { throw new ApiError(422, e.message, 'NOT_THAI_ID'); }
  });
  queue = job.catch(() => {});
  return job;
}

module.exports = { readCard, PROBLEMS };
