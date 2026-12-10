'use strict';

/*
 * Automatic backups.
 *
 * Every night (02:00 in the business time zone, or at the first chance after a restart) the
 * database is copied, gzipped, and:
 *   - kept on the server: the last 7 days, plus one a week for the 8 weeks before that.
 *     These protect against mistakes, not against losing the server's disk.
 *   - sent off the server, if set up: by email (Resend, over HTTPS) and/or to a Telegram chat.
 *
 * Settings come from environment variables; see .env.example.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const U = require('./util');

const FILE_RE = /^rite-crm-(\d{4}-\d{2}-\d{2})\.db\.gz$/;
const KEEP_DAILY = 7;
const KEEP_WEEKLY = 8;
const EMAIL_LIMIT = 30 * 1024 * 1024; // attachments are base64-encoded; Resend takes 40 MB in all
const TELEGRAM_LIMIT = 50 * 1024 * 1024;

/** Which backup files to delete: keep the newest 7, then the newest of each week for 8 weeks. */
function filesToDelete(names) {
  const dated = names
    .map((n) => [n, (n.match(FILE_RE) || [])[1]])
    .filter(([, d]) => d)
    .sort((a, b) => (a[1] < b[1] ? 1 : -1));
  const keep = new Set(dated.slice(0, KEEP_DAILY).map(([n]) => n));
  const weeks = new Set();
  for (const [n, d] of dated.slice(KEEP_DAILY)) {
    const w = U.weekStart(d);
    if (weeks.size < KEEP_WEEKLY && !weeks.has(w)) {
      weeks.add(w);
      keep.add(n);
    }
  }
  return dated.map(([n]) => n).filter((n) => !keep.has(n));
}

/** Hour and minute "now" in the business time zone. */
function clockNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: U.TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now)
    .reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
  return `${parts.hour}:${parts.minute}`;
}

/** True when tonight's backup hasn't run yet and its time has come. */
function isDue(lastDate, now = new Date(), at = '02:00') {
  if (!lastDate) return true;
  return lastDate < U.today(now) && clockNow(now) >= at;
}

