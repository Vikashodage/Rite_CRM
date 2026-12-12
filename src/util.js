'use strict';

const TZ = process.env.APP_TIMEZONE || 'Asia/Kolkata';
const COUNTRY_CODE = String(process.env.DEFAULT_COUNTRY_CODE || '91').replace(/\D/g, '');

const dateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date (YYYY-MM-DD) in the business time zone, not the server's. */
function today(now = new Date()) {
  return dateFmt.format(now);
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Monday of the week that contains dateStr. */
function weekStart(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(dateStr, dow === 0 ? -6 : 1 - dow);
}

function monthStart(dateStr) {
  return dateStr.slice(0, 8) + '01';
}

function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** "2026-12-12" -> "Sat, 12 Dec" */
function prettyDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** "18:30" -> "6:30 pm", "09:00" -> "9 am" */
function prettyTime(t) {
  const [h, m] = t.split(':').map(Number);
  const h12 = h % 12 || 12;
  return `${h12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}

function nowIso() {
  return new Date().toISOString();
}

/**
 * Normalise what people type into a phone field.
 * "098765 43210" -> "9876543210", "+91 98765-43210" -> "+919876543210".
 * Numbers without a country code are kept as typed digits; the default
 * country code is added only when dialling.
 */
function normalizePhone(input) {
  if (input == null) return null;
  let s = String(input).trim();
  if (!s) return null;
  const plus = s.startsWith('+') || s.startsWith('00');
  let digits = s.replace(/\D/g, '');
  if (s.startsWith('00')) digits = digits.slice(2);
  if (plus) return '+' + digits;
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 + COUNTRY_CODE.length && digits.startsWith(COUNTRY_CODE)) {
    return '+' + digits;
  }
  return digits;
}

/** Last 10 digits, used to spot the same number typed two different ways. */
function phoneKey(p) {
  if (!p) return null;
  const d = String(p).replace(/\D/g, '');
  return d.length >= 7 ? d.slice(-10) : null;
}

function validPhone(p) {
  if (!p) return true;
  const d = p.replace(/\D/g, '');
  return d.length >= 7 && d.length <= 15;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function str(v, max = 200) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (s.length > max) throw new HttpError(400, `Text is too long (max ${max} characters).`);
  return s;
}

// A lead in an open stage before Converted whose follow-up was due more than COLD_DAYS ago has gone
// cold: Home lists it apart from Overdue, and reminders leave it out of the overdue count.
const COLD_DAYS = 30;
const COLD_STAGES = ['interested', 'quotation_sent', 'closing'];

// "Visited" and "Interested" were merged into one stage, In follow-up, stored as 'interested'.
// Old phones and old history still say 'visited'; read it as the new stage.
const OLD_STAGES = { visited: 'interested' };
const stageKey = (v) => (v == null ? v : OLD_STAGES[v] || v);
// The same, in SQL, for a column that may hold the old name.
const stageSql = (col) => `(CASE ${col} WHEN 'visited' THEN 'interested' ELSE ${col} END)`;

module.exports = {
  COLD_DAYS,
  COLD_STAGES,
  stageKey,
  stageSql,
  TZ,
  COUNTRY_CODE,
  today,
  addDays,
  weekStart,
  monthStart,
  isDate,
  prettyDate,
  prettyTime,
  nowIso,
  normalizePhone,
  phoneKey,
  validPhone,
  HttpError,
  str,
};
