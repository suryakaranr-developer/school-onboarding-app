// Password hashing (scrypt) and stateless signed session tokens (HMAC-SHA256).
const crypto = require('crypto');

const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TTL_MS = 8 * 60 * 60 * 1000;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

const sign = (payload) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
function issueToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user.username, r: user.role, exp: Date.now() + TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const good = sign(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return d.exp > Date.now() ? { username: d.u, role: d.r } : null;
  } catch {
    return null;
  }
}

function userFromRequest(req) {
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (bearer) return readToken(bearer[1]);
  const cookie = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
  return cookie ? readToken(cookie[1]) : null;
}

module.exports = { hashPassword, verifyPassword, issueToken, userFromRequest };
