'use strict';

/*
 * Reminders on the phone (Web Push), even when the app is closed.
 *
 *   - Each morning at 09:00 (REMINDER_TIME): how many follow-ups are due today (how many of them
 *     are setups, Hot and Warm) and overdue. Sent only if there are any. The admin gets the team's.
 *   - 15 minutes before a follow-up that has a time: "Call at 4:30 pm: Sharma Sweets". Several at the
 *     same time go as one message: "3 follow-ups at 11 am".
 *
 * Messages go through the phone browser's own push service (Google for Chrome and Android,
 * Apple for iPhone, Mozilla for Firefox, Microsoft for Edge), using the open Web Push
 * standard: the server signs each request with its own key pair (VAPID, RFC 8292), made once
 * and kept beside the database, and encrypts each message for the phone it goes to
 * (RFC 8291), so the push service can't read it. No account or fee is needed.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const U = require('./util');
const { clockNow } = require('./backup');
const { HttpError } = U;

const KEY_FILE = 'push-keys.json';
const MAX_PER_USER = 10;
const BEFORE_MIN = 15; // timed reminder goes this long before the follow-up
const LATE_MIN = 10; // ...and not at all if the server was down until this long after it
const DAY_WINDOW_MIN = 180; // the day's summary is sent up to 3 hours late (server was down), not later

// The push services browsers use. A subscription that points anywhere else is refused, so
// the server can't be made to send requests to other addresses.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The server's push key pair: from VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY, else a file beside the database. */
function loadKeys(dbFile, env = process.env) {
  let keys = null;
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: env.VAPID_PUBLIC_KEY.trim(), privateKey: env.VAPID_PRIVATE_KEY.trim() };
  } else {
    const file = !dbFile || dbFile === ':memory:' ? null : path.join(path.dirname(path.resolve(dbFile)), KEY_FILE);
    try {
      if (file) keys = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (!keys) {
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.generateKeys();
      keys = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
      if (file) {
        try {
          fs.writeFileSync(file, JSON.stringify(keys) + '\n', { mode: 0o600, flag: 'wx' });
        } catch (err) {
          // Another process made it first: use theirs, so phones stay subscribed.
          if (err.code !== 'EEXIST') throw err;
          keys = JSON.parse(fs.readFileSync(file, 'utf8'));
        }
      }
    }
  }
  const pub = unb64u(keys.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('Push key: VAPID_PUBLIC_KEY is not a P-256 public key.');
  const signKey = crypto.createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)), d: keys.privateKey },
  });
  return { publicKey: keys.publicKey, signKey };
}

/** VAPID (RFC 8292): proves to the push service which server is sending. */
function vapidAuth(endpoint, keys, subject, now = Date.now()) {
  const enc = (o) => b64u(JSON.stringify(o));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: subject,
  })}`;
  const sig = crypto.sign('sha256', Buffer.from(unsigned), { key: keys.signKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64u(sig)}, k=${keys.publicKey}`;
}

const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));

/** Encrypts one message for one phone (RFC 8291, "aes128gcm"). `as` and `salt` are for tests. */
function encrypt(plain, p256dh, auth, { as, salt = crypto.randomBytes(16) } = {}) {
  const uaPublic = unb64u(p256dh);
  if (!as) {
    as = crypto.createECDH('prime256v1');
    as.generateKeys();
  }
  const asPublic = as.getPublicKey();
  const ikm = hkdf(unb64u(auth), as.computeSecret(uaPublic), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plain), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0);
  head.writeUInt32BE(4096, 16);
  head[20] = asPublic.length;
  return Buffer.concat([head, asPublic, sealed]);
}

