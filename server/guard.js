'use strict';
// Refuses requests that another web site makes through a staff browser:
//  - DNS rebinding: a site's own name pointed at this computer. The name gives it away, so a Host is
//    accepted only as an IP address, localhost, this computer's name, or a name in ALLOWED_HOSTS.
//  - a change sent from another site's page: the Origin is not the address the clinic page is open at.
// This is not a login: a device on the clinic network that calls the server directly is not stopped here.
const net = require('net');
const os = require('os');

const list = v => String(v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const nameOf = host => String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');

function hostAllowed(host, extra = list(process.env.ALLOWED_HOSTS)) {
  const name = nameOf(host), me = os.hostname().toLowerCase();
  return net.isIP(name) !== 0 || name === 'localhost' || name === me || name === me + '.local' || extra.includes(name);
}

function crossSite(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return true;
  const origin = req.headers.origin;
  if (origin === undefined) return false; // not sent by a browser page
  try { return new URL(origin).host !== new URL('http://' + req.headers.host).host; } catch (e) { return true; }
}

function guard(req, res, next) {
  if (!hostAllowed(req.headers.host)) return res.status(403).json({ error: 'เปิดโปรแกรมด้วยที่อยู่นี้ไม่ได้ ใช้ที่อยู่ในหน้า ตั้งค่า → ฐานข้อมูล หรือเพิ่มชื่อนี้ใน ALLOWED_HOSTS ของไฟล์ .env', code: 'BAD_HOST' });
  if (crossSite(req)) return res.status(403).json({ error: 'คำขอนี้ส่งมาจากเว็บอื่น', code: 'CROSS_SITE' });
  next();
}

module.exports = { guard, hostAllowed };
