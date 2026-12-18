// Autenticação simples por DASH_PASSWORD. Fail-closed: sem env var, ninguém entra.
const crypto = require('crypto');

function expectedHash() {
  const pw = process.env.DASH_PASSWORD;
  if (!pw) return null;
  return crypto.createHash('sha256').update('openbot-dashboard:' + pw).digest('hex');
}

function timingSafeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function isAuthed(req) {
  const hash = expectedHash();
  if (!hash) return false;
  const header = req.headers['x-dash-password'];
  if (header && timingSafeEqual(crypto.createHash('sha256').update('openbot-dashboard:' + header).digest('hex'), hash)) return true;
  const cookie = String(req.headers.cookie || '');
  const m = cookie.match(/(?:^|;\s*)dash_auth=([a-f0-9]{64})/);
  return !!(m && timingSafeEqual(m[1], hash));
}

function checkPassword(pw) {
  const hash = expectedHash();
  if (!hash || !pw) return false;
  return timingSafeEqual(crypto.createHash('sha256').update('openbot-dashboard:' + pw).digest('hex'), hash);
}

module.exports = { isAuthed, checkPassword, expectedHash };