/** Checks a subscription from the browser; returns the cleaned fields or throws a 400. */
function checkSubscription(body, extraHosts = []) {
  const bad = (msg) => new HttpError(400, msg);
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw bad('This phone gave an invalid reminder address.');
  }
  const allowed = url.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(url.hostname));
  if (endpoint.length > 1000 || !(allowed || extraHosts.includes(url.host))) {
    throw bad("This browser's reminder service isn't supported. Use Chrome, Safari, Firefox or Edge.");
  }
  const keys = body.keys || {};
  const p256dh = unb64u(keys.p256dh || '');
  const auth = unb64u(keys.auth || '');
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) throw bad('This phone gave invalid reminder keys.');
  try {
    // Throws if the key isn't a point on the curve.
    const e = crypto.createECDH('prime256v1');
    e.generateKeys();
    e.computeSecret(p256dh);
  } catch {
    throw bad('This phone gave invalid reminder keys.');
  }
  return { endpoint, p256dh: b64u(p256dh), auth: b64u(auth) };
}

function createReminders({ db, env = process.env, fetchImpl = (...a) => fetch(...a), extraHosts = [] }) {
  const keys = loadKeys(db.name, env);
  const at = /^([01]\d|2[0-3]):[0-5]\d$/.test(env.REMINDER_TIME || '') ? env.REMINDER_TIME : '09:00';
  const contact = /^(mailto:|https:)/.test(env.PUSH_CONTACT || '') ? env.PUSH_CONTACT : null;

  const NOT_COLD = `(next_followup_date < @cold AND status IN ('${U.COLD_STAGES.join("', '")}'))`;
  const q = {
    upsert: db.prepare(`
      INSERT INTO push_subs (user_id, endpoint, p256dh, auth, origin, created_at)
      VALUES (@user_id, @endpoint, @p256dh, @auth, @origin, @now)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
        auth = excluded.auth, origin = excluded.origin, fails = 0`),
    trim: db.prepare(`DELETE FROM push_subs WHERE user_id = ? AND id NOT IN
      (SELECT id FROM push_subs WHERE user_id = ? ORDER BY id DESC LIMIT ${MAX_PER_USER})`),
    remove: db.prepare('DELETE FROM push_subs WHERE user_id = ? AND endpoint = ?'),
    mine: db.prepare('SELECT * FROM push_subs WHERE user_id = ? ORDER BY id'),
    count: db.prepare('SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?'),
    people: db.prepare(`SELECT DISTINCT u.id, u.role FROM push_subs s JOIN users u ON u.id = s.user_id WHERE u.active = 1`),
    drop: db.prepare('DELETE FROM push_subs WHERE id = ?'),
    ok: db.prepare('UPDATE push_subs SET last_ok_at = ?, fails = 0 WHERE id = ?'),
    fail: db.prepare('UPDATE push_subs SET fails = fails + 1 WHERE id = ?'),
    dropFailing: db.prepare('DELETE FROM push_subs WHERE fails >= 20'),
    claim: db.prepare('INSERT OR IGNORE INTO reminders_sent (user_id, key, at) VALUES (?, ?, ?)'),
    prune: db.prepare('DELETE FROM reminders_sent WHERE at < ?'),
    // "Lost touch" leads are left out: Home lists them apart, and a daily nag about them helps nobody.
    dueMine: db.prepare(`SELECT business_name, next_followup_date, next_followup_time, next_followup_type, status,
        interest, interest_date FROM leads
      WHERE owner_id = @owner AND next_followup_date <= @today AND NOT ${NOT_COLD}
      ORDER BY next_followup_date, next_followup_time IS NULL, next_followup_time, id`),
    dueTeam: db.prepare(`SELECT u.id AS owner, u.name, l.next_followup_date, l.status, l.interest, l.interest_date
      FROM leads l JOIN users u ON u.id = l.owner_id WHERE l.next_followup_date <= @today AND NOT ${NOT_COLD}`),
    timed: db.prepare(`SELECT l.id, l.owner_id, l.business_name, l.next_followup_time AS time, l.next_followup_type AS type,
        l.next_followup_note AS note, l.status, l.interest, l.interest_date
      FROM leads l JOIN users u ON u.id = l.owner_id
      WHERE l.next_followup_date = ? AND l.next_followup_time IS NOT NULL AND u.active = 1
        AND l.owner_id IN (SELECT user_id FROM push_subs)`),
  };

  /** Sends one message to every phone a person turned reminders on for. Returns how many took it. */
  async function sendTo(userId, msg, { ttl = 3600 } = {}) {
    let sent = 0;
    for (const s of q.mine.all(userId)) {
      const subject = contact || s.origin || 'mailto:reminders@rite-crm.invalid';
      try {
        const res = await fetchImpl(s.endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: {
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            TTL: String(ttl),
            Urgency: 'high',
            Authorization: vapidAuth(s.endpoint, keys, subject),
          },
          body: encrypt(JSON.stringify(msg), s.p256dh, s.auth),
        });
        if (res.status === 404 || res.status === 410) q.drop.run(s.id); // the phone turned them off or uninstalled
        else if (res.ok) {
          q.ok.run(U.nowIso(), s.id);
          sent++;
        } else {
          q.fail.run(s.id);
          console.error(`Reminder not accepted by ${new URL(s.endpoint).host}: ${res.status} ${(await res.text()).slice(0, 200)}`);
        }
      } catch (err) {
        q.fail.run(s.id);
        console.error(`Reminder not sent to ${new URL(s.endpoint).host}: ${err.message}`);
      }
    }
    return sent;
  }

  const kindWord = (t, status) => (status === 'converted' ? 'Setup' : t === 'call' ? 'Call' : 'Visit');
  // Setups first, then Hot, then Warm, then the rest (the same order as Home).
  const rank = (r, today) => (r.status === 'converted' ? 0 : { hot: 1, warm: 2 }[U.temperature(r, today)] || 3);
  // "Today: 5 follow-ups (1 setup, 2 hot, 1 warm), 1 overdue"
  function dayTitle(start, due, late, today) {
    const n = (k) => due.filter((r) => rank(r, today) === k).length;
    const parts = [[n(0), 'setup', 'setups'], [n(1), 'hot', 'hot'], [n(2), 'warm', 'warm']]
      .filter(([c]) => c)
      .map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
    return `${start}: ${due.length} follow-up${due.length === 1 ? '' : 's'}${parts.length ? ` (${parts.join(', ')})` : ''}` +
      `${late ? `, ${late} overdue` : ''}`;
  }

  function morningMessage(user, today) {
    if (user.role === 'admin') {
      const rows = q.dueTeam.all({ today, cold: U.addDays(today, -U.COLD_DAYS) });
      if (!rows.length) return null;
      const due = rows.filter((r) => r.next_followup_date === today);
      const people = new Map();
      for (const r of rows) {
        const p = people.get(r.owner) || { name: r.name, n: 0 };
        p.n++;
        people.set(r.owner, p);
      }
      const byCount = [...people.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
      return {
        title: dayTitle('Team today', due, rows.length - due.length, today),
        body: byCount.map((p) => `${p.name} ${p.n}`).join(', '),
        url: '/#/',
        tag: `day-${today}`,
      };
    }
    const rows = q.dueMine.all({ owner: user.id, today, cold: U.addDays(today, -U.COLD_DAYS) });
    if (!rows.length) return null;
    const due = rows.filter((r) => r.next_followup_date === today);
    const late = rows.length - due.length;
    const first = (due.length ? due : rows)
      .map((r, i) => ({ r, i, k: rank(r, today) }))
      .sort((a, b) => a.k - b.k || a.i - b.i)
      .slice(0, 3)
      .map(({ r }) => {
        const t = U.temperature(r, today);
        const time = r.next_followup_time && r.next_followup_date === today ? ` ${U.prettyTime(r.next_followup_time)}` : '';
        return `${r.business_name} (${t === 'hot' || t === 'warm' ? `${t}, ` : ''}${kindWord(r.next_followup_type, r.status).toLowerCase()}${time})`;
      });
    return {
      title: dayTitle('Today', due, late, today),
      body: first.join(', ') + (rows.length > first.length ? ` and ${rows.length - first.length} more` : ''),
      url: '/#/',
      tag: `day-${today}`,
    };
  }

  /** One pass: called every minute. `now` is for tests. */
  async function tick(now = new Date()) {
    const today = U.today(now);
    const clock = clockNow(now);
    let sent = 0;
    const sinceAt = minutes(clock) - minutes(at);
    if (sinceAt >= 0 && sinceAt < DAY_WINDOW_MIN) {
      for (const user of q.people.all()) {
        // Claim first, so two passes running at once can't both send it.
        if (!q.claim.run(user.id, `day:${today}`, now.toISOString()).changes) continue;
        const msg = morningMessage(user, today);
        if (msg) sent += await sendTo(user.id, msg, { ttl: 4 * 3600 });
      }
    }
    const nowMin = minutes(clock);
    // Several follow-ups at the same time (11 am is the form's default) go as one message, not a burst.
    const groups = new Map();
    for (const l of q.timed.all(today)) {
      const diff = minutes(l.time) - nowMin;
      if (diff > BEFORE_MIN || diff < -LATE_MIN) continue;
      if (!q.claim.run(l.owner_id, `at:${l.id}:${today}:${l.time}`, now.toISOString()).changes) continue;
      const k = `${l.owner_id} ${l.time}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(l);
    }
    for (const list of groups.values()) {
      const [l] = list;
      const sorted = list.map((r, i) => ({ r, i, k: rank(r, today) })).sort((a, b) => a.k - b.k || a.i - b.i).map(({ r }) => r);
      const msg = list.length === 1
        ? {
          title: `${kindWord(l.type, l.status)} at ${U.prettyTime(l.time)}: ${l.business_name}`,
          body: l.note || 'Tap to open the lead.',
          url: `/#/leads/${l.id}`,
          tag: `lead-${l.id}`,
        }
        : {
          title: `${list.length} follow-ups at ${U.prettyTime(l.time)}`,
          body: sorted.slice(0, 3).map((r) => `${r.business_name} (${kindWord(r.type, r.status).toLowerCase()})`).join(', ') +
            (list.length > 3 ? ` and ${list.length - 3} more` : ''),
          url: '/#/',
          tag: `at-${today}-${l.time}`,
        };
      sent += await sendTo(l.owner_id, msg, { ttl: (BEFORE_MIN + LATE_MIN) * 60 });
    }
    return sent;
  }

  let timer = null;
  let lastPrune = 0;
  function start() {
    const run = () => {
      if (Date.now() - lastPrune > 864e5) {
        lastPrune = Date.now();
        q.prune.run(new Date(Date.now() - 14 * 864e5).toISOString());
        q.dropFailing.run();
      }
      tick().catch((err) => console.error('Reminders failed:', err));
    };
    timer = setInterval(run, 60000);
    timer.unref();
    setTimeout(run, 20000).unref();
  }
  const stop = () => clearInterval(timer);

  function register(api, { requireUser }) {
    api.get('/push/key', requireUser, (req, res) => res.json({ key: keys.publicKey, time: at }));

    api.post('/push/subscribe', requireUser, (req, res) => {
      const sub = checkSubscription(req.body || {}, extraHosts);
      // A phone handed to someone else moves to them (the endpoint belongs to the phone).
      q.upsert.run({ ...sub, user_id: req.user.id, origin: `${req.protocol}://${req.get('host')}`, now: U.nowIso() });
      q.trim.run(req.user.id, req.user.id);
      res.json({ ok: true, phones: q.count.get(req.user.id).n });
    });

    api.post('/push/unsubscribe', requireUser, (req, res) => {
      const endpoint = req.body && typeof req.body.endpoint === 'string' ? req.body.endpoint : '';
      q.remove.run(req.user.id, endpoint);
      res.json({ ok: true });
    });

    api.post('/push/test', requireUser, async (req, res) => {
      if (!q.count.get(req.user.id).n) throw new HttpError(400, 'Reminders are not on for any phone yet.');
      const sent = await sendTo(req.user.id, {
        title: 'Reminders are on',
        body: `You'll get today's follow-ups at ${U.prettyTime(at)}, and a reminder 15 minutes before a follow-up with a time.`,
        url: '/#/me',
        tag: 'test',
      }, { ttl: 600 });
      // 0: the push service refused or forgot the phone; the app then makes a fresh subscription.
      res.json({ sent });
    });
  }

  return { tick, start, stop, register, sendTo, publicKey: keys.publicKey, time: at };
}

module.exports = { createReminders, encrypt, vapidAuth, checkSubscription, loadKeys, PUSH_HOSTS };
