'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const {
  hashPassword,
  verifyPassword,
  checkPasswordStrength,
  createAuth,
  requireUser,
  requireAdmin,
  createLoginLimiter,
  PIN_TRIES,
  PIN_LOCK_MINUTES,
  pinLockMinutes,
  loadPinKey,
  hashPin,
  verifyPin,
  isPepperedPin,
  checkPin,
} = require('./auth');
const compression = require('compression');
const { createAudit, registerHistory, NEXT_LEAD_ID } = require('./history');
const { createBackups } = require('./backup');
const { registerReports } = require('./reports');
const { registerImport } = require('./import');
const { createReminders } = require('./push');
const { workbook } = require('./xlsx');
const U = require('./util');
const { HttpError, str } = U;

// Pipeline, in order. The keys stay as they were stored; the names changed:
// 'converted' is "Setup" (deal agreed, software still to set up, on a set date);
// 'onboarded' is "Converted" (set up and in use).
// 'interested' is shown as "In follow-up": it took in the old "Visited" stage too (see U.stageKey).
const STATUSES = ['interested', 'quotation_sent', 'closing', 'converted', 'onboarded', 'not_interested'];
const STATUS_LABELS = {
  interested: 'In follow-up',
  quotation_sent: 'Quotation sent',
  closing: 'Closing',
  converted: 'Setup',
  onboarded: 'Converted',
  not_interested: 'Not interested',
};
// What the customer said, as the salesperson taps it.
const INTEREST_LABELS = { ready: 'Ready to buy', interested: 'Interested', deciding: 'Still deciding', maybe: 'Maybe later' };
const TEMP_LABELS = { hot: 'Hot', warm: 'Warm', cold: 'Cold' };
// Finished stages: nothing more to follow up.
const DONE_STATUSES = ['onboarded', 'not_interested'];
// Stage names in old history, which is kept as it was recorded. (Audit lines written before
// the rename keep the names of their day: "Converted" there meant what is now Setup.)
const stageLabel = (s) => STATUS_LABELS[s] || { visited: 'Visited' }[s] || s;
// Groups the Leads list can filter on, besides each stage. follow_up is kept for old links.
const STAGE_GROUPS = {
  follow_up: ['interested'],
  won: ['converted', 'onboarded'],
  dropped: ['not_interested'],
};
const DEMO = ['done', 'not_done'];
const WON_SQL = `('converted', 'onboarded')`;
const MET_WITH = ['owner', 'manager', 'staff', 'other'];
const FOLLOWUP_TYPES = ['visit', 'call'];
// Anything else is typed in by the salesperson under "Other".
const BUSINESS_TYPES = ['Restaurant', 'Hotel', 'Lodge', 'Cafe', 'Gym', 'Salon', 'Spa'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_FIELDS = ['owner_mobile', 'manager_mobile', 'staff_mobile', 'business_mobile'];
// Quick picks when a lead says no. Anything else is typed in.
const LOST_REASONS = [
  'Price too high',
  'Using another provider',
  'Happy with manual / register',
  'Too small',
  'Not needed now',
  'Owner not interested',
  'No response',
];
const { COLD_DAYS, COLD_STAGES } = U;
const MAX_AMOUNT = 100000000; // ₹10 crore: anything bigger is a typo

const LEAD_COLS = `l.id, l.owner_id, l.business_name, l.business_type, l.outlets, l.status, l.city,
  l.area, l.sub_area, l.address, l.latitude, l.longitude, l.owner_name, l.owner_mobile,
  l.manager_name, l.manager_mobile, l.staff_name, l.staff_mobile, l.business_mobile,
  l.next_followup_date, l.next_followup_time, l.next_followup_type, l.next_followup_note,
  l.quote_amount, l.lost_reason, l.stage_since, l.last_contact_date, l.created_date, l.created_at, l.import_id,
  l.interest, l.interest_date,
  l.updated_at, u.name AS salesperson`;

const FOLLOWUP_ORDER = `l.next_followup_date, l.next_followup_time IS NULL, l.next_followup_time,
  l.next_followup_type DESC, l.business_name COLLATE NOCASE`;

// The latest visit or call comment; for an imported lead not yet visited, the comment from the sheet.
const LAST_COMMENT = `COALESCE((SELECT i.comment FROM interactions i
  WHERE i.lead_id = l.id AND i.comment IS NOT NULL AND i.kind != 'note'
  ORDER BY i.date DESC, i.id DESC LIMIT 1),
  CASE WHEN l.import_id IS NOT NULL THEN (SELECT i.comment FROM interactions i
    WHERE i.lead_id = l.id AND i.kind = 'note' ORDER BY i.id LIMIT 1) END) AS last_comment`;

function createApp({ db, publicDir = path.join(__dirname, '..', 'public'), pinKey, env = process.env, backupDir, push = {} }) {
  const app = express();
  const auth = createAuth(db);
  const limiter = createLoginLimiter();
  // Wrong PINs on numbers that aren't salespeople lock the same way, so a lock doesn't reveal who works here.
  const ghostPins = createLoginLimiter({
    perPair: Infinity,
    perIp: Infinity,
    perAccount: PIN_TRIES,
    accountWindowMs: PIN_LOCK_MINUTES * 60000,
  });

  if (!pinKey) {
    const loaded = loadPinKey(db.name);
    pinKey = loaded.key;
    if (loaded.created && loaded.file && db.prepare("SELECT 1 FROM users WHERE pin_hash LIKE 'pscrypt$%' LIMIT 1").get()) {
      console.warn(
        `The PIN key file ${loaded.file} was missing, so a new one was made. ` +
          "PINs set before this no longer work: reset each salesperson's PIN from Team."
      );
    }
  }

  if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // ---------- security headers ----------
  app.use((req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; " +
        "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    // Once a phone has used HTTPS, it never falls back to plain HTTP for this site.
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  // Gzip: app code is a quarter of the size on a weak mobile connection.
  app.use(compression());

  app.use(
    express.static(publicDir, {
      index: 'index.html',
      setHeaders(res, file) {
        // App code revalidates on every load so updates reach phones immediately.
        if (/\.(woff2|png)$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=2592000');
        else res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );

  const api = express.Router();
  app.use('/api', api);
  api.use(express.json({ limit: '100kb' }));
  api.use(auth.loadUser);

  // Requests that change data must come from our own page (blocks cross-site form posts).
  api.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('X-Requested-With') !== 'rite-crm') {
      return next(new HttpError(403, 'Request blocked.'));
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // ---------- saves that may arrive twice ----------
  // The app sends a one-time key with each save. A phone that lost signal mid-save, or saved
  // while offline, sends it again later; the same key gets the first answer back instead of
  // a second visit or lead. Only successful answers are kept; failed ones can be retried.
  const idem = {
    get: db.prepare('SELECT status, body, created_at FROM idempotency WHERE user_id = ? AND key = ?'),
    start: db.prepare('INSERT OR REPLACE INTO idempotency (user_id, key, created_at) VALUES (?, ?, ?)'),
    done: db.prepare('UPDATE idempotency SET status = ?, body = ? WHERE user_id = ? AND key = ?'),
    drop: db.prepare('DELETE FROM idempotency WHERE user_id = ? AND key = ? AND status IS NULL'),
    prune: db.prepare('DELETE FROM idempotency WHERE created_at < ?'),
    pruned: 0,
  };
  api.use((req, res, next) => {
    const key = req.get('Idempotency-Key');
    if (req.method !== 'POST' || !key || !req.user) return next();
    if (!/^[A-Za-z0-9-]{8,64}$/.test(key)) return next(new HttpError(400, 'Invalid request key.'));
    const uid = req.user.id;
    if (Date.now() - idem.pruned > 3600e3) {
      idem.pruned = Date.now();
      idem.prune.run(new Date(Date.now() - 30 * 864e5).toISOString());
    }
    const row = idem.get.get(uid, key);
    if (row && row.status != null) {
      res.setHeader('Idempotent-Replay', 'true');
      return res.status(row.status).type('application/json').send(row.body);
    }
    // A save still in progress (or one cut off by a restart more than 2 minutes ago, which is retried).
    if (row && Date.now() - Date.parse(row.created_at) < 120e3) {
      return next(new HttpError(409, 'This is still being saved. It will be sent again shortly.'));
    }
    idem.start.run(uid, key, U.nowIso());
    const json = res.json.bind(res);
    res.json = (data) => {
      if (res.statusCode >= 200 && res.statusCode < 300) idem.done.run(res.statusCode, JSON.stringify(data), uid, key);
      else idem.drop.run(uid, key);
      return json(data);
    };
    res.on('close', () => idem.drop.run(uid, key));
    next();
  });

  // The day a save was made on the phone. A visit saved offline yesterday and sent today
  // counts as yesterday's, and its follow-up date is checked against yesterday. Up to 7 days back.
  function savedOn(req) {
    const t = U.today();
    const s = req.get('X-Saved-On');
    return U.isDate(s) && s <= t && s >= U.addDays(t, -7) ? s : t;
  }

  // ---------- prepared statements ----------
  const q = {
    userByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    leadById: db.prepare(
      `SELECT ${LEAD_COLS}, ${LAST_COMMENT} FROM leads l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`
    ),
    interactions: db.prepare(`
      SELECT i.*, u.name AS user_name FROM interactions i JOIN users u ON u.id = i.user_id
      WHERE i.lead_id = ? ORDER BY i.date DESC, i.id DESC`),
    insertInteraction: db.prepare(`
      INSERT INTO interactions (lead_id, user_id, kind, date, met_with, met_name, comment, status_after,
        status_from, next_followup_date, next_followup_time, next_followup_type, next_followup_note,
        quote_amount, lost_reason, latitude, longitude, demo, interest, created_at)
      VALUES (@lead_id, @user_id, @kind, @date, @met_with, @met_name, @comment, @status_after,
        @status_from, @next_followup_date, @next_followup_time, @next_followup_type, @next_followup_note,
        @quote_amount, @lost_reason, @latitude, @longitude, @demo, @interest, @created_at)`),
  };

  const audit = createAudit(db);
  const history = registerHistory(api, { db, q, audit });
  const backups = createBackups({ db, dbFile: db.name, audit, env, dir: backupDir });
  app.locals.backups = backups;

  // ---------- access scope ----------
  // Salespeople only ever see their own leads. The admin sees everyone's,
  // optionally narrowed to one salesperson with ?owner=<id>.
  function ownerFilter(req) {
    if (req.user.role !== 'admin') return req.user.id;
    const o = Number(req.query.owner);
    return Number.isInteger(o) && o > 0 ? o : null;
  }

  function leadScope(req) {
    const owner = ownerFilter(req);
    return owner ? { sql: 'l.owner_id = ?', params: [owner] } : { sql: '1 = 1', params: [] };
  }

  function getLeadOr404(req, id) {
    const lead = q.leadById.get(Number(id));
    if (!lead || (req.user.role !== 'admin' && lead.owner_id !== req.user.id)) {
      // Same answer for "doesn't exist" and "not yours", so ids can't be probed.
      throw new HttpError(404, 'Lead not found.');
    }
    return lead;
  }

  // ---------- input parsing ----------
  function num(v, min, max) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, 'Invalid location.');
    return n;
  }

  function phone(v, label) {
    const p = U.normalizePhone(v);
    if (!U.validPhone(p)) throw new HttpError(400, `${label} doesn't look like a phone number.`);
    return p;
  }

  const clean = (s) => (s ? s.replace(/\s+/g, ' ') : s);

  // Reuse the spelling already in use ("powai " -> "Powai") so area reports group correctly.
  function snapPlace(changes) {
    if (changes.city) {
      const c = db.prepare('SELECT city FROM leads WHERE city = ? COLLATE NOCASE LIMIT 1').get(changes.city);
      const u = db.prepare('SELECT city FROM users WHERE city = ? COLLATE NOCASE LIMIT 1').get(changes.city);
      changes.city = (u && u.city) || (c && c.city) || changes.city;
    }
    if (changes.area) {
      const a = db
        .prepare('SELECT area FROM leads WHERE area = ? COLLATE NOCASE AND (city = ? COLLATE NOCASE OR ? IS NULL) LIMIT 1')
        .get(changes.area, changes.city || null, changes.city || null);
      if (a) changes.area = a.area;
    }
    if (changes.sub_area && changes.area) {
      const sa = db
        .prepare('SELECT sub_area FROM leads WHERE sub_area = ? COLLATE NOCASE AND area = ? COLLATE NOCASE LIMIT 1')
        .get(changes.sub_area, changes.area);
      if (sa) changes.sub_area = sa.sub_area;
    }
    return changes;
  }

  /*
   * The cities the team works in, fixed by the admin on Team. Saved in settings once the admin
   * edits the list (an existing install starts with the cities already in use). Until then any
   * city is accepted, as before.
   */
  const citiesInUse = () =>
    db
      .prepare(
        `SELECT city AS v FROM (SELECT city FROM users WHERE city IS NOT NULL
         UNION ALL SELECT city FROM leads WHERE city IS NOT NULL)
         GROUP BY city COLLATE NOCASE ORDER BY COUNT(*) DESC, city`
      )
      .all()
      .map((r) => r.v);
  function savedCities() {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'cities'").get();
    return row ? JSON.parse(row.value) : null;
  }
  function saveCities(list) {
    db.prepare(
      "INSERT INTO settings (key, value) VALUES ('cities', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(JSON.stringify(list));
  }
  if (!savedCities() && citiesInUse().length) saveCities(citiesInUse());
  // A city chosen by hand must be on the list; returns it spelled as on the list.
  function listedCity(name) {
    const list = savedCities();
    if (!name || !list) return name;
    const hit = list.find((c) => c.toLowerCase() === String(name).trim().toLowerCase());
    if (!hit) throw new HttpError(400, `${name} is not on the city list. Add it on Team, under Cities, first.`);
    return hit;
  }

  // A salesperson works in the city the admin gave them; their leads always use it.
  function cityFor(req, ownerId, requested) {
    if (req.user.role !== 'admin' && req.user.city) return req.user.city;
    if (requested) return requested;
    const owner = q.userById.get(ownerId);
    return (owner && owner.city) || null;
  }

  function parseLead(body, { partial }) {
    const out = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
    const set = (k, fn) => {
      if (!partial || has(k)) out[k] = fn(body[k]);
    };
    set('business_name', (v) => str(v, 150));
    set('business_type', (v) => str(v, 80));
    set('outlets', (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 9999) throw new HttpError(400, 'Number of outlets must be a whole number.');
      return n;
    });
    set('status', (v) => {
      const s = v == null || v === '' ? 'interested' : U.stageKey(String(v));
      if (!STATUSES.includes(s)) throw new HttpError(400, 'Unknown status.');
      return s;
    });
    set('city', (v) => clean(str(v, 80)));
    set('area', (v) => clean(str(v, 120)));
    set('sub_area', (v) => clean(str(v, 150)));
    set('address', (v) => str(v, 300));
    set('latitude', (v) => num(v, -90, 90));
    set('longitude', (v) => num(v, -180, 180));
    set('owner_name', (v) => str(v, 100));
    set('owner_mobile', (v) => phone(v, 'Owner mobile'));
    set('manager_name', (v) => str(v, 100));
    set('manager_mobile', (v) => phone(v, 'Manager mobile'));
    set('staff_name', (v) => str(v, 100));
    set('staff_mobile', (v) => phone(v, 'Staff mobile'));
    set('business_mobile', (v) => phone(v, 'Business number'));
    set('quote_amount', amount);
    set('lost_reason', (v) => clean(str(v, 200)));
    if (!partial || has('business_name')) {
      if (!out.business_name) throw new HttpError(400, 'Business name is required.');
    }
    return out;
  }

  function amount(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(/[₹,\s]/g, ''));
    if (!Number.isInteger(n) || n < 1 || n > MAX_AMOUNT) {
      throw new HttpError(400, 'Amount must be whole rupees, like 45000.');
    }
    return n;
  }

  // Each stage needs its own detail: a price once a quotation is out, the agreed amount at Setup,
  // the final amount once Converted, a reason when they say no.
  // `lead` holds what is already saved, so an amount entered earlier still counts.
  const AMOUNT_NEEDED = {
    quotation_sent: 'Enter the quotation amount.',
    converted: 'Enter the agreed amount.',
    onboarded: 'Enter the final amount.',
  };
  function checkStage(status, fields, lead = {}) {
    if (AMOUNT_NEEDED[status] && !(fields.quote_amount || lead.quote_amount)) {
      throw new HttpError(400, AMOUNT_NEEDED[status]);
    }
    if (status === 'not_interested' && !(fields.lost_reason || lead.lost_reason)) {
      throw new HttpError(400, 'Choose why they are not interested.');
    }
  }

  function parseFollowup(body, today) {
    const date = body.next_followup_date || null;
    if (!date) {
      return { next_followup_date: null, next_followup_time: null, next_followup_type: null, next_followup_note: null };
    }
    if (!U.isDate(date)) throw new HttpError(400, 'Next follow-up date is not a valid date.');
    if (date < today) throw new HttpError(400, 'Next follow-up date is in the past.');
    const type = body.next_followup_type || 'visit';
    if (!FOLLOWUP_TYPES.includes(type)) throw new HttpError(400, 'Follow-up must be a visit or a call.');
    const time = body.next_followup_time || null;
    if (time && !TIME_RE.test(time)) throw new HttpError(400, 'Follow-up time is not a valid time.');
    return {
      next_followup_date: date,
      next_followup_time: time,
      next_followup_type: type,
      next_followup_note: str(body.next_followup_note, 300),
    };
  }

  /*
   * A Hot lead is followed up while it is still Hot, a Warm one while it is still Warm; Cold has no
   * limit. `l` has the stage and what the customer said (interest, interest_date).
   */
  function checkWindow(l, date, today, { reschedule = false } = {}) {
    const end = U.badgeEnds(l, today);
    if (!end || !date || date <= end) return;
    const hot = U.temperature(l, today) === 'hot';
    const other = hot ? 'Interested' : 'Maybe later';
    throw new HttpError(
      400,
      `A ${hot ? 'Hot' : 'Warm'} lead needs a follow-up by ${U.prettyDate(end)}. Pick a nearer date, or ` +
        (reschedule ? `change what they said to ${other}.` : `choose ${other}.`)
    );
  }

  /*
   * A visit or call on a lead that stays open: what the customer said is required before Setup, and
   * every open lead needs its next date (the setup date and time at Setup). Not for an old record
   * being filled in, which changes nothing on the lead.
   */
  function checkNextStep(lead, it, today) {
    if (it.kind === 'note') return;
    const status = it.status_after || lead.status;
    if (!U.TEMP_STAGES.includes(status)) it.interest = null;
    else if (!it.interest) throw new HttpError(400, 'Choose what the customer said: Ready to buy, Interested, Still deciding or Maybe later.');
    if (DONE_STATUSES.includes(status)) return;
    if (status === 'converted') {
      if (!it.next_followup_date) throw new HttpError(400, 'Pick the setup date.');
      if (!it.next_followup_time) throw new HttpError(400, 'Pick the setup time.');
      return;
    }
    if (!it.next_followup_date) throw new HttpError(400, 'Pick the next follow-up date.');
    checkWindow({ status, interest: it.interest, interest_date: it.date }, it.next_followup_date, today);
  }

  // Old records can be typed in with their real dates, up to 3 years back.
  const EARLIEST_VISIT_DAYS = 3 * 366;

  /*
   * A visit or call dated before the lead's last one is an old record being filled in. It goes into
   * the history on its date, but the stage, the next follow-up and the quotation stay as the newer
   * visit left them. Returns the visit with those parts taken out.
   */
  function olderVisit(lead, it) {
    if (it.kind === 'note' || !lead.last_contact_date || it.date >= lead.last_contact_date) return null;
    return {
      ...it,
      status_after: null,
      quote_amount: null,
      lost_reason: null,
      next_followup_date: null,
      next_followup_time: null,
      next_followup_type: null,
      next_followup_note: null,
    };
  }

  function parseInteraction(body, today, { firstVisit = false } = {}) {
    const kind = body.kind || 'visit';
    if (!['visit', 'call'].includes(kind)) throw new HttpError(400, 'Log a visit or a call.');
    const date = body.date || today;
    if (!U.isDate(date)) throw new HttpError(400, 'Visit date is not a valid date.');
    if (date > today) throw new HttpError(400, "You can't log a visit in the future.");
    if (date < U.addDays(today, -EARLIEST_VISIT_DAYS)) {
      throw new HttpError(400, 'That visit date is more than 3 years ago. Check the year.');
    }
    const met_with = body.met_with || null;
    if (met_with && !MET_WITH.includes(met_with)) throw new HttpError(400, 'Unknown contact person.');
    const demo = body.demo || null;
    if (demo && !DEMO.includes(demo)) throw new HttpError(400, 'Demo is either done or not done.');
    // The first visit, when the lead is added, says whether a demo was given. Later visits may skip it.
    if (firstVisit && kind === 'visit' && !demo) throw new HttpError(400, 'Choose Demo done or Demo not done for this visit.');
    const comment = str(body.comment, 2000);
    if (!comment) throw new HttpError(400, 'Write what they said.');
    let status_after = null;
    if (body.status) {
      status_after = U.stageKey(body.status);
      if (!STATUSES.includes(status_after)) throw new HttpError(400, 'Unknown status.');
    }
    const fu = parseFollowup(body, today);
    const lost_reason = status_after === 'not_interested' ? clean(str(body.lost_reason, 200)) : null;
    const interest = body.interest || null;
    if (interest && !U.INTEREST.includes(interest)) throw new HttpError(400, 'Choose what the customer said.');
    return {
      kind,
      interest,
      date,
      met_with,
      met_name: str(body.met_name, 100),
      demo,
      comment,
      status_after,
      quote_amount: amount(body.quote_amount),
      lost_reason,
      ...fu,
      latitude: num(body.latitude, -90, 90),
      longitude: num(body.longitude, -180, 180),
    };
  }

  function recordInteraction(lead, userId, it) {
    const old = olderVisit(lead, it);
    if (old) {
      q.insertInteraction.run({
        interest: null,
        lead_id: lead.id,
        user_id: userId,
        created_at: U.nowIso(),
        ...old,
        status_from: lead.status,
      });
      db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(U.nowIso(), lead.id);
      return;
    }
    q.insertInteraction.run({
      quote_amount: null,
      lost_reason: null,
      demo: null,
      interest: null,
      lead_id: lead.id,
      user_id: userId,
      created_at: U.nowIso(),
      ...it,
      status_from: lead.status,
    });
    const moved = it.status_after && it.status_after !== lead.status;
    const stageSince = moved ? it.date : lead.stage_since || lead.created_date;
    const lastContact =
      it.kind === 'note' || (lead.last_contact_date && lead.last_contact_date > it.date)
        ? lead.last_contact_date
        : it.date;
    // The reason only describes a lead that is currently "not interested"; reviving it clears it.
    const lostReason =
      it.status_after === 'not_interested' ? it.lost_reason || lead.lost_reason : it.status_after ? null : lead.lost_reason;
    // A new answer from the customer restarts the Hot / Warm / Cold clock.
    const interest = it.interest || lead.interest || null;
    const interestDate = it.interest ? it.date : lead.interest_date || null;
    db.prepare(
      `UPDATE leads SET next_followup_date = ?, next_followup_time = ?, next_followup_type = ?,
        next_followup_note = ?, last_contact_date = ?, status = COALESCE(?, status), stage_since = ?,
        quote_amount = COALESCE(?, quote_amount), lost_reason = ?, interest = ?, interest_date = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      it.next_followup_date,
      it.next_followup_time,
      it.next_followup_type,
      it.next_followup_note,
      lastContact,
      it.status_after,
      stageSince,
      it.quote_amount ?? null,
      lostReason ?? null,
      interest,
      interestDate,
      U.nowIso(),
      lead.id
    );
  }

  function requireOnePhone(lead) {
    if (!PHONE_FIELDS.some((f) => lead[f])) throw new HttpError(400, 'Add at least one phone number.');
  }

  function activeUserOr400(id) {
    const u = q.userById.get(Number(id));
    if (!u || !u.active) throw new HttpError(400, 'Choose an active team member.');
    return u;
  }

  const publicUser = (u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    mobile: u.mobile,
    role: u.role,
    city: u.city || null,
    active: !!u.active,
    has_pin: !!u.pin_hash,
    pin_locked: !!(u.pin_locked_until && u.pin_locked_until > U.nowIso()),
    created_at: u.created_at,
  });

  // Salespeople have no password; this marker never matches one.
  const NO_PASSWORD = 'pin-only';

  // A salesperson logs in with this number, so it must be a real mobile and nobody else's.
  function loginMobile(v, exceptId) {
    const m = phone(v, 'Mobile');
    const key = U.phoneKey(m);
    if (!key || key.length !== 10 || (U.COUNTRY_CODE === '91' && !/^[6-9]/.test(key))) {
      throw new HttpError(400, 'Enter their 10-digit mobile number. They log in with it.');
    }
    const clash = db
      .prepare('SELECT id, name, mobile FROM users WHERE mobile IS NOT NULL AND id != ?')
      .all(exceptId || 0)
      .find((u) => U.phoneKey(u.mobile) === key);
    if (clash) throw new HttpError(400, `${clash.name} already uses this mobile number.`);
    return m;
  }

  // Salespeople, and admins who set up a PIN themselves, log in with their mobile number.
  function userByLoginMobile(key) {
    return db
      .prepare('SELECT * FROM users WHERE mobile IS NOT NULL')
      .all()
      .find((u) => U.phoneKey(u.mobile) === key);
  }

  // Salespeople don't type a username; make one from their name for exports and logs.
  function autoUsername(name) {
    const words = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, '').split(/\s+/).filter(Boolean);
    let base = words[0] || '';
    if (base.length < 3) base = words.join('.');
    if (base.length < 3) base = 'sales';
    base = base.slice(0, 30);
    for (let n = 1; ; n++) {
      const u = n === 1 ? base : `${base}${n}`;
      if (!q.userByUsername.get(u)) return u;
    }
  }

  const lockedError = (until, role) => {
    const min = Math.max(1, Math.ceil((new Date(until) - Date.now()) / 60000));
    const wait = min < 90 ? `${min} minute${min === 1 ? '' : 's'}` : `${Math.ceil(min / 60)} hours`;
    const or = role === 'admin' ? 'log in with your username and password' : 'ask your admin to reset your PIN';
    return new HttpError(429, `Too many wrong PINs. Try again in ${wait}, or ${or}.`);
  };
  // So a wrong username or number takes as long to check as a wrong password or PIN.
  let dummyHash = null;
  const dummy = async () => (dummyHash = dummyHash || (await hashPassword('no-such-user')));

  /**
   * Checks a salesperson's PIN against their lock. Every try is counted before the slow check,
   * so tries sent all at once can't slip past. Five wrong in a row lock the account; each lock in
   * a row lasts twice as long (15 min, 30, 1 h ... up to a day). Returns true for the right PIN.
   */
  async function tryPin(user, pin) {
    if (user.pin_locked_until && user.pin_locked_until > U.nowIso()) throw lockedError(user.pin_locked_until, user.role);
    const tries = db.prepare('UPDATE users SET pin_fails = pin_fails + 1 WHERE id = ? RETURNING pin_fails').get(user.id).pin_fails;
    const lock = () => {
      const cur = db.prepare('SELECT pin_locks, pin_locked_until FROM users WHERE id = ?').get(user.id);
      // Another try already locked it: don't lock twice for one burst.
      if (cur.pin_locked_until && cur.pin_locked_until > U.nowIso()) return lockedError(cur.pin_locked_until, user.role);
      const until = new Date(Date.now() + pinLockMinutes(cur.pin_locks) * 60000).toISOString();
      db.prepare('UPDATE users SET pin_fails = 0, pin_locks = pin_locks + 1, pin_locked_until = ? WHERE id = ?').run(until, user.id);
      const mins = pinLockMinutes(cur.pin_locks);
      audit(null, 'login.locked', `${user.name}'s login locked for ${mins < 90 ? mins + ' minutes' : mins / 60 + ' hours'} after ${PIN_TRIES} wrong PINs`, { subject: user.id });
      return lockedError(until, user.role);
    };
    if (tries > PIN_TRIES) throw lock();
    if (!(await verifyPin(pin, user.pin_hash, pinKey))) {
      if (tries >= PIN_TRIES) throw lock();
      return false;
    }
    db.prepare('UPDATE users SET pin_fails = 0, pin_locks = 0, pin_locked_until = NULL WHERE id = ?').run(user.id);
    // PINs set before the PIN key existed are re-hashed with it.
    if (!isPepperedPin(user.pin_hash)) {
      db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(await hashPin(pin, pinKey), user.id);
    }
    return true;
  }

  async function pinLogin(req, res, body) {
    const key = U.phoneKey(U.normalizePhone(body.mobile));
    const pin = String(body.pin || '').slice(0, 20);
    if (!key || !pin) throw new HttpError(400, 'Enter your mobile number and PIN.');
    limiter.hit(req, `pin:${key}`);
    const user = userByLoginMobile(key);
    if (!user || !user.active || !user.pin_hash) {
      let ghost;
      try {
        ghost = ghostPins.hit(req, key);
      } catch (err) {
        throw err.until ? lockedError(new Date(err.until).toISOString()) : err;
      }
      await verifyPassword(pin, await dummy());
      if (ghost.count >= PIN_TRIES) throw lockedError(new Date(ghost.until).toISOString());
      throw new HttpError(401, 'Wrong mobile number or PIN.');
    }
    if (!(await tryPin(user, pin))) throw new HttpError(401, 'Wrong mobile number or PIN.');
    limiter.clear(req, `pin:${key}`);
    auth.startSession(req, res, user.id);
    audit(user.id, 'login', 'Logged in', { subject: user.id });
    res.json({ user: publicUser(q.userById.get(user.id)) });
  }

  // =========================================================
  // Auth
  // =========================================================
  api.post('/login', async (req, res) => {
    if (req.body?.mobile !== undefined) return pinLogin(req, res, req.body);
    const username = String(req.body?.username || '').trim().slice(0, 64);
    const password = String(req.body?.password || '').slice(0, 200);
    // Counted before the slow check, so guesses sent all at once can't slip past the limit.
    limiter.hit(req, username);
    const user = q.userByUsername.get(username);
    const usable = !!(user && user.active && String(user.password_hash).startsWith('scrypt$'));
    const match = await verifyPassword(password, usable ? user.password_hash : await dummy());
    if (!usable || !match) throw new HttpError(401, 'Wrong username or password.');
    limiter.clear(req, username);
    if (user.role !== 'admin') {
      throw new HttpError(403, 'Salespeople log in with their mobile number and PIN. Ask your admin for your PIN.');
    }
    auth.startSession(req, res, user.id);
    audit(user.id, 'login', 'Logged in', { subject: user.id });
    res.json({ user: publicUser(user) });
  });

  api.post('/logout', (req, res) => {
    auth.endSession(req, res);
    res.json({ ok: true });
  });

  // For the host's health check: answers only when the database can be read. Says nothing else.
  api.get('/health', (req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ ok: true });
  });

  api.get('/me', requireUser, (req, res) => {
    res.json({
      user: req.user,
      config: { today: U.today(), timezone: U.TZ, country_code: U.COUNTRY_CODE },
    });
  });

  api.post('/me/password', requireUser, async (req, res) => {
    const { current, next } = req.body || {};
    const user = q.userById.get(req.user.id);
    if (user.role !== 'admin') throw new HttpError(400, 'You log in with a PIN. Change it under Change PIN.');
    // Someone holding an unlocked phone gets a few guesses, not unlimited ones.
    limiter.hit(req, `me:${user.id}`);
    if (!(await verifyPassword(String(current || '').slice(0, 200), user.password_hash))) {
      throw new HttpError(400, 'Current password is wrong.');
    }
    limiter.clear(req, `me:${user.id}`);
    checkPasswordStrength(next);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(next), user.id);
    audit(user.id, 'user.password', 'Changed their password', { subject: user.id });
    // Sign out other devices.
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    auth.startSession(req, res, user.id);
    res.json({ ok: true });
  });

  api.post('/me/pin', requireUser, async (req, res) => {
    const { current, next } = req.body || {};
    const user = q.userById.get(req.user.id);
    if (user.role !== 'sales') throw new HttpError(400, 'Admins log in with a password. Change it under Change password.');
    // Wrong current PINs count toward the same lock as wrong PINs at login.
    if (!user.pin_hash || !(await tryPin(user, String(current || '').slice(0, 20)))) {
      throw new HttpError(400, 'Current PIN is wrong.');
    }
    checkPin(next, user.mobile);
    if (next === current) throw new HttpError(400, 'Pick a PIN different from the current one.');
    db.prepare('UPDATE users SET pin_hash = ?, pin_fails = 0, pin_locks = 0, pin_locked_until = NULL WHERE id = ?').run(
      await hashPin(next, pinKey),
      user.id
    );
    audit(user.id, 'user.pin', 'Changed their PIN', { subject: user.id });
    // Sign out other devices.
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    auth.startSession(req, res, user.id);
    res.json({ ok: true });
  });

  /*
   * An admin's own quick login: their mobile number and a 6-digit PIN, set by the admin alone.
   * The username and password keep working, so a locked or forgotten PIN never locks them out.
   * Needs the current password, except for the first set-up in the minutes after logging in.
   */
  const FRESH_LOGIN_MS = 15 * 60 * 1000;
  api.post('/me/pin-login', requireUser, async (req, res) => {
    const b = req.body || {};
    const user = q.userById.get(req.user.id);
    if (user.role !== 'admin') throw new HttpError(400, 'Change your PIN under Change PIN.');
    const fresh = Date.now() - new Date(req.sessionStarted || 0) < FRESH_LOGIN_MS;
    if (b.password || !(fresh && !user.pin_hash)) {
      if (!b.password) throw new HttpError(400, 'Enter your current password.');
      // Someone holding an unlocked phone gets a few guesses, not unlimited ones.
      limiter.hit(req, `me:${user.id}`);
      if (!(await verifyPassword(String(b.password).slice(0, 200), user.password_hash))) {
        throw new HttpError(400, 'Current password is wrong.');
      }
      limiter.clear(req, `me:${user.id}`);
    }
    const mobile = loginMobile(b.mobile, user.id);
    checkPin(b.pin, mobile);
    db.prepare(
      'UPDATE users SET mobile = ?, pin_hash = ?, pin_fails = 0, pin_locks = 0, pin_locked_until = NULL WHERE id = ?'
    ).run(mobile, await hashPin(b.pin, pinKey), user.id);
    const what = user.pin_hash ? 'Changed their mobile and PIN login' : 'Set up mobile and PIN login';
    audit(user.id, 'user.pin', what, { subject: user.id });
    // A changed PIN signs out other devices; adding one for the first time changes no existing login.
    if (user.pin_hash) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      auth.startSession(req, res, user.id);
    }
    res.json({ user: publicUser(q.userById.get(user.id)) });
  });

  // An admin turns their PIN login off; the username and password stay.
  api.delete('/me/pin-login', requireUser, async (req, res) => {
    const user = q.userById.get(req.user.id);
    if (user.role !== 'admin') throw new HttpError(400, 'Only an admin can turn off PIN login.');
    if (user.pin_hash) {
      db.prepare('UPDATE users SET pin_hash = NULL, pin_fails = 0, pin_locks = 0, pin_locked_until = NULL WHERE id = ?').run(user.id);
      audit(user.id, 'user.pin', 'Turned off mobile and PIN login', { subject: user.id });
    }
    res.json({ user: publicUser(q.userById.get(user.id)) });
  });

  // =========================================================
  // Meta: dropdown values
  // =========================================================
  api.get('/meta', requireUser, (req, res) => {
    const isAdmin = req.user.role === 'admin';
    const myCity = req.user.city || null;
    // Place names (not leads) are shared across the city so everyone spells areas the same way.
    const cityCond = !isAdmin && myCity ? 'AND city = ? COLLATE NOCASE' : '';
    const cityParams = !isAdmin && myCity ? [myCity] : [];
    const areas = db
      .prepare(
        `SELECT city, area, COUNT(*) AS n FROM leads WHERE area IS NOT NULL ${cityCond}
         GROUP BY city COLLATE NOCASE, area COLLATE NOCASE ORDER BY n DESC LIMIT 500`
      )
      .all(...cityParams);
    const subAreas = db
      .prepare(
        `SELECT city, area, sub_area, COUNT(*) AS n FROM leads WHERE sub_area IS NOT NULL ${cityCond}
         GROUP BY city COLLATE NOCASE, area COLLATE NOCASE, sub_area COLLATE NOCASE ORDER BY n DESC LIMIT 1000`
      )
      .all(...cityParams);
    const scope = leadScope(req);
    const customTypes = db
      .prepare(`SELECT DISTINCT business_type AS v FROM leads l WHERE business_type IS NOT NULL AND ${scope.sql}`)
      .all(...scope.params)
      .map((r) => r.v)
      .filter((t) => !BUSINESS_TYPES.includes(t));
    const cities = isAdmin
      ? savedCities() || citiesInUse()
      : [...new Set([myCity, ...db.prepare(`SELECT DISTINCT city AS v FROM leads l WHERE city IS NOT NULL AND ${scope.sql}`).all(...scope.params).map((r) => r.v)].filter(Boolean))];
    const last = db
      .prepare('SELECT city, area FROM leads WHERE created_by = ? AND area IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(req.user.id);
    const out = {
      statuses: STATUSES,
      business_types: BUSINESS_TYPES,
      other_types: customTypes,
      lost_reasons: LOST_REASONS,
      cities,
      areas,
      sub_areas: subAreas,
      me: { city: myCity, last_city: last ? last.city : null, last_area: last ? last.area : null },
    };
    if (isAdmin) {
      out.users = db
        .prepare('SELECT id, name, role, city, active FROM users ORDER BY active DESC, name COLLATE NOCASE')
        .all()
        .map((u) => ({ ...u, active: !!u.active }));
    }
    res.json(out);
  });

  // The admin fixes the list of cities. A city an active salesperson works in can't be taken off.
  api.put('/cities', requireAdmin, (req, res) => {
    const raw = Array.isArray(req.body?.cities) ? req.body.cities : null;
    if (!raw) throw new HttpError(400, 'Send the list of cities.');
    const list = [];
    for (const c of raw) {
      const name = clean(str(c, 80));
      if (name && !list.some((x) => x.toLowerCase() === name.toLowerCase())) list.push(name);
    }
    if (list.length > 100) throw new HttpError(400, 'Keep the list to 100 cities.');
    const before = savedCities() || citiesInUse();
    const lc = (x) => x.toLowerCase();
    const removed = before.filter((c) => !list.some((x) => lc(x) === lc(c)));
    for (const c of removed) {
      const who = db
        .prepare("SELECT name FROM users WHERE active = 1 AND role = 'sales' AND city = ? COLLATE NOCASE ORDER BY name")
        .all(c)
        .map((u) => u.name);
      if (who.length) throw new HttpError(400, `${who.join(', ')} ${who.length === 1 ? 'works' : 'work'} in ${c}. Give them another city first.`);
    }
    const added = list.filter((c) => !before.some((x) => lc(x) === lc(c)));
    saveCities(list);
    const said = [added.length ? `added ${added.join(', ')}` : '', removed.length ? `removed ${removed.join(', ')}` : ''].filter(Boolean);
    if (said.length) audit(req.user.id, 'cities', `Changed the city list: ${said.join('; ')}`);
    res.json({ cities: list });
  });

  // =========================================================
  // Leads
  // =========================================================
  api.get('/leads', requireUser, (req, res) => {
    const today = U.today();
    const scope = leadScope(req);
    const where = [scope.sql];
    const params = [...scope.params];

    const search = String(req.query.q || '').trim();
    if (search) {
      const like = `%${search.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      const fields = ['business_name', 'owner_name', 'manager_name', 'staff_name', 'city', 'area', 'sub_area', 'business_type'];
      const conds = fields.map((f) => `l.${f} LIKE ? ESCAPE '\\'`);
      params.push(...fields.map(() => like));
      const digits = search.replace(/\D/g, '');
      if (digits.length >= 4) {
        for (const f of PHONE_FIELDS) {
          conds.push(`l.${f} LIKE ?`);
          params.push(`%${digits}%`);
        }
      }
      where.push(`(${conds.join(' OR ')})`);
    }
    if (req.query.city) {
      where.push('l.city = ? COLLATE NOCASE');
      params.push(String(req.query.city));
    }
    if (req.query.area) {
      where.push('l.area = ? COLLATE NOCASE');
      params.push(String(req.query.area));
    }
    if (req.query.type) {
      where.push('l.business_type = ? COLLATE NOCASE');
      params.push(String(req.query.type));
    }
    const due = req.query.due;
    if (due === 'overdue') {
      where.push('l.next_followup_date < ?');
      params.push(today);
    } else if (due === 'today') {
      where.push('l.next_followup_date = ?');
      params.push(today);
    } else if (due === 'tomorrow') {
      where.push('l.next_followup_date = ?');
      params.push(U.addDays(today, 1));
    } else if (due === 'week') {
      where.push('l.next_followup_date BETWEEN ? AND ?');
      params.push(today, U.addDays(today, 6));
    } else if (due === 'none') {
      where.push('l.next_followup_date IS NULL');
    }

    // Hot / Warm / Cold, or 'none' for leads before Setup that nobody has rated yet.
    const tempSql = U.temperatureSql(today);
    const tempWhere = [];
    const temp = String(req.query.temp || '');
    if (TEMP_LABELS[temp]) tempWhere.push(`${tempSql} = '${temp}'`);
    else if (temp === 'none') tempWhere.push(`${tempSql} IS NULL AND l.status IN ('${U.TEMP_STAGES.join("', '")}')`);

    const stageWhere = [];
    const stageParams = [];
    const wanted = U.stageKey(req.query.status);
    if (STATUSES.includes(wanted)) {
      stageWhere.push('l.status = ?');
      stageParams.push(wanted);
    } else if (STAGE_GROUPS[req.query.status]) {
      const g = STAGE_GROUPS[req.query.status];
      stageWhere.push(`l.status IN (${g.map(() => '?').join(', ')})`);
      stageParams.push(...g);
    } else if (req.query.status === 'open') {
      stageWhere.push(`l.status NOT IN ('${DONE_STATUSES.join("', '")}')`);
    }

    // Counts for the stage tabs follow every filter except the stage itself; the Hot / Warm / Cold
    // counts, every filter except that one.
    const stageCounts = Object.fromEntries(STATUSES.map((st) => [st, 0]));
    for (const r of db
      .prepare(`SELECT l.status, COUNT(*) AS n FROM leads l WHERE ${[...where, ...tempWhere].join(' AND ')} GROUP BY l.status`)
      .all(...params)) {
      stageCounts[r.status] = r.n;
    }
    const tempCounts = { hot: 0, warm: 0, cold: 0, none: 0 };
    for (const r of db
      .prepare(
        `SELECT COALESCE(${tempSql}, 'none') AS t, COUNT(*) AS n FROM leads l
         WHERE ${[...where, ...stageWhere, `l.status IN ('${U.TEMP_STAGES.join("', '")}')`].join(' AND ')} GROUP BY 1`
      )
      .all(...params, ...stageParams)) {
      tempCounts[r.t] = r.n;
    }
    where.push(...tempWhere, ...stageWhere);
    params.push(...stageParams);

    const sorts = {
      recent: 'l.updated_at DESC',
      followup: `l.next_followup_date IS NULL, ${FOLLOWUP_ORDER}`,
      outlets: 'l.outlets IS NULL, l.outlets DESC, l.business_name COLLATE NOCASE',
      amount: 'l.quote_amount IS NULL, l.quote_amount DESC, l.business_name COLLATE NOCASE',
      stuck: `l.stage_since IS NULL, l.stage_since, l.business_name COLLATE NOCASE`,
      // Hottest first, as Home orders things: Setup, Hot, Warm, Cold, then the rest; the freshest
      // answer first within each.
      hot: `CASE WHEN l.status = 'converted' THEN 0 ELSE CASE ${tempSql} WHEN 'hot' THEN 1 WHEN 'warm' THEN 2 WHEN 'cold' THEN 3 ELSE 4 END END,
        l.interest_date DESC, l.next_followup_date IS NULL, ${FOLLOWUP_ORDER}`,
      name: 'l.business_name COLLATE NOCASE ASC',
      created: 'l.created_at DESC',
    };
    const order = sorts[req.query.sort] || sorts.recent;
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const base = `FROM leads l JOIN users u ON u.id = l.owner_id WHERE ${where.join(' AND ')}`;
    const total = db.prepare(`SELECT COUNT(*) AS n ${base}`).get(...params).n;
    const rows = db
      .prepare(`SELECT ${LEAD_COLS}, ${LAST_COMMENT} ${base} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    res.json({ total, leads: rows, today, stage_counts: stageCounts, temp_counts: tempCounts });
  });

  // Tells a salesperson if a number is already in the system. Details are only
  // shown for their own leads; for someone else's lead they just get a warning.
  api.get('/leads/duplicates', requireUser, (req, res) => {
    const keys = String(req.query.phones || '')
      .split(',')
      .map((p) => U.phoneKey(U.normalizePhone(p)))
      .filter(Boolean)
      .slice(0, 5);
    const exclude = Number(req.query.exclude) || 0;
    if (!keys.length) return res.json({ mine: [], others: 0 });
    const marks = keys.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT l.id, l.business_name, l.area, l.city, l.owner_id, u.name AS salesperson
         FROM leads l JOIN users u ON u.id = l.owner_id
         WHERE l.id != ? AND (
           ${PHONE_FIELDS.map((f) => `substr(replace(l.${f}, '+', ''), -10) IN (${marks})`).join(' OR ')})`
      )
      .all(exclude, ...PHONE_FIELDS.flatMap(() => keys));
    if (req.user.role === 'admin') return res.json({ mine: rows, others: 0 });
    const mine = rows.filter((r) => r.owner_id === req.user.id);
    res.json({
      mine: mine.map(({ id, business_name, area, city }) => ({ id, business_name, area, city })),
      others: rows.length - mine.length,
    });
  });

  api.post('/leads', requireUser, (req, res) => {
    const today = savedOn(req);
    const body = req.body || {};
    const lead = parseLead(body, { partial: false });
    requireOnePhone(lead);
    let ownerId = req.user.id;
    if (req.user.role === 'admin' && body.owner_id) ownerId = activeUserOr400(body.owner_id).id;
    lead.city = cityFor(req, ownerId, req.user.role === 'admin' ? listedCity(lead.city) : lead.city);
    snapPlace(lead);
    const visit = body.visit ? parseInteraction(body.visit, today, { firstVisit: true }) : null;
    if (visit) {
      checkStage(visit.status_after, visit, lead);
      checkNextStep(lead, visit, today);
    } else {
      checkStage(lead.status, lead);
    }
    if (lead.status !== 'not_interested') lead.lost_reason = null;
    // The admin typing in an old record: the lead is dated from that visit, not from today.
    const addedOn = req.user.role === 'admin' && visit && visit.date < today ? visit.date : today;

    const id = db.transaction(() => {
      const now = U.nowIso();
      const info = db
        .prepare(
          `INSERT INTO leads (id, owner_id, business_name, business_type, outlets, status, city, area,
            sub_area, address, latitude, longitude, owner_name, owner_mobile, manager_name,
            manager_mobile, staff_name, staff_mobile, business_mobile, quote_amount, lost_reason,
            stage_since, created_by, created_date, created_at, updated_at)
           VALUES (${NEXT_LEAD_ID}, @owner_id, @business_name, @business_type, @outlets, @status, @city, @area,
            @sub_area, @address, @latitude, @longitude, @owner_name, @owner_mobile, @manager_name,
            @manager_mobile, @staff_name, @staff_mobile, @business_mobile, @quote_amount, @lost_reason,
            @created_date, @created_by, @created_date, @now, @now)`
        )
        .run({ ...lead, owner_id: ownerId, created_by: req.user.id, created_date: addedOn, now });
      const newLead = q.leadById.get(info.lastInsertRowid);
      if (visit) recordInteraction(newLead, req.user.id, visit);
      const forWhom = ownerId !== req.user.id ? ` for ${newLead.salesperson}` : '';
      audit(req.user.id, 'lead.add', `Added ${newLead.business_name}${forWhom}`, { lead: newLead.id });
      return newLead.id;
    })();
    res.status(201).json({ lead: q.leadById.get(id) });
  });

  api.get('/leads/:id', requireUser, (req, res) => {
    const lead = getLeadOr404(req, req.params.id);
    const out = { lead, interactions: q.interactions.all(lead.id), today: U.today() };
    if (req.user.role === 'admin') out.changes = history.leadChanges(lead.id);
    res.json(out);
  });

  api.patch('/leads/:id', requireUser, (req, res) => {
    const lead = getLeadOr404(req, req.params.id);
    const body = req.body || {};
    const changes = parseLead(body, { partial: true });
    if (body.owner_id !== undefined) {
      if (req.user.role !== 'admin') throw new HttpError(403, 'Only the admin can reassign leads.');
      changes.owner_id = activeUserOr400(body.owner_id).id;
    }
    if (req.user.role !== 'admin' && req.user.city) delete changes.city;
    if (changes.city && String(changes.city).toLowerCase() !== String(lead.city || '').toLowerCase()) {
      changes.city = listedCity(changes.city);
    }
    if (changes.area && changes.city === undefined) changes.city = lead.city;
    snapPlace(changes);
    if (changes.city === lead.city && body.city === undefined) delete changes.city;
    if (changes.status === lead.status) delete changes.status;
    if (changes.status) {
      throw new HttpError(400, 'Use "Move stage" to change the stage, so the reason is kept in history.');
    }
    const status = lead.status;
    checkStage(status, { ...lead, ...changes });
    if (status !== 'not_interested' && (lead.lost_reason || changes.lost_reason)) changes.lost_reason = null;
    requireOnePhone({ ...lead, ...changes });
    const keys = Object.keys(changes);
    const { owner_id: newOwner, ...rest } = audit.diff(lead, changes);
    if (keys.length) {
      db.transaction(() => {
        db.prepare(
          `UPDATE leads SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = @updated_at WHERE id = @id`
        ).run({ ...changes, updated_at: U.nowIso(), id: lead.id });
        const name = changes.business_name || lead.business_name;
        if (Object.keys(rest).length) {
          audit(req.user.id, 'lead.edit', `Changed ${audit.fieldWords(rest)} on ${name}`, { lead: lead.id, details: rest });
        }
        if (newOwner) {
          const to = q.userById.get(changes.owner_id).name;
          audit(req.user.id, 'lead.reassign', `Moved ${name} from ${lead.salesperson} to ${to}`, {
            lead: lead.id,
            details: { salesperson: [lead.salesperson, to] },
          });
        }
      })();
    }
    res.json({ lead: q.leadById.get(lead.id) });
  });

  // Deleting keeps the lead and its history in the deleted list, so the admin can restore it.
  api.delete('/leads/:id', requireAdmin, (req, res) => {
    const lead = getLeadOr404(req, req.params.id);
    history.trashLead(lead, req.user);
    res.json({ ok: true });
  });

  function auditStage(req, lead, status) {
    if (!status || status === lead.status) return;
    audit(req.user.id, 'lead.stage', `Moved ${lead.business_name} from ${stageLabel(lead.status)} to ${stageLabel(status)}`, {
      lead: lead.id,
      details: { stage: [stageLabel(lead.status), stageLabel(status)] },
    });
  }

  api.post('/leads/:id/interactions', requireUser, (req, res) => {
    const today = savedOn(req);
    const lead = getLeadOr404(req, req.params.id);
    const parsed = parseInteraction(req.body || {}, today);
    // The form no longer asks for the name: it is the one saved on the lead for that person.
    if (parsed.met_with && !parsed.met_name) parsed.met_name = lead[`${parsed.met_with}_name`] || null;
    const old = olderVisit(lead, parsed);
    const it = old || parsed;
    checkStage(it.status_after, it, lead);
    if (!old) checkNextStep(lead, it, today);
    db.transaction(() => {
      recordInteraction(lead, req.user.id, it);
      auditStage(req, lead, it.status_after);
    })();
    res.status(201).json({ lead: q.leadById.get(lead.id), interactions: q.interactions.all(lead.id) });
  });

  // Move a lead to another stage without logging a visit. A short note is required so the
  // history says why. A follow-up sent with it replaces the lead's; otherwise finished stages clear
  // it and others keep it. Setup needs its date and time; any open stage needs a next date.
  api.post('/leads/:id/stage', requireUser, (req, res) => {
    const today = savedOn(req);
    const lead = getLeadOr404(req, req.params.id);
    const body = req.body || {};
    const status = U.stageKey(body.status);
    if (!STATUSES.includes(status)) throw new HttpError(400, 'Unknown status.');
    if (status === lead.status) throw new HttpError(400, `The stage is already ${STATUS_LABELS[status]}.`);
    const comment = str(body.comment, 2000);
    if (!comment) throw new HttpError(400, 'Add a short note on why it is moving.');
    const extra = {
      quote_amount: amount(body.quote_amount),
      lost_reason: status === 'not_interested' ? clean(str(body.lost_reason, 200)) : null,
    };
    checkStage(status, extra, lead);
    const done = DONE_STATUSES.includes(status);
    const given = body.next_followup_date ? parseFollowup(body, today) : null;
    const keep = done ? parseFollowup({}, today) : {
      next_followup_date: lead.next_followup_date,
      next_followup_time: lead.next_followup_time,
      next_followup_type: lead.next_followup_type,
      next_followup_note: lead.next_followup_note,
    };
    const fu = given || keep;
    if (status === 'converted') {
      if (!given) throw new HttpError(400, 'Pick the setup date.');
      if (!given.next_followup_time) throw new HttpError(400, 'Pick the setup time.');
    } else if (!done) {
      if (!fu.next_followup_date) throw new HttpError(400, 'Pick the next follow-up date.');
      if (given) checkWindow({ ...lead, status }, given.next_followup_date, today);
    }
    db.transaction(() => {
      auditStage(req, lead, status);
      recordInteraction(lead, req.user.id, {
        kind: 'note',
        date: today,
        met_with: null,
        met_name: null,
        comment,
        status_after: status,
        ...extra,
        ...fu,
        latitude: null,
        longitude: null,
      });
    })();
    res.json({ lead: q.leadById.get(lead.id), interactions: q.interactions.all(lead.id) });
  });

  // Move or clear the next follow-up without logging a visit. Kept in history as a note.
  // An open lead can't be left without one. A date past a Hot or Warm lead's window needs a cooler
  // answer: `interest` may step it down (Hot to Interested, Still deciding or Maybe later; Warm to
  // Maybe later).
  api.post('/leads/:id/followup', requireUser, (req, res) => {
    const today = savedOn(req);
    const lead = getLeadOr404(req, req.params.id);
    const body = req.body || {};
    const fu = parseFollowup(body, today);
    const reason = str(body.reason, 300);
    const open = !DONE_STATUSES.includes(lead.status);
    if (open && !fu.next_followup_date) {
      throw new HttpError(400, lead.status === 'converted' ? 'Pick the setup date.' : 'Pick the next follow-up date.');
    }
    if (lead.status === 'converted' && !fu.next_followup_time) throw new HttpError(400, 'Pick the setup time.');
    const temp = U.temperature(lead, today);
    let interest = null;
    if (body.interest) {
      const allowed = temp === 'hot' ? ['interested', 'deciding', 'maybe'] : temp === 'warm' ? ['maybe'] : [];
      if (!allowed.includes(body.interest)) throw new HttpError(400, 'That answer can only step a Hot or Warm lead down.');
      interest = body.interest;
    }
    if (open) {
      const now = interest ? { status: lead.status, interest, interest_date: today } : lead;
      checkWindow(now, fu.next_followup_date, today, { reschedule: true });
    }
    const when = (d, t) => U.prettyDate(d) + (t ? ` ${U.prettyTime(t)}` : '');
    const from = lead.next_followup_date ? `from ${when(lead.next_followup_date, lead.next_followup_time)} ` : '';
    const what = lead.status === 'converted' ? 'Setup' : 'Follow-up';
    const comment =
      (fu.next_followup_date
        ? `${from ? `${what} moved ${from}to` : `${what} set for`} ${when(fu.next_followup_date, fu.next_followup_time)}`
        : `${what} cancelled`) +
      (interest ? `. Now ${INTEREST_LABELS[interest]}` : '') +
      (reason ? `: ${reason}` : '');
    db.transaction(() =>
      recordInteraction(lead, req.user.id, {
        kind: 'note',
        date: today,
        met_with: null,
        met_name: null,
        comment,
        status_after: null,
        interest,
        ...fu,
        latitude: null,
        longitude: null,
      })
    )();
    res.json({ lead: q.leadById.get(lead.id), interactions: q.interactions.all(lead.id) });
  });

  // =========================================================
  // Dashboard & plan
  // =========================================================
  // Setups first, then Hot, then Warm, then the rest; by date and time within each.
  const rankSql = (today) =>
    `CASE WHEN l.status = 'converted' THEN 0 ELSE CASE ${U.temperatureSql(today)} WHEN 'hot' THEN 1 WHEN 'warm' THEN 2 ELSE 3 END END`;

  function followupList(scope, cond, params, today = U.today()) {
    return db
      .prepare(
        `SELECT ${LEAD_COLS}, ${LAST_COMMENT} FROM leads l JOIN users u ON u.id = l.owner_id
         WHERE ${scope.sql} AND ${cond}
         ORDER BY ${rankSql(today)}, ${FOLLOWUP_ORDER}`
      )
      .all(...scope.params, ...params);
  }

  function activityFor(userId, today) {
    const byUser = userId ? 'AND i.user_id = ?' : '';
    const uParams = userId ? [userId] : [];
    const count = (kind, from) =>
      db
        .prepare(`SELECT COUNT(*) AS n FROM interactions i WHERE i.kind = ? AND i.date >= ? AND i.date <= ? ${byUser}`)
        .get(kind, from, today, ...uParams).n;
    const newLeads = (from) =>
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM leads l WHERE l.created_date >= ? AND l.created_date <= ? AND l.import_id IS NULL ${
            userId ? 'AND l.created_by = ?' : ''
          }`
        )
        .get(from, today, ...uParams).n;
    const week = U.weekStart(today);
    const month = U.monthStart(today);
    return {
      today: { visits: count('visit', today), calls: count('call', today), new_leads: newLeads(today) },
      week: { visits: count('visit', week), calls: count('call', week), new_leads: newLeads(week) },
      month: { visits: count('visit', month), calls: count('call', month), new_leads: newLeads(month) },
    };
  }

  api.get('/dashboard', requireUser, (req, res) => {
    const today = U.today();
    const tomorrow = U.addDays(today, 1);
    const scope = leadScope(req);
    const owner = ownerFilter(req);

    // Overdue splits in two: recent ones to update, and "Lost touch" (due 30+ days ago, still before Setup).
    // (`cold` in the reply is that list, not Cold leads.)
    const coldSql = `l.next_followup_date < ? AND l.status IN ('${COLD_STAGES.join("', '")}')`;
    const coldBefore = U.addDays(today, -COLD_DAYS);
    const overdue = followupList(scope, `l.next_followup_date < ? AND NOT (${coldSql})`, [today, coldBefore], today);
    const cold = followupList(scope, coldSql, [coldBefore], today);
    // Open leads with no next step at all: nobody will be reminded about them.
    const noNextWhere = `${scope.sql} AND l.next_followup_date IS NULL AND l.status NOT IN ('${DONE_STATUSES.join("', '")}')`;
    const noNextCount = db.prepare(`SELECT COUNT(*) AS n FROM leads l WHERE ${noNextWhere}`).get(...scope.params).n;
    const noNext = db
      .prepare(
        `SELECT ${LEAD_COLS}, ${LAST_COMMENT} FROM leads l JOIN users u ON u.id = l.owner_id
         WHERE ${noNextWhere} ORDER BY l.status = 'converted' DESC, COALESCE(l.last_contact_date, l.created_date), l.id LIMIT 5`
      )
      .all(...scope.params);
    const dueToday = followupList(scope, 'l.next_followup_date = ?', [today], today);
    const dueTomorrow = followupList(scope, 'l.next_followup_date = ?', [tomorrow], today);
    const nextDays = db
      .prepare(
        `SELECT l.next_followup_date AS date, COUNT(*) AS n FROM leads l
         WHERE ${scope.sql} AND l.next_followup_date BETWEEN ? AND ?
         GROUP BY l.next_followup_date ORDER BY l.next_followup_date`
      )
      .all(...scope.params, U.addDays(today, 2), U.addDays(today, 7));
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS leads,
           SUM(l.status IN ${WON_SQL}) AS converted,
           SUM(l.status = 'interested') AS interested
         FROM leads l WHERE ${scope.sql}`
      )
      .get(...scope.params);

    const pipeline = Object.fromEntries(STATUSES.map((st) => [st, 0]));
    const pipelineValue = Object.fromEntries(STATUSES.map((st) => [st, 0]));
    for (const r of db
      .prepare(
        `SELECT l.status, COUNT(*) AS n, COALESCE(SUM(l.quote_amount), 0) AS value
         FROM leads l WHERE ${scope.sql} GROUP BY l.status`
      )
      .all(...scope.params)) {
      pipeline[r.status] = r.n;
      pipelineValue[r.status] = r.value;
    }
    const movesWeek = Object.fromEntries(STATUSES.map((st) => [st, 0]));
    for (const r of db
      .prepare(
        `SELECT ${U.stageSql('i.status_after')} AS status, COUNT(*) AS n FROM interactions i JOIN leads l ON l.id = i.lead_id
         WHERE ${scope.sql} AND i.date BETWEEN ? AND ? AND i.status_from IS NOT NULL
           AND i.status_after IS NOT NULL AND ${U.stageSql('i.status_after')} != ${U.stageSql('i.status_from')}
         GROUP BY 1`
      )
      .all(...scope.params, U.weekStart(today), today)) {
      movesWeek[r.status] = r.n;
    }
    const lostReasons = db
      .prepare(
        `SELECT COALESCE(l.lost_reason, 'No reason given') AS reason, COUNT(*) AS n FROM leads l
         WHERE ${scope.sql} AND l.status = 'not_interested'
         GROUP BY COALESCE(l.lost_reason, 'No reason given') COLLATE NOCASE ORDER BY n DESC, reason`
      )
      .all(...scope.params);

    const out = {
      today,
      tomorrow,
      pipeline,
      pipeline_value: pipelineValue,
      moves_week: movesWeek,
      lost_reasons: lostReasons,
      overdue,
      cold,
      cold_days: COLD_DAYS,
      no_next: noNext,
      no_next_count: noNextCount,
      due_today: dueToday,
      due_tomorrow: dueTomorrow,
      next_days: nextDays,
      activity: activityFor(owner, today),
      totals: {
        leads: totals.leads || 0,
        converted: totals.converted || 0,
        interested: totals.interested || 0,
      },
    };

    if (req.user.role === 'admin') {
      out.backup_warning = backups.status().warning;
      const week = U.weekStart(today);
      out.team = db
        .prepare(
          `SELECT u.id, u.name, u.role,
            (SELECT COUNT(*) FROM interactions i WHERE i.user_id = u.id AND i.kind = 'visit' AND i.date = @today) AS visits_today,
            (SELECT COUNT(*) FROM interactions i WHERE i.user_id = u.id AND i.kind = 'call' AND i.date = @today) AS calls_today,
            (SELECT COUNT(*) FROM leads l WHERE l.created_by = u.id AND l.created_date = @today AND l.import_id IS NULL) AS new_today,
            (SELECT COUNT(*) FROM interactions i WHERE i.user_id = u.id AND i.kind = 'visit' AND i.date >= @week AND i.date <= @today) AS visits_week,
            (SELECT COUNT(*) FROM leads l WHERE l.owner_id = u.id AND l.next_followup_date = @today) AS due_today,
            (SELECT COUNT(*) FROM leads l WHERE l.owner_id = u.id AND l.next_followup_date < @today) AS overdue,
            (SELECT COUNT(*) FROM leads l WHERE l.owner_id = u.id) AS leads,
            (SELECT COUNT(*) FROM leads l WHERE l.owner_id = u.id AND l.status IN ${WON_SQL}) AS converted
           FROM users u WHERE u.active = 1
           ORDER BY u.role = 'admin', u.name COLLATE NOCASE`
        )
        .all({ today, week });
    }
    res.json(out);
  });

  api.get('/plan', requireUser, (req, res) => {
    const today = U.today();
    const from = U.isDate(req.query.from) ? req.query.from : today;
    const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 62);
    const to = U.addDays(from, days - 1);
    const scope = leadScope(req);
    const items = followupList(scope, 'l.next_followup_date BETWEEN ? AND ?', [from, to], today);
    const overdue = from <= today ? followupList(scope, 'l.next_followup_date < ?', [today], today) : [];
    const byDate = [];
    for (let i = 0; i < days; i++) {
      const date = U.addDays(from, i);
      byDate.push({ date, items: items.filter((l) => l.next_followup_date === date) });
    }
    res.json({ today, from, to, overdue, days: byDate });
  });

  // =========================================================
  // Team (admin)
  // =========================================================
  api.get('/users', requireAdmin, (req, res) => {
    const users = db
      .prepare(
        `SELECT u.*, (SELECT COUNT(*) FROM leads l WHERE l.owner_id = u.id) AS lead_count
         FROM users u ORDER BY u.active DESC, u.role = 'admin' DESC, u.name COLLATE NOCASE`
      )
      .all();
    res.json({ users: users.map((u) => ({ ...publicUser(u), lead_count: u.lead_count })) });
  });

  // Salespeople: name, mobile, city and a PIN. Admins: name, username and password.
  api.post('/users', requireAdmin, async (req, res) => {
    const b = req.body || {};
    const name = str(b.name, 100);
    if (!name) throw new HttpError(400, 'Name is required.');
    const role = b.role === 'admin' ? 'admin' : 'sales';
    let username = str(b.username, 40);
    if (username || role === 'admin') {
      if (!username || !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
        throw new HttpError(400, 'Username: 3–40 letters, numbers, dots, dashes or underscores.');
      }
      if (q.userByUsername.get(username)) throw new HttpError(400, 'That username is taken.');
    }
    const city = snapPlace({ city: listedCity(clean(str(b.city, 80))) }).city;
    let mobile;
    let passwordHash;
    let pinHash = null;
    if (role === 'sales') {
      mobile = loginMobile(b.mobile);
      if (!city) throw new HttpError(400, 'Choose the city this salesperson works in.');
      checkPin(b.pin, mobile);
      passwordHash = NO_PASSWORD;
      pinHash = await hashPin(b.pin, pinKey);
      username = username || autoUsername(name);
    } else {
      mobile = b.mobile ? loginMobile(b.mobile) : null;
      checkPasswordStrength(b.password);
      passwordHash = await hashPassword(b.password);
    }
    const info = db
      .prepare(
        `INSERT INTO users (name, username, mobile, city, password_hash, pin_hash, role, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(name, username, mobile, city, passwordHash, pinHash, role, U.nowIso());
    audit(req.user.id, 'user.add', `Added ${name} (${role === 'admin' ? 'admin' : `salesperson, ${city}`})`, {
      subject: Number(info.lastInsertRowid),
    });
    res.status(201).json({ user: publicUser(q.userById.get(info.lastInsertRowid)) });
  });

  api.patch('/users/:id', requireAdmin, async (req, res) => {
    const user = q.userById.get(Number(req.params.id));
    if (!user) throw new HttpError(404, 'User not found.');
    const b = req.body || {};
    const changes = {};
    const isSelf = user.id === req.user.id;
    if (isSelf && b.password !== undefined) {
      // Needs the current password, and signs out your other devices.
      throw new HttpError(400, 'Change your own password from My account.');
    }
    if (b.name !== undefined) {
      changes.name = str(b.name, 100);
      if (!changes.name) throw new HttpError(400, 'Name is required.');
    }
    if (b.role !== undefined) changes.role = b.role === 'admin' ? 'admin' : 'sales';
    const role = changes.role || user.role;
    if (b.mobile !== undefined) {
      changes.mobile = role === 'sales' || b.mobile ? loginMobile(b.mobile, user.id) : null;
    }
    const mobile = changes.mobile !== undefined ? changes.mobile : user.mobile;
    // An admin's PIN belongs to the number they set it up with; a new number needs a new PIN.
    if (role === 'admin' && user.pin_hash && changes.mobile !== undefined && U.phoneKey(changes.mobile || '') !== U.phoneKey(user.mobile || '')) {
      changes.pin_hash = null;
    }
    if (b.city !== undefined) {
      const named = clean(str(b.city, 80));
      const same = named && String(named).toLowerCase() === String(user.city || '').toLowerCase();
      changes.city = snapPlace({ city: same ? named : listedCity(named) }).city;
      if (!changes.city && role === 'sales') throw new HttpError(400, 'A salesperson needs a city.');
    }
    if (b.active !== undefined) changes.active = b.active ? 1 : 0;
    if (b.password !== undefined) {
      if (role !== 'admin') throw new HttpError(400, 'Salespeople log in with a PIN, not a password.');
      checkPasswordStrength(b.password);
      changes.password_hash = await hashPassword(b.password);
    }
    if (b.pin !== undefined) {
      if (role !== 'sales') throw new HttpError(400, 'Admins set their own PIN from My account.');
      checkPin(b.pin, mobile);
      changes.pin_hash = await hashPin(b.pin, pinKey);
      changes.pin_fails = 0;
      changes.pin_locks = 0;
      changes.pin_locked_until = null;
    }
    if (changes.role && changes.role !== user.role) {
      if (role === 'admin') {
        // Everything is visible to an admin, so a 6-digit PIN isn't enough to guard it.
        if (!changes.password_hash) throw new HttpError(400, 'Set a password for their admin login.');
        changes.pin_hash = null;
      } else {
        if (!(changes.city !== undefined ? changes.city : user.city)) throw new HttpError(400, 'A salesperson needs a city.');
        if (changes.mobile === undefined) loginMobile(user.mobile, user.id);
        if (!changes.pin_hash) throw new HttpError(400, 'Set a PIN for their mobile login.');
        changes.password_hash = NO_PASSWORD;
      }
    }
    if (isSelf && (changes.active === 0 || changes.role === 'sales')) {
      throw new HttpError(400, "You can't deactivate or demote your own account.");
    }
    const keys = Object.keys(changes);
    if (keys.length) {
      db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({
        ...changes,
        id: user.id,
      });
      // Say what happened in words; PINs and passwords themselves are never logged.
      const said = [];
      const d = audit.diff(user, { name: changes.name, mobile: changes.mobile, city: changes.city, role: changes.role, active: changes.active });
      for (const k of Object.keys(d)) if (changes[k] === undefined) delete d[k];
      if (d.role) said.push(changes.role === 'admin' ? `made ${user.name} an admin` : `made ${user.name} a salesperson`);
      if (d.active) said.push(changes.active ? `reactivated ${user.name}` : `deactivated ${user.name}`);
      if (d.name) said.push(`renamed ${user.name} to ${changes.name}`);
      if (d.mobile) said.push(`changed ${user.name}'s mobile`);
      if (d.city) said.push(`changed ${user.name}'s city to ${changes.city || 'none'}`);
      if (changes.pin_hash && !d.role) said.push(`reset ${user.name}'s PIN`);
      if (changes.pin_hash === null && !d.role) said.push(`turned off ${user.name}'s PIN login, because the mobile changed`);
      if (changes.password_hash && changes.password_hash !== NO_PASSWORD && !d.role) said.push(`reset ${user.name}'s password`);
      if (said.length) {
        const text = said.join('; ');
        audit(req.user.id, 'user.edit', text[0].toUpperCase() + text.slice(1), { subject: user.id, details: d });
      }
    }
    // Deactivating or resetting a password or PIN signs that person out everywhere.
    if (!isSelf && (changes.active === 0 || changes.password_hash || changes.pin_hash)) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    }
    res.json({ user: publicUser(q.userById.get(user.id)) });
  });

  // Move every lead from one person to another (e.g. when someone leaves).
  api.post('/users/:id/reassign', requireAdmin, (req, res) => {
    const from = q.userById.get(Number(req.params.id));
    if (!from) throw new HttpError(404, 'User not found.');
    const to = activeUserOr400(req.body?.to_user_id);
    if (to.id === from.id) throw new HttpError(400, 'Pick a different person.');
    const moved = db.transaction(() => {
      const info = db
        .prepare('UPDATE leads SET owner_id = ?, updated_at = ? WHERE owner_id = ?')
        .run(to.id, U.nowIso(), from.id);
      if (info.changes) {
        audit(req.user.id, 'lead.reassign_all', `Moved ${info.changes} lead${info.changes === 1 ? '' : 's'} from ${from.name} to ${to.name}`, {
          subject: from.id,
        });
      }
      return info.changes;
    })();
    res.json({ moved });
  });

  // =========================================================
  // Export & backup (admin)
  // =========================================================
  // The same columns go into the CSV and the Excel file. [field, heading, Excel type, Excel width]
  const EXPORT_COLS = [
    ['id', 'ID', 'number', 7],
    ['business_name', 'Business', 'text', 28],
    ['business_type', 'Type', 'text', 14],
    ['outlets', 'Outlets', 'number', 8],
    ['status', 'Status', 'text', 16],
    ['stage_since', 'In stage since', 'date', 13],
    ['rating', 'Hot / Warm / Cold', 'text', 10],
    ['customer_said', 'Customer said', 'text', 14],
    ['interest_date', 'Said on', 'date', 13],
    ['quote_amount', 'Amount (Rs)', 'money', 14],
    ['lost_reason', 'Not interested reason', 'text', 22],
    ['city', 'City', 'text', 14],
    ['area', 'Area', 'text', 16],
    ['sub_area', 'Sub-area / road', 'text', 18],
    ['address', 'Shop no. / building', 'text', 20],
    ['owner_name', 'Owner', 'text', 18],
    ['owner_mobile', 'Owner mobile', 'text', 14],
    ['manager_name', 'Manager', 'text', 18],
    ['manager_mobile', 'Manager mobile', 'text', 14],
    ['staff_name', 'Staff', 'text', 18],
    ['staff_mobile', 'Staff mobile', 'text', 14],
    ['business_mobile', 'Business number', 'text', 14],
    ['next_followup_date', 'Next follow-up', 'date', 13],
    ['next_followup_time', 'Follow-up time', 'text', 10],
    ['next_followup_type', 'Follow-up type', 'text', 10],
    ['next_followup_note', 'Follow-up note', 'text', 30],
    ['last_contact_date', 'Last contact', 'date', 13],
    ['last_comment', 'Last comment', 'text', 40],
    ['salesperson', 'Salesperson', 'text', 18],
    ['created_date', 'Added on', 'date', 13],
    ['latitude', 'Latitude', 'number', 11],
    ['longitude', 'Longitude', 'number', 11],
  ];

  function exportLeads(req) {
    const scope = leadScope(req);
    const rows = db
      .prepare(
        `SELECT ${LEAD_COLS}, ${LAST_COMMENT} FROM leads l JOIN users u ON u.id = l.owner_id
         WHERE ${scope.sql} ORDER BY l.created_at`
      )
      .all(...scope.params);
    const today = U.today();
    for (const r of rows) {
      r.rating = TEMP_LABELS[U.temperature(r, today)] || null;
      r.customer_said = INTEREST_LABELS[r.interest] || null;
      r.status = stageLabel(r.status);
    }
    return rows;
  }

  // Who the file covers, for the activity log: the whole team or one salesperson.
  function exportWho(req) {
    const owner = ownerFilter(req);
    if (!owner) return '';
    const u = db.prepare('SELECT name FROM users WHERE id = ?').get(owner);
    return u ? ` (${u.name}'s leads)` : '';
  }

  api.get('/export/leads.csv', requireAdmin, (req, res) => {
    const rows = exportLeads(req);
    const cell = (v) => {
      if (v == null) return '';
      let s = String(v);
      // Stop spreadsheet apps from running cell text as a formula.
      if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && /[^\d+\-\s]/.test(s))) s = "'" + s;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [EXPORT_COLS.map((c) => c[1]).join(',')];
    for (const r of rows) lines.push(EXPORT_COLS.map((c) => cell(r[c[0]])).join(','));
    audit(req.user.id, 'export.csv', `Downloaded ${rows.length} lead${rows.length === 1 ? '' : 's'} as CSV${exportWho(req)}`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rite-crm-leads-${U.today()}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  });

  const KIND_LABELS = { visit: 'Visit', call: 'Call', note: 'Note' };
  const MET_LABELS = { owner: 'Owner', manager: 'Manager', staff: 'Staff', other: 'Other' };

  // An Excel file with two sheets: the leads, and every visit and call on them.
  api.get('/export/leads.xlsx', requireAdmin, (req, res) => {
    const leads = exportLeads(req);
    const scope = leadScope(req);
    const visits = db
      .prepare(
        `SELECT i.date, i.kind, l.business_name, l.city, l.area, i.met_with, i.met_name, i.demo, i.comment,
           i.status_after, i.interest, i.next_followup_date, i.next_followup_type, u.name AS by_name, i.lead_id
         FROM interactions i JOIN leads l ON l.id = i.lead_id JOIN users u ON u.id = i.user_id
         WHERE ${scope.sql} ORDER BY i.date, i.id`
      )
      .all(...scope.params);
    const file = workbook([
      {
        name: 'Leads',
        columns: EXPORT_COLS.map(([, header, type, width]) => ({ header, type, width })),
        rows: leads.map((r) => EXPORT_COLS.map((c) => r[c[0]])),
      },
      {
        name: 'Visits and calls',
        columns: [
          { header: 'Date', type: 'date', width: 13 },
          { header: 'Visit or call', type: 'text', width: 10 },
          { header: 'Business', type: 'text', width: 28 },
          { header: 'City', type: 'text', width: 14 },
          { header: 'Area', type: 'text', width: 16 },
          { header: 'Met', type: 'text', width: 10 },
          { header: 'Name of person met', type: 'text', width: 18 },
          { header: 'Demo', type: 'text', width: 10 },
          { header: 'Customer said', type: 'text', width: 14 },
          { header: 'Comment', type: 'text', width: 50 },
          { header: 'Stage after', type: 'text', width: 16 },
          { header: 'Next follow-up', type: 'date', width: 13 },
          { header: 'Follow-up type', type: 'text', width: 10 },
          { header: 'By', type: 'text', width: 18 },
          { header: 'Lead ID', type: 'number', width: 8 },
        ],
        rows: visits.map((v) => [
          v.date,
          KIND_LABELS[v.kind] || v.kind,
          v.business_name,
          v.city,
          v.area,
          MET_LABELS[v.met_with] || v.met_with,
          v.met_name,
          v.demo === 'done' ? 'Done' : v.demo === 'not_done' ? 'Not done' : null,
          INTEREST_LABELS[v.interest] || null,
          v.comment,
          stageLabel(v.status_after),
          v.next_followup_date,
          v.next_followup_type,
          v.by_name,
          v.lead_id,
        ]),
      },
    ]);
    audit(
      req.user.id,
      'export.xlsx',
      `Downloaded ${leads.length} lead${leads.length === 1 ? '' : 's'} and ${visits.length} visit${visits.length === 1 ? '' : 's'} and calls as Excel${exportWho(req)}`
    );
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="rite-crm-leads-${U.today()}.xlsx"`);
    res.send(file);
  });

  registerReports(api, { db, requireUser, ownerFilter });
  registerImport(api, { db, q, audit, requireAdmin, parseLead, snapPlace, statusLabels: STATUS_LABELS });

  // Reminders on the phone (push). `push` lets tests stand in for the push service.
  const reminders = createReminders({ db, env, ...push });
  reminders.register(api, { requireUser });
  app.locals.reminders = reminders;

  api.get('/backups', requireAdmin, (req, res) => res.json(backups.status()));

  api.post('/backups/run', requireAdmin, async (req, res) => res.json(await backups.run('manual', req.user.id)));

  api.get('/backups/file/:name', requireAdmin, (req, res) => {
    const file = backups.fileFor(req.params.name);
    if (!file) throw new HttpError(404, 'That backup is not kept any more.');
    audit(req.user.id, 'backup.download', `Downloaded the backup of ${req.params.name.slice(9, 19)}`);
    res.download(file, req.params.name);
  });

  api.get('/backup', requireAdmin, async (req, res) => {
    const tmp = path.join(os.tmpdir(), `rite-crm-backup-${Date.now()}.db`);
    await db.backup(tmp);
    audit(req.user.id, 'backup.download', 'Downloaded a full backup');
    res.download(tmp, `rite-crm-backup-${U.today()}.db`, () => fs.unlink(tmp, () => {}));
  });

  // ---------- errors ----------
  api.use((req, res, next) => next(new HttpError(404, 'Not found.')));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'Invalid request.');
    if (err.type === 'entity.too.large') err = new HttpError(413, 'Request is too large.');
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  });

  return app;
}

/** Creates the first admin account if the database has no users yet. */
async function ensureAdmin(db, env = process.env, { allowDemo = false } = {}) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return null;
  const username = env.ADMIN_USERNAME || 'admin';
  let password = env.ADMIN_PASSWORD;
  let generated = false;
  if (!password) {
    password = require('crypto').randomBytes(12).toString('base64url');
    generated = true;
  }
  try {
    checkPasswordStrength(password, { allowDemo });
  } catch (err) {
    throw new Error(`ADMIN_PASSWORD: ${err.message}`);
  }
  db.prepare(
    "INSERT INTO users (name, username, mobile, password_hash, role, active, created_at) VALUES (?, ?, NULL, ?, 'admin', 1, ?)"
  ).run(env.ADMIN_NAME || 'Admin', username, await hashPassword(password), U.nowIso());
  return { username, password, generated };
}

/**
 * Way back in if the admin forgets their password: set ADMIN_RESET_PASSWORD on the server and restart.
 * The admin named by ADMIN_USERNAME (default "admin") gets that password, is switched back on if
 * they were switched off, and is signed out everywhere. Each value works once: a slow hash of it is
 * kept, so leaving the variable set does not undo a password the admin changes later.
 */
async function resetAdminPassword(db, env = process.env, { allowDemo = false } = {}) {
  const password = env.ADMIN_RESET_PASSWORD;
  if (!password) return null;
  const username = env.ADMIN_USERNAME || 'admin';
  const used = (db.prepare("SELECT value FROM settings WHERE key = 'admin_reset_used'").get() || {}).value;
  if (used && (await verifyPassword(password, used))) return { status: 'already_used', username };
  try {
    checkPasswordStrength(password, { allowDemo });
  } catch (err) {
    throw new Error(`ADMIN_RESET_PASSWORD: ${err.message}`);
  }
  const user = db.prepare("SELECT id, name FROM users WHERE username = ? AND role = 'admin'").get(username);
  if (!user) return { status: 'no_such_admin', username };
  const hash = await hashPassword(password);
  const mark = await hashPassword(password);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?').run(hash, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('admin_reset_used', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(mark);
    createAudit(db)(null, 'user.password_reset', `${user.name}'s password was reset from the server settings`, {
      subject: user.id,
    });
  })();
  return { status: 'reset', username };
}

module.exports = { createApp, ensureAdmin, resetAdminPassword };
