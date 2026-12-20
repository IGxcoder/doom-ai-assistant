// JWT auth. The JWT signing key AND the login password come from env (JWT_SECRET / LOGIN_PASSWORD).
// Nothing secret is hard-coded here — configure them in backend/.env (local) or in the cloud host's env vars.
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

function secret() {
  if (!process.env.JWT_SECRET) {
    // dev fallback: random per-boot secret (tokens expire when the server restarts)
    if (!secret._tmp) {
      secret._tmp = crypto.randomBytes(48).toString('hex');
      console.warn('[auth] JWT_SECRET not set - using random dev secret');
    }
    return secret._tmp;
  }
  return process.env.JWT_SECRET;
}

function loginPassword() {
  return process.env.LOGIN_PASSWORD || process.env.JWT_SECRET || '';
}

function issueToken(sub = 'owner') {
  return jwt.sign({ sub, role: 'owner' }, secret(), { expiresIn: '30d' });
}

function verifyToken(token) {
  try { return jwt.verify(token, secret()); } catch { return null; }
}

function authRequired(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.token || '');
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: 'Unauthorized' });
  req.user = payload;
  next();
}

function safeEqual(a, b) {
  const A = Buffer.from(String(a)); const B = Buffer.from(String(b));
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

module.exports = { issueToken, verifyToken, authRequired, loginPassword, safeEqual };