const fmtSize = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function createBackups({ db, dbFile, audit, env = process.env, dir }) {
  const memory = !dbFile || dbFile === ':memory:';
  const backupDir =
    dir || env.BACKUP_DIR || (memory ? fs.mkdtempSync(path.join(os.tmpdir(), 'rite-crm-backups-')) : path.join(path.dirname(path.resolve(dbFile)), 'backups'));
  const at = /^\d{2}:\d{2}$/.test(env.BACKUP_TIME || '') ? env.BACKUP_TIME : '02:00';

  const email =
    env.RESEND_API_KEY && env.BACKUP_EMAIL_TO
      ? {
          key: env.RESEND_API_KEY,
          to: env.BACKUP_EMAIL_TO,
          from: env.BACKUP_EMAIL_FROM || 'Rite CRM <onboarding@resend.dev>',
          url: env.RESEND_API_URL || 'https://api.resend.com/emails',
        }
      : null;
  const telegram =
    env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID
      ? { token: env.TELEGRAM_BOT_TOKEN, chat: env.TELEGRAM_CHAT_ID, base: env.TELEGRAM_API_URL || 'https://api.telegram.org' }
      : null;

  const getSetting = (k) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(k) || {}).value || null;
  const setSettings = (obj) => {
    const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    db.transaction(() => {
      for (const [k, v] of Object.entries(obj)) put.run(k, v == null ? null : String(v));
    })();
  };

  function counts() {
    const one = (sql) => db.prepare(sql).get().n;
    return {
      leads: one('SELECT COUNT(*) AS n FROM leads'),
      visits: one("SELECT COUNT(*) AS n FROM interactions WHERE kind != 'note'"),
    };
  }

  async function sendEmail(file, name, size, summary) {
    if (size > EMAIL_LIMIT) throw new Error(`The backup is ${fmtSize(size)}, too big to email. Use Telegram or download it.`);
    const res = await fetch(email.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${email.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: email.from,
        to: email.to.split(',').map((s) => s.trim()).filter(Boolean),
        subject: `Rite CRM backup ${name.match(FILE_RE)[1]}`,
        text:
          `${summary}\n\nKeep this email. To restore, unzip the attached file (it becomes rite-crm.db), ` +
          'stop the app, and put it in place of the database file. Instructions are in the README under Backups.',
        attachments: [{ filename: name, content: fs.readFileSync(file).toString('base64') }],
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      let why = '';
      try {
        why = (await res.json()).message || '';
      } catch {
        /* not JSON */
      }
      throw new Error(`Email service answered ${res.status}${why ? `: ${why}` : ''}.`);
    }
  }

  async function sendTelegram(file, name, size, summary) {
    if (size > TELEGRAM_LIMIT) throw new Error(`The backup is ${fmtSize(size)}, over Telegram's 50 MB limit. Download it instead.`);
    const form = new FormData();
    form.append('chat_id', telegram.chat);
    form.append('caption', summary.slice(0, 1000));
    form.append('document', new Blob([fs.readFileSync(file)], { type: 'application/gzip' }), name);
    const res = await fetch(`${telegram.base}/bot${telegram.token}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      let why = '';
      try {
        why = (await res.json()).description || '';
      } catch {
        /* not JSON */
      }
      // The token is part of the address, so it is never put in the message.
      throw new Error(`Telegram answered ${res.status}${why ? `: ${why}` : ''}.`);
    }
  }

  let running = null;

  /** Makes a backup now. Resolves to the status shown on the Backups page. */
  function run(reason = 'scheduled', actorId = null) {
    if (running) return running;
    running = (async () => {
      fs.mkdirSync(backupDir, { recursive: true });
      const date = U.today();
      const name = `rite-crm-${date}.db.gz`;
      const tmp = path.join(backupDir, `.copy-${process.pid}-${Date.now()}.db`);
      const file = path.join(backupDir, name);
      try {
        await db.backup(tmp);
        await pipeline(fs.createReadStream(tmp), zlib.createGzip({ level: 9 }), fs.createWriteStream(file + '.part'));
        fs.renameSync(file + '.part', file);
      } finally {
        fs.rmSync(tmp, { force: true });
        fs.rmSync(file + '.part', { force: true });
      }
      const size = fs.statSync(file).size;
      for (const old of filesToDelete(fs.readdirSync(backupDir))) fs.rmSync(path.join(backupDir, old), { force: true });
      setSettings({ backup_last_at: U.nowIso(), backup_last_date: date, backup_last_size: size });

      const c = counts();
      const summary = `Rite CRM backup, ${U.prettyDate(date)}: ${c.leads} leads, ${c.visits} visits and calls. ${fmtSize(size)}.`;
      const sent = [];
      const errors = [];
      for (const [label, ok, send] of [
        ['email', email, sendEmail],
        ['Telegram', telegram, sendTelegram],
      ]) {
        if (!ok) continue;
        try {
          await send(file, name, size, summary);
          sent.push(label);
        } catch (err) {
          errors.push(`${label}: ${err.name === 'TimeoutError' ? 'no answer in 2 minutes.' : err.message}`);
        }
      }
      if (email || telegram) {
        setSettings({
          offsite_last_try: U.nowIso(),
          offsite_last_error: errors.length ? errors.join(' ') : null,
          ...(sent.length ? { offsite_last_ok: U.nowIso() } : {}),
        });
      }
      if (reason === 'manual' && audit) audit(actorId, 'backup.run', `Made a backup${sent.length ? ` and sent it by ${sent.join(' and ')}` : ''}`);
      if (errors.length) console.error(`Backup saved, but sending it failed. ${errors.join(' ')}`);
      return status();
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function list() {
    if (!fs.existsSync(backupDir)) return [];
    return fs
      .readdirSync(backupDir)
      .filter((n) => FILE_RE.test(n))
      .sort()
      .reverse()
      .map((n) => ({ name: n, date: n.match(FILE_RE)[1], size: fs.statSync(path.join(backupDir, n)).size }));
  }

  /** Full path of a kept backup, or null. Only names this module makes are accepted. */
  function fileFor(name) {
    if (!FILE_RE.test(String(name))) return null;
    const f = path.join(backupDir, name);
    return fs.existsSync(f) ? f : null;
  }

  function status() {
    const targets = [];
    if (email) targets.push({ kind: 'email', to: email.to });
    if (telegram) targets.push({ kind: 'telegram', to: `chat ${telegram.chat}` });
    const lastOk = getSetting('offsite_last_ok');
    const lastError = getSetting('offsite_last_error');
    const last = getSetting('backup_last_at');
    // What the admin should be told on the home page, if anything.
    let warning = null;
    const stale = (iso, hours) => !iso || Date.now() - new Date(iso) > hours * 36e5;
    if (!targets.length) warning = 'Backups are not sent off the server. If its disk fails, every lead is lost.';
    else if (lastError) warning = `The last backup couldn't be sent off the server. ${lastError}`;
    else if (stale(lastOk, 50)) warning = 'No backup has been sent off the server in the last two days.';
    else if (stale(last, 50)) warning = 'No backup has been made in the last two days.';
    return {
      time: at,
      last_at: last,
      last_size: Number(getSetting('backup_last_size')) || null,
      targets,
      offsite_last_ok: lastOk,
      offsite_last_try: getSetting('offsite_last_try'),
      offsite_last_error: lastError,
      warning,
      kept: list(),
      keep_rule: `the last ${KEEP_DAILY} days, plus one a week for ${KEEP_WEEKLY} weeks before that`,
    };
  }

  let timer = null;
  function start() {
    const tick = () => {
      if (isDue(getSetting('backup_last_date'), new Date(), at)) {
        run().catch((err) => console.error('Automatic backup failed:', err));
      }
    };
    // First check a minute after start, so a restart doesn't slow down boot; then every 10 minutes.
    timer = setTimeout(function again() {
      tick();
      timer = setTimeout(again, 10 * 60000);
      timer.unref();
    }, 60000);
    timer.unref();
  }
  const stop = () => clearTimeout(timer);

  return { run, status, list, fileFor, start, stop, dir: backupDir };
}

module.exports = { createBackups, filesToDelete, isDue, clockNow };
