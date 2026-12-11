'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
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

// Admin passwords guard every lead, so they must be long. Example values from the docs are refused.
const PASSWORD_MIN = 12;
const PLACEHOLDER_PASSWORDS = new Set(['change-me-now', 'changeme', 'password', 'admin-demo-1']);

function checkPasswordStrength(pw, { allowDemo = false } = {}) {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN) {
    throw new HttpError(400, `Password must be at least ${PASSWORD_MIN} characters.`);
  }
  if (pw.length > 200) throw new HttpError(400, 'Password is too long.');
  const lower = pw.toLowerCase();
  if (PLACEHOLDER_PASSWORDS.has(lower) && !(allowDemo && lower === 'admin-demo-1')) {
    throw new HttpError(400, 'That is the example password from the setup guide. Choose your own.');
  }
  if (/^(.)\1+$/.test(pw)) throw new HttpError(400, 'That password is too easy to guess.');
}

// Salespeople log in with their mobile number and a 6-digit PIN.
const PIN_TRIES = 5;
const PIN_LOCK_MINUTES = 15; // doubles with each lock in a row: 15 min, 30, 1 h, 2 h ... up to a day
const PIN_LOCK_MAX_MINUTES = 24 * 60;
const pinLockMinutes = (locksSoFar) => Math.min(PIN_LOCK_MAX_MINUTES, PIN_LOCK_MINUTES * 2 ** Math.min(locksSoFar, 10));

/*
 * PIN hashes mix in a secret key kept in a file beside the database, not in it.
 * A 6-digit PIN has only a million values, so without the key anyone holding a
 * copy of the database (an emailed backup) could try them all in about an hour.
 */
const PIN_KEY_FILE = 'pin-key.secret';

/** Reads the PIN key next to the database file, creating it the first time. */
function loadPinKey(dbFile) {
  if (!dbFile || dbFile === ':memory:') return { key: crypto.randomBytes(32), created: true, file: null };
  const file = path.join(path.dirname(path.resolve(dbFile)), PIN_KEY_FILE);
  try {
    const key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
    if (key.length >= 32) return { key, created: false, file };
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const key = crypto.randomBytes(32);
  try {
    fs.writeFileSync(file, key.toString('base64') + '\n', { mode: 0o600, flag: 'wx' });
  } catch (err) {
    // Another process (the seed script, a second server) made it first: use theirs.
    if (err.code === 'EEXIST') return { key: Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64'), created: false, file };
    throw err;
  }
  return { key, created: true, file };
}

const pepper = (pin, key) => crypto.createHmac('sha256', key).update(String(pin)).digest('base64');

async function hashPin(pin, key) {
  return 'p' + (await hashPassword(pepper(pin, key)));
}

/** Checks a PIN. Hashes made before the key existed ("scrypt$") still work; the caller re-hashes them. */
async function verifyPin(pin, stored, key) {
  const s = String(stored || '');
  if (s.startsWith('pscrypt$')) return verifyPassword(pepper(pin, key), s.slice(1));
  return verifyPassword(String(pin), s);
}

const isPepperedPin = (stored) => String(stored || '').startsWith('pscrypt$');

/** True for PINs a stranger would try first: 111111, 123456, 654321, 121212, 123123, or the end of the mobile. */
function weakPin(pin, mobile) {
  const d = String(pin);
  if (/^(\d)\1{5}$/.test(d)) return true;
  const steps = [...d].slice(1).map((c, i) => Number(c) - Number(d[i]));
  if (steps.every((x) => x === 1) || steps.every((x) => x === -1)) return true;
  if (d.slice(0, 2).repeat(3) === d || d.slice(0, 3).repeat(2) === d) return true;
  const m = String(mobile || '').replace(/\D/g, '');
  return m.length >= 6 && m.endsWith(d);
}

function checkPin(pin, mobile) {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) throw new HttpError(400, 'PIN must be exactly 6 digits.');
  if (weakPin(pin, mobile)) {
    throw new HttpError(400, 'That PIN is too easy to guess. Avoid 123456, 111111, patterns like 121212, and the last digits of the mobile number.');
  }
}

function generatePin(mobile) {
  for (;;) {
    const pin = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    if (!weakPin(pin, mobile)) return pin;
  }
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    // A badly encoded cookie (from another site on the same domain, or a tampered one) is skipped, not fatal.
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore */
    }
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
      SELECT s.token_hash, s.expires_at, s.created_at AS session_started, u.id, u.name, u.username, u.mobile,
        u.role, u.city, u.active, u.pin_hash IS NOT NULL AS has_pin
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
      has_pin: !!row.has_pin,
    };
    // When this login started: a few steps are allowed without the password just after it.
    req.sessionStarted = row.session_started;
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

