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

// A lead in an open stage before Setup whose follow-up was due more than COLD_DAYS ago is "Lost touch":
// Home lists it apart from Overdue, and reminders leave it out of the overdue count.
// (Not the same as a Cold lead, which is about what the customer said; see temperature below.)
const COLD_DAYS = 30;
const COLD_STAGES = ['interested', 'quotation_sent', 'closing'];

// "Visited" and "Interested" were merged into one stage, In follow-up, stored as 'interested'.
// Old phones and old history still say 'visited'; read it as the new stage.
const OLD_STAGES = { visited: 'interested' };
const stageKey = (v) => (v == null ? v : OLD_STAGES[v] || v);
// The same, in SQL, for a column that may hold the old name.
const stageSql = (col) => `(CASE ${col} WHEN 'visited' THEN 'interested' ELSE ${col} END)`;

/*
 * What the customer said on the latest visit or call sets how hot a lead is, and time cools it:
 * "Ready to buy" is Hot for 7 days, then Warm for 21; "Interested" and "Still deciding" are Warm for
 * 21 days; then Cold. "Maybe later" is Cold. Only open stages before Setup have a temperature.
 */
const INTEREST = ['ready', 'interested', 'deciding', 'maybe'];
// The answers that start Warm (without a Hot week first).
const WARM_ANSWERS = ['interested', 'deciding'];
const HOT_DAYS = 7;
const WARM_DAYS = 21;
const TEMP_STAGES = ['interested', 'quotation_sent', 'closing'];

function daysBetween(from, to) {
  const t = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((t(to) - t(from)) / 864e5);
}

/** 'hot', 'warm', 'cold', or null (not rated, or not an open stage). */
function temperature(lead, today) {
  if (!lead || !lead.interest || !lead.interest_date || !TEMP_STAGES.includes(lead.status)) return null;
  const age = daysBetween(lead.interest_date, today);
  if (lead.interest === 'ready') return age < HOT_DAYS ? 'hot' : age < HOT_DAYS + WARM_DAYS ? 'warm' : 'cold';
  if (WARM_ANSWERS.includes(lead.interest)) return age < WARM_DAYS ? 'warm' : 'cold';
  return 'cold';
}

/**
 * The last day a lead keeps its current badge, or null for Cold (no limit). A follow-up must fall
 * on or before it, so a Hot lead is seen again while it is still Hot.
 */
function badgeEnds(lead, today) {
  const t = temperature(lead, today);
  if (t === 'hot') return addDays(lead.interest_date, HOT_DAYS - 1);
  if (t === 'warm') return addDays(lead.interest_date, (lead.interest === 'ready' ? HOT_DAYS : 0) + WARM_DAYS - 1);
  return null;
}

/** The same in SQL, for filtering and sorting. `today` must be a checked YYYY-MM-DD date. */
function temperatureSql(today, l = 'l') {
  if (!isDate(today)) throw new Error('temperatureSql needs a date');
  const since = (n) => `date('${today}', '-${n} days')`;
  return `(CASE WHEN ${l}.status IN ('${TEMP_STAGES.join("', '")}') AND ${l}.interest IS NOT NULL AND ${l}.interest_date IS NOT NULL THEN
    CASE WHEN ${l}.interest = 'ready' AND ${l}.interest_date > ${since(HOT_DAYS)} THEN 'hot'
         WHEN (${l}.interest = 'ready' AND ${l}.interest_date > ${since(HOT_DAYS + WARM_DAYS)})
           OR (${l}.interest IN ('${WARM_ANSWERS.join("', '")}') AND ${l}.interest_date > ${since(WARM_DAYS)}) THEN 'warm'
         ELSE 'cold' END END)`;
}

module.exports = {
  INTEREST,
  HOT_DAYS,
  WARM_DAYS,
  TEMP_STAGES,
  daysBetween,
  temperature,
  temperatureSql,
  badgeEnds,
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
