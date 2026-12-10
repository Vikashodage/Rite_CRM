'use strict';

const crypto = require('crypto');
const { promisify } = require('util');
const { HttpError, nowIso } = require('./util');

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const COOKIE = 'rite_sid';

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [algo, saltB64, keyB64] = String(stored).split('$');
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return crypto.timingSafeEqual(key, expected);
}

function checkPasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters.');
  }
  if (pw.length > 200) throw new HttpError(400, 'Password is too long.');
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieString(req, value, maxAgeSec) {
  const parts = [
    `${COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (req.secure) parts.push('Secure');
  return parts.join('; ');
}

function createAuth(db) {
  const q = {
    insertSession: db.prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
    ),
    getSession: db.prepare(`
      SELECT s.token_hash, s.expires_at, u.id, u.name, u.username, u.mobile, u.role, u.city, u.active
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`),
    touchSession: db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    purgeExpired: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  };

  function startSession(req, res, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    q.insertSession.run(sha256(token), userId, nowIso(), expires);
    res.setHeader('Set-Cookie', cookieString(req, token, SESSION_DAYS * 86400));
    q.purgeExpired.run(nowIso());
  }

  function endSession(req, res) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) q.deleteSession.run(sha256(token));
    res.setHeader('Set-Cookie', cookieString(req, '', 0));
  }

  /** Attaches req.user when a valid session cookie is present. */
  function loadUser(req, res, next) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return next();
    const hash = sha256(token);
    const row = q.getSession.get(hash);
    if (!row || !row.active || row.expires_at < nowIso()) {
      if (row) q.deleteSession.run(hash);
      return next();
    }
    // Sliding expiry: refresh at most once a day.
    const remaining = new Date(row.expires_at) - Date.now();
    if (remaining < (SESSION_DAYS - 1) * 864e5) {
      q.touchSession.run(new Date(Date.now() + SESSION_DAYS * 864e5).toISOString(), hash);
      res.setHeader('Set-Cookie', cookieString(req, token, SESSION_DAYS * 86400));
    }
    req.user = {
      id: row.id,
      name: row.name,
      username: row.username,
      mobile: row.mobile,
      role: row.role,
      city: row.city || null,
    };
    next();
  }

  return { startSession, endSession, loadUser };
}

function requireUser(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in.'));
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in.'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Only the admin can do this.'));
  next();
}

/** Simple in-memory limiter for failed logins: 10 failures per 15 minutes per IP+username. */
function createLoginLimiter({ max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const fails = new Map();
  const key = (req, username) => `${req.ip}|${String(username || '').toLowerCase()}`;
  return {
    check(req, username) {
      const k = key(req, username);
      const e = fails.get(k);
      if (e && Date.now() - e.first > windowMs) fails.delete(k);
      const cur = fails.get(k);
      if (cur && cur.count >= max) {
        throw new HttpError(429, 'Too many wrong attempts. Try again in 15 minutes.');
      }
    },
    fail(req, username) {
      const k = key(req, username);
      const e = fails.get(k) || { count: 0, first: Date.now() };
      e.count++;
      fails.set(k, e);
    },
    clear(req, username) {
      fails.delete(key(req, username));
    },
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  checkPasswordStrength,
  createAuth,
  requireUser,
  requireAdmin,
  createLoginLimiter,
};