/*
 * In-memory limiter for failed logins. Three counters, each over a fixed window:
 *   - one account from one address   (perPair)
 *   - one address, any account       (perIp)    stops one machine spraying many accounts
 *   - one account, any address       (perAccount) stops many machines sharing out the guesses
 * A try is counted before the slow password check, so tries sent all at once can't slip past.
 */
function createLoginLimiter({
  perPair = 10,
  perIp = 30,
  perAccount = 50,
  windowMs = 15 * 60 * 1000,
  accountWindowMs = 60 * 60 * 1000,
  maxEntries = 50000,
} = {}) {
  const counts = new Map();
  let lastSweep = Date.now();
  const norm = (account) => String(account || '').toLowerCase().slice(0, 64);
  const keys = (req, account) => {
    const a = norm(account);
    return [
      [`p|${req.ip}|${a}`, perPair, windowMs],
      [`i|${req.ip}`, perIp, windowMs],
      [`a|${a}`, perAccount, accountWindowMs],
    ];
  };

  function sweep() {
    const now = Date.now();
    if (now - lastSweep < 60000 && counts.size < maxEntries) return;
    lastSweep = now;
    for (const [k, e] of counts) if (now >= e.until) counts.delete(k);
    // Still too many: drop the oldest (Map keeps insertion order).
    for (const k of counts.keys()) {
      if (counts.size <= maxEntries) break;
      counts.delete(k);
    }
  }

  function live(k) {
    const e = counts.get(k);
    if (e && Date.now() >= e.until) {
      counts.delete(k);
      return null;
    }
    return e;
  }

  return {
    /**
     * Throws 429 if any counter is full; otherwise counts this try and returns the account's
     * counter ({ count, until }). Call before checking the password.
     */
    hit(req, account) {
      sweep();
      const list = keys(req, account);
      for (const [k, max] of list) {
        const e = live(k);
        if (e && e.count >= max) {
          const min = Math.max(1, Math.ceil((e.until - Date.now()) / 60000));
          const err = new HttpError(429, `Too many wrong attempts. Try again in ${min} minute${min === 1 ? '' : 's'}.`);
          err.until = e.until;
          throw err;
        }
      }
      let last;
      for (const [k, , win] of list) {
        last = live(k) || { count: 0, until: Date.now() + win };
        last.count++;
        counts.set(k, last);
      }
      return { count: last.count, until: last.until };
    },
    /** After a successful login: forget this address's tries on this account. */
    clear(req, account) {
      const [[pair]] = keys(req, account);
      const e = counts.get(pair);
      counts.delete(pair);
      // Give back the address-wide and account-wide tries this pair used.
      if (e) {
        for (const k of [`i|${req.ip}`, `a|${norm(account)}`]) {
          const x = counts.get(k);
          if (x) x.count = Math.max(0, x.count - e.count);
        }
      }
    },
    size: () => counts.size,
  };
}

module.exports = {
  PASSWORD_MIN,
  PIN_TRIES,
  PIN_LOCK_MINUTES,
  pinLockMinutes,
  loadPinKey,
  hashPin,
  verifyPin,
  isPepperedPin,
  weakPin,
  checkPin,
  generatePin,
  hashPassword,
  verifyPassword,
  checkPasswordStrength,
  createAuth,
  requireUser,
  requireAdmin,
  createLoginLimiter,
};
