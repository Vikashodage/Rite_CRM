/* Demo only. Stands in for the Rite CRM server so the real app (public/app.js)
   can run as a single preview page with no backend. It answers the app's
   /api calls from sample data kept in this browser tab, following the same
   access rules as src/app.js. Nothing here is used by the real server. */
(() => {
  'use strict';
  // Tells the app not to install its service worker (the preview has no server to cache from).
  window.RITE_PREVIEW = true;

  // ---------- browser stand-ins for things a preview frame blocks ----------
  try {
    const k = '__rite_test';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
  } catch {
    const m = new Map();
    const shim = {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
      clear: () => m.clear(),
      key: (i) => [...m.keys()][i] ?? null,
      get length() { return m.size; },
    };
    try { Object.defineProperty(window, 'localStorage', { value: shim, configurable: true }); } catch { /* keep going */ }
  }
  window.confirm = () => true;
  try {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(ok) {
          setTimeout(() => ok({ coords: { latitude: 19.1176 + Math.random() / 200, longitude: 72.9060 + Math.random() / 200, accuracy: 18 } }), 600);
        },
      },
    });
  } catch { /* the app shows its own message */ }

  // ---------- helpers (same rules as src/util.js) ----------
  const TZ = 'Asia/Kolkata';
  const CC = '91';
  const dfmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = () => dfmt.format(new Date());
  // The day a save was made on the phone (X-Saved-On), up to 7 days back; same rule as the server.
  let savedOn = null;
  const day = () => {
    const t = today();
    return /^\d{4}-\d{2}-\d{2}$/.test(savedOn || '') && savedOn <= t && savedOn >= addDays(t, -7) ? savedOn : t;
  };
  const addDays = (s, n) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  const weekStart = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return addDays(s, dow === 0 ? -6 : 1 - dow);
  };
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const pretty = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  };
  const nowIso = () => new Date().toISOString();
  class E extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const str = (v, max = 200) => {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (s.length > max) throw new E(400, `Text is too long (max ${max} characters).`);
    return s;
  };
  function normPhone(input) {
    if (input == null) return null;
    const s = String(input).trim();
    if (!s) return null;
    const plus = s.startsWith('+') || s.startsWith('00');
    let d = s.replace(/\D/g, '');
    if (s.startsWith('00')) d = d.slice(2);
    if (plus) return '+' + d;
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    if (d.length === 12 && d.startsWith(CC)) return '+' + d;
    return d;
  }
  const key10 = (p) => {
    const d = String(p || '').replace(/\D/g, '');
    return d.length >= 7 ? d.slice(-10) : null;
  };
  function phone(v, label) {
    const p = normPhone(v);
    if (p) {
      const n = p.replace(/\D/g, '').length;
      if (n < 7 || n > 15) throw new E(400, `${label} doesn't look like a phone number.`);
    }
    return p;
  }

  // 'interested' is shown as "In follow-up"; it took in the old "Visited" stage (as in src/util.js).
  const STATUSES = ['interested', 'quotation_sent', 'closing', 'converted', 'onboarded', 'not_interested'];
  const LABELS = {
    interested: 'In follow-up', quotation_sent: 'Quotation sent', closing: 'Closing',
    converted: 'Setup', onboarded: 'Converted', not_interested: 'Not interested',
  };
  const stageKey = (v) => (v === 'visited' ? 'interested' : v);
  const DONE = ['onboarded', 'not_interested'];
  const STAGE_GROUPS = { follow_up: ['interested'], won: ['converted', 'onboarded'], dropped: ['not_interested'] };
  const DEMO = ['done', 'not_done'];
  const MET = ['owner', 'manager', 'staff', 'other'];
  const TYPES = ['Restaurant', 'Hotel', 'Lodge', 'Cafe', 'Gym', 'Salon', 'Spa'];
  const PHONES = ['owner_mobile', 'manager_mobile', 'staff_mobile', 'business_mobile'];
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const LOST_REASONS = ['Price too high', 'Using another provider', 'Happy with manual / register', 'Too small', 'Not needed now', 'Owner not interested', 'No response'];
  const COLD_DAYS = 30;
  const COLD_STAGES = ['interested', 'quotation_sent', 'closing'];
  // What the customer said, cooled by time (as in src/util.js): Ready to buy is Hot for 7 days, then
  // Warm for 21; Interested and Still deciding are Warm for 21; Maybe later is Cold. Only open stages
  // before Setup.
  const INTEREST = ['ready', 'interested', 'deciding', 'maybe'];
  const WARM_ANSWERS = ['interested', 'deciding'];
  const SAID = { ready: 'Ready to buy', interested: 'Interested', deciding: 'Still deciding', maybe: 'Maybe later' };
  const HOT_DAYS = 7;
  const WARM_DAYS = 21;
  const TEMP_STAGES = ['interested', 'quotation_sent', 'closing'];
  const daysBetween = (from, to) => {
    const u = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
    return Math.round((u(to) - u(from)) / 864e5);
  };
  function temperature(l, t) {
    if (!l || !l.interest || !l.interest_date || !TEMP_STAGES.includes(l.status)) return null;
    const age = daysBetween(l.interest_date, t);
    if (l.interest === 'ready') return age < HOT_DAYS ? 'hot' : age < HOT_DAYS + WARM_DAYS ? 'warm' : 'cold';
    if (WARM_ANSWERS.includes(l.interest)) return age < WARM_DAYS ? 'warm' : 'cold';
    return 'cold';
  }
  function badgeEnds(l, t) {
    const temp = temperature(l, t);
    if (temp === 'hot') return addDays(l.interest_date, HOT_DAYS - 1);
    if (temp === 'warm') return addDays(l.interest_date, (l.interest === 'ready' ? HOT_DAYS : 0) + WARM_DAYS - 1);
    return null;
  }
  // Setup first, then Hot, then Warm (Home, Plan and "Hottest first").
  const rank = (l, t) => (l.status === 'converted' ? 0 : { hot: 1, warm: 2 }[temperature(l, t)] || 3);
  function amount(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(/[₹,\s]/g, ''));
    if (!Number.isInteger(n) || n < 1 || n > 100000000) throw new E(400, 'Amount must be whole rupees, like 45000.');
    return n;
  }
  const AMOUNT_NEEDED = { quotation_sent: 'Enter the quotation amount.', converted: 'Enter the agreed amount.', onboarded: 'Enter the final amount.' };
  function checkStage(status, f, lead = {}) {
    if (AMOUNT_NEEDED[status] && !(f.quote_amount || lead.quote_amount)) throw new E(400, AMOUNT_NEEDED[status]);
    if (status === 'not_interested' && !(f.lost_reason || lead.lost_reason)) throw new E(400, 'Choose why they are not interested.');
  }
  // A Hot lead is followed up while still Hot, a Warm one while still Warm; Cold has no limit.
  function checkWindow(l, date, t, { reschedule = false } = {}) {
    const end = badgeEnds(l, t);
    if (!end || !date || date <= end) return;
    const hot = temperature(l, t) === 'hot';
    const other = hot ? 'Interested' : 'Maybe later';
    throw new E(400, `A ${hot ? 'Hot' : 'Warm'} lead needs a follow-up by ${pretty(end)}. Pick a nearer date, or ${reschedule ? `change what they said to ${other}.` : `choose ${other}.`}`);
  }
  // What the customer said is required before Setup; every open lead needs its next date.
  function checkNextStep(l, a, t) {
    if (a.kind === 'note') return;
    const status = a.status_after || l.status;
    if (!TEMP_STAGES.includes(status)) a.interest = null;
    else if (!a.interest) throw new E(400, 'Choose what the customer said: Ready to buy, Interested, Still deciding or Maybe later.');
    if (DONE.includes(status)) return;
    if (status === 'converted') {
      if (!a.next_followup_date) throw new E(400, 'Pick the setup date.');
      if (!a.next_followup_time) throw new E(400, 'Pick the setup time.');
      return;
    }
    if (!a.next_followup_date) throw new E(400, 'Pick the next follow-up date.');
    checkWindow({ status, interest: a.interest, interest_date: a.date }, a.next_followup_date, t);
  }
  const clean = (v) => (v ? v.replace(/\s+/g, ' ') : v);
  const same = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
  const prettyTime = (t) => {
    const [h, m] = t.split(':').map(Number);
    return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
  };
  const when = (d, t) => pretty(d) + (t ? ` ${prettyTime(t)}` : '');

  // ---------- sample data (demo/sample-data.js) ----------
  const db = { users: [], leads: [], acts: [], audit: [], trash: [], imports: [], cities: null, me: null, n: { u: 0, l: 0, a: 0, g: 0 } };
  // Activity log, as on the server (src/history.js).
  const FIELD_WORDS = { business_name: 'business name', business_type: 'business type', outlets: 'outlets', city: 'city', area: 'area',
    sub_area: 'sub-area', address: 'shop no. / building', latitude: 'location', longitude: 'location', owner_name: 'owner name',
    owner_mobile: 'owner mobile', manager_name: 'manager name', manager_mobile: 'manager mobile', staff_name: 'staff name',
    staff_mobile: 'staff mobile', business_mobile: 'business number', quote_amount: 'quotation amount', lost_reason: 'not-interested reason' };
  const listWords = (w) => { w = [...new Set(w)]; return w.length <= 1 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`; };
  function log(actor, action, summary, { lead = null, subject = null, details = null, at = null } = {}) {
    const when = at || nowIso();
    db.audit.push({ id: ++db.n.g, at: when, date: dfmt.format(new Date(when)), user_id: actor || null, action, lead_id: lead, subject_user_id: subject,
      summary, details: details && Object.keys(details).length ? details : null });
  }
  const diff = (before, changes) => {
    const d = {};
    for (const [k, v] of Object.entries(changes)) if (String(before[k] ?? '') !== String(v ?? '')) d[k] = [before[k] ?? null, v ?? null];
    return d;
  };
  const addUser = (name, username, password, role, mobile, city, pin) => {
    const u = { id: ++db.n.u, name, username, password, pin: pin || null, fails: 0, locked: 0, role, mobile, city: city || null, active: 1, created_at: nowIso() };
    db.users.push(u);
    return u.id;
  };
  function blankLead(v) {
    const now = nowIso();
    return {
      id: ++db.n.l, owner_id: null, business_name: null, business_type: null, outlets: null, status: 'interested', city: null,
      area: null, sub_area: null, address: null, latitude: null, longitude: null, owner_name: null, owner_mobile: null,
      manager_name: null, manager_mobile: null, staff_name: null, staff_mobile: null, business_mobile: null,
      next_followup_date: null, next_followup_time: null, next_followup_type: null, next_followup_note: null,
      quote_amount: null, lost_reason: null, interest: null, interest_date: null, stage_since: null, last_contact_date: null, created_by: null, created_date: today(), created_at: now, updated_at: now,
      ...v,
      stage_since: v.stage_since || v.created_date || today(),
    };
  }
  (function seed() {
    const S = window.RITE_SAMPLE;
    addUser('Admin', 'admin', 'admin-demo-1', 'admin', null, null);
    const ids = {};
    const cityOf = {};
    for (const u of S.users) {
      ids[u.username] = addUser(u.name, u.username, null, 'sales', u.mobile, u.city, u.pin);
      cityOf[u.username] = u.city;
    }
    const t = today();
    const fu = (v) => ({
      next_followup_date: v.next ? addDays(t, v.next.in) : null,
      next_followup_time: (v.next && v.next.time) || null,
      next_followup_type: v.next ? v.next.type : null,
      next_followup_note: (v.next && v.next.note) || null,
    });
    for (const s of S.leads) {
      const owner = ids[s.by];
      const first = s.visits[0];
      const last = s.visits[s.visits.length - 1];
      const met = s.visits.filter((v) => v.kind !== 'note');
      const lastMet = met[met.length - 1];
      const said = s.visits.filter((v) => v.answer).pop();
      const pair = (k) => (s[k] ? { [`${k}_name`]: s[k][0], [`${k}_mobile`]: s[k][1] } : {});
      // Walk the visits to find each one's previous stage and when the current stage began.
      let cur = first.status;
      let since = first.ago;
      const from = s.visits.map((v) => {
        const f = cur;
        if (v.status && v.status !== cur) { cur = v.status; since = v.ago; }
        return f;
      });
      const l = blankLead({
        owner_id: owner, business_name: s.name, business_type: s.type, outlets: s.outlets || null, status: cur,
        city: cityOf[s.by], area: s.area, sub_area: s.sub_area, address: s.address || null,
        ...pair('owner'), ...pair('manager'), ...pair('staff'), business_mobile: s.business || null,
        ...fu(last), last_contact_date: addDays(t, lastMet.ago), created_by: owner, created_date: addDays(t, first.ago),
        quote_amount: s.visits.reduce((a, v) => v.amount || a, null),
        lost_reason: cur === 'not_interested' ? lastMet.reason || null : null,
        interest: said ? said.answer : null, interest_date: said ? addDays(t, said.ago) : null,
        stage_since: addDays(t, since),
      });
      db.leads.push(l);
      s.visits.forEach((v, i) => {
        db.acts.push({
          id: ++db.n.a, lead_id: l.id, user_id: owner, kind: v.kind, date: addDays(t, v.ago), met_with: v.met,
          met_name: s[v.met] ? s[v.met][0] : null, demo: v.demo || (v.kind === 'visit' ? 'not_done' : null), comment: v.said, status_after: v.status || null, status_from: from[i], ...fu(v),
          quote_amount: v.amount || null, lost_reason: v.reason || null, interest: v.answer || null,
          latitude: null, longitude: null, created_at: nowIso(),
        });
      });
    }
    // A little history so the activity log isn't empty in the preview.
    const ago = (days, h) => new Date(Date.now() - days * 864e5 - h * 36e5).toISOString();
    const ravi = db.users.find((u) => u.username === 'ravi');
    const first = db.leads.find((l) => l.owner_id === ravi.id && l.manager_mobile);
    if (first) {
      log(ravi.id, 'lead.edit', `Changed manager mobile on ${first.business_name}`, { lead: first.id, at: ago(2, 3),
        details: { manager_mobile: ['9820011199', first.manager_mobile] } });
    }
    for (const u of db.users.filter((x) => x.role === 'sales')) log(u.id, 'login', 'Logged in', { subject: u.id, at: ago(1, 5) });
    db.cities = citiesInUse();
  })();

  // ---------- access rules ----------
  const me = () => {
    const u = db.users.find((x) => x.id === db.me && x.active);
    if (!u) throw new E(401, 'Please log in.');
    return u;
  };
  const admin = () => {
    const u = me();
    if (u.role !== 'admin') throw new E(403, 'Only the admin can do this.');
    return u;
  };
  const ownerOf = (q) => {
    const u = me();
    if (u.role !== 'admin') return u.id;
    const o = Number(q.get('owner'));
    return o > 0 ? o : null;
  };
  const scoped = (q) => {
    const o = ownerOf(q);
    return db.leads.filter((l) => !o || l.owner_id === o);
  };
  const getLead = (id) => {
    const u = me();
    const l = db.leads.find((x) => x.id === Number(id));
    if (!l || (u.role !== 'admin' && l.owner_id !== u.id)) throw new E(404, 'Lead not found.');
    return l;
  };
  const byNew = (a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1);
  const out = (l) => {
    const last = db.acts.filter((a) => a.lead_id === l.id && a.comment && a.kind !== 'note').sort(byNew)[0];
    const sheet = !last && l.import_id ? db.acts.find((a) => a.lead_id === l.id && a.kind === 'note') : null;
    return { ...l, salesperson: (db.users.find((u) => u.id === l.owner_id) || {}).name, last_comment: last ? last.comment : sheet ? sheet.comment : null };
  };
  const history = (l) =>
    db.acts.filter((a) => a.lead_id === l.id).sort(byNew).map((a) => ({ ...a, user_name: (db.users.find((u) => u.id === a.user_id) || {}).name }));
  const pub = (u) => ({
    id: u.id, name: u.name, username: u.username, mobile: u.mobile, role: u.role, city: u.city || null, active: !!u.active,
    has_pin: !!u.pin, pin_locked: u.locked > Date.now(), created_at: u.created_at,
  });
  // Same PIN rules as src/auth.js.
  function weakPin(d, mobile) {
    if (/^(\d)\1{5}$/.test(d)) return true;
    const steps = [...d].slice(1).map((c, i) => Number(c) - Number(d[i]));
    if (steps.every((x) => x === 1) || steps.every((x) => x === -1)) return true;
    if (d.slice(0, 2).repeat(3) === d || d.slice(0, 3).repeat(2) === d) return true;
    return String(mobile || '').replace(/\D/g, '').endsWith(d);
  }
  function checkPin(pin, mobile) {
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) throw new E(400, 'PIN must be exactly 6 digits.');
    if (weakPin(pin, mobile)) throw new E(400, 'That PIN is too easy to guess. Avoid 123456, 111111, patterns like 121212, and the last digits of the mobile number.');
  }
  function loginMobile(v, exceptId) {
    const m = phone(v, 'Mobile');
    const k = key10(m);
    if (!k || k.length !== 10 || !/^[6-9]/.test(k)) throw new E(400, 'Enter their 10-digit mobile number. They log in with it.');
    const clash = db.users.find((u) => u.id !== exceptId && u.mobile && key10(u.mobile) === k);
    if (clash) throw new E(400, `${clash.name} already uses this mobile number.`);
    return m;
  }
  function autoUsername(name) {
    const words = name.toLowerCase().replace(/[^a-z0-9 ]+/g, '').split(/\s+/).filter(Boolean);
    let base = words[0] || '';
    if (base.length < 3) base = words.join('.');
    if (base.length < 3) base = 'sales';
    for (let n = 1; ; n++) {
      const u = n === 1 ? base : `${base}${n}`;
      if (!db.users.some((x) => x.username.toLowerCase() === u)) return u;
    }
  }
  // Date, then time (no time last), then visits before calls, then name.
  // Lists of follow-ups: Setup first, then Hot, then Warm, then by date and time (as src/app.js).
  const rankSort = (t) => (a, b) => rank(a, t) - rank(b, t) || fuSort(a, b);
  const fuSort = (a, b) => {
    if (a.next_followup_date !== b.next_followup_date) return a.next_followup_date < b.next_followup_date ? -1 : 1;
    const ta = a.next_followup_time;
    const tb = b.next_followup_time;
    if (ta !== tb) return !ta ? 1 : !tb ? -1 : ta < tb ? -1 : 1;
    if (a.next_followup_type !== b.next_followup_type) return a.next_followup_type === 'visit' ? -1 : 1;
    return a.business_name.localeCompare(b.business_name);
  };

  // Reuse the spelling already in use so areas group together.
  function snapPlace(c) {
    if (c.city) {
      const u = db.users.find((x) => x.city && same(x.city, c.city));
      const l = db.leads.find((x) => x.city && same(x.city, c.city));
      c.city = (u && u.city) || (l && l.city) || c.city;
    }
    if (c.area) {
      const l = db.leads.find((x) => x.area && same(x.area, c.area) && (!c.city || same(x.city, c.city)));
      if (l) c.area = l.area;
    }
    if (c.sub_area && c.area) {
      const l = db.leads.find((x) => x.sub_area && same(x.sub_area, c.sub_area) && same(x.area, c.area));
      if (l) c.sub_area = l.sub_area;
    }
    return c;
  }
  // The admin's city list (same as src/app.js).
  function citiesInUse() {
    const count = new Map();
    for (const c of [...db.users.map((x) => x.city), ...db.leads.map((l) => l.city)].filter(Boolean)) {
      const e = count.get(c.toLowerCase()) || { v: c, n: 0 };
      e.n++;
      count.set(c.toLowerCase(), e);
    }
    return [...count.values()].sort((a, b) => b.n - a.n || a.v.localeCompare(b.v)).map((e) => e.v);
  }
  function listedCity(name) {
    if (!name || !db.cities) return name;
    const hit = db.cities.find((c) => c.toLowerCase() === String(name).trim().toLowerCase());
    if (!hit) throw new E(400, `${name} is not on the city list. Add it on Team, under Cities, first.`);
    return hit;
  }
  function cityFor(u, ownerId, requested) {
    if (u.role !== 'admin' && u.city) return u.city;
    if (requested) return requested;
    const o = db.users.find((x) => x.id === ownerId);
    return (o && o.city) || null;
  }

  // ---------- input parsing ----------
  function parseLead(b, partial) {
    const o = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
    const set = (k, fn) => { if (!partial || has(k)) o[k] = fn(b[k]); };
    set('business_name', (v) => str(v, 150));
    set('business_type', (v) => str(v, 80));
    set('outlets', (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 9999) throw new E(400, 'Number of outlets must be a whole number.');
      return n;
    });
    set('status', (v) => {
      const s = v ? stageKey(String(v)) : 'interested';
      if (!STATUSES.includes(s)) throw new E(400, 'Unknown status.');
      return s;
    });
    set('city', (v) => clean(str(v, 80)));
    set('area', (v) => clean(str(v, 120)));
    set('sub_area', (v) => clean(str(v, 150)));
    set('address', (v) => str(v, 300));
    set('latitude', (v) => (v === '' || v == null ? null : Number(v)));
    set('longitude', (v) => (v === '' || v == null ? null : Number(v)));
    for (const r of ['owner', 'manager', 'staff']) {
      set(`${r}_name`, (v) => str(v, 100));
      set(`${r}_mobile`, (v) => phone(v, `${r[0].toUpperCase()}${r.slice(1)} mobile`));
    }
    set('business_mobile', (v) => phone(v, 'Business number'));
    set('quote_amount', amount);
    set('lost_reason', (v) => clean(str(v, 200)));
    if ((!partial || has('business_name')) && !o.business_name) throw new E(400, 'Business name is required.');
    return o;
  }
  function parseFu(b, t) {
    const date = b.next_followup_date || null;
    if (!date) return { next_followup_date: null, next_followup_time: null, next_followup_type: null, next_followup_note: null };
    if (!isDate(date)) throw new E(400, 'Next follow-up date is not a valid date.');
    if (date < t) throw new E(400, 'Next follow-up date is in the past.');
    const time = b.next_followup_time || null;
    if (time && !TIME_RE.test(time)) throw new E(400, 'Follow-up time is not a valid time.');
    return {
      next_followup_date: date, next_followup_time: time,
      next_followup_type: b.next_followup_type === 'call' ? 'call' : 'visit', next_followup_note: str(b.next_followup_note, 300),
    };
  }
  function parseAct(b, t, { firstVisit = false } = {}) {
    const kind = b.kind || 'visit';
    if (!['visit', 'call'].includes(kind)) throw new E(400, 'Log a visit or a call.');
    const date = b.date || t;
    if (!isDate(date)) throw new E(400, 'Visit date is not a valid date.');
    if (date > t) throw new E(400, "You can't log a visit in the future.");
    if (date < addDays(t, -3 * 366)) throw new E(400, 'That visit date is more than 3 years ago. Check the year.');
    if (b.met_with && !MET.includes(b.met_with)) throw new E(400, 'Unknown contact person.');
    const comment = str(b.comment, 2000);
    if (!comment) throw new E(400, 'Write what they said.');
    if (b.status) b.status = stageKey(b.status);
    if (b.status && !STATUSES.includes(b.status)) throw new E(400, 'Unknown status.');
    if (b.demo && !DEMO.includes(b.demo)) throw new E(400, 'Demo is either done or not done.');
    if (firstVisit && kind === 'visit' && !b.demo) throw new E(400, 'Choose Demo done or Demo not done for this visit.');
    if (b.interest && !INTEREST.includes(b.interest)) throw new E(400, 'Choose what the customer said.');
    return {
      interest: b.interest || null,
      kind, date, met_with: b.met_with || null, met_name: str(b.met_name, 100), demo: b.demo || null, comment, status_after: b.status || null,
      quote_amount: amount(b.quote_amount), lost_reason: b.status === 'not_interested' ? clean(str(b.lost_reason, 200)) : null,
      ...parseFu(b, t), latitude: b.latitude ? Number(b.latitude) : null, longitude: b.longitude ? Number(b.longitude) : null,
    };
  }
  // A visit dated before the lead's last one goes into the history only (same as src/app.js).
  const olderVisit = (l, a) =>
    a.kind !== 'note' && l.last_contact_date && a.date < l.last_contact_date
      ? { ...a, status_after: null, quote_amount: null, lost_reason: null, next_followup_date: null, next_followup_time: null, next_followup_type: null, next_followup_note: null }
      : null;
  function record(l, userId, a) {
    const old = olderVisit(l, a);
    if (old) {
      db.acts.push({ id: ++db.n.a, lead_id: l.id, user_id: userId, created_at: nowIso(), interest: null, ...old, status_from: l.status });
      l.updated_at = nowIso();
      return;
    }
    db.acts.push({ id: ++db.n.a, lead_id: l.id, user_id: userId, created_at: nowIso(), quote_amount: null, lost_reason: null, interest: null, ...a, status_from: l.status });
    if (a.interest) { l.interest = a.interest; l.interest_date = a.date; }
    if (a.status_after && a.status_after !== l.status) l.stage_since = a.date;
    if (a.quote_amount) l.quote_amount = a.quote_amount;
    if (a.status_after === 'not_interested') l.lost_reason = a.lost_reason || l.lost_reason;
    else if (a.status_after) l.lost_reason = null;
    l.next_followup_date = a.next_followup_date;
    l.next_followup_time = a.next_followup_time;
    l.next_followup_type = a.next_followup_type;
    l.next_followup_note = a.next_followup_note;
    if (a.kind !== 'note' && (!l.last_contact_date || l.last_contact_date <= a.date)) l.last_contact_date = a.date;
    if (a.status_after) l.status = a.status_after;
    l.updated_at = nowIso();
  }
  const onePhone = (l) => {
    if (!PHONES.some((k) => l[k])) throw new E(400, 'Add at least one phone number.');
  };
  const activeUser = (id) => {
    const u = db.users.find((x) => x.id === Number(id));
    if (!u || !u.active) throw new E(400, 'Choose an active team member.');
    return u;
  };

  function activity(userId, t) {
    const count = (kind, from) => db.acts.filter((a) => a.kind === kind && a.date >= from && a.date <= t && (!userId || a.user_id === userId)).length;
    const fresh = (from) => db.leads.filter((l) => !l.import_id && l.created_date >= from && l.created_date <= t && (!userId || l.created_by === userId)).length;
    const block = (from) => ({ visits: count('visit', from), calls: count('call', from), new_leads: fresh(from) });
    return { today: block(t), week: block(weekStart(t)), month: block(t.slice(0, 8) + '01') };
  }
  const won = (l) => l.status === 'converted' || l.status === 'onboarded';

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, fn) => routes.push([method, pattern, fn]);

  // Same rules as the server: five wrong PINs in a row lock the account, and each lock in a row
  // lasts twice as long (15 min, 30, 1 h ... up to a day). Wrong current PINs on Change PIN count too.
  const tryPin = (u, pin) => {
    const locked = () => {
      const min = Math.max(1, Math.ceil((u.locked - Date.now()) / 60000));
      const wait = min < 90 ? `${min} minute${min === 1 ? '' : 's'}` : `${Math.ceil(min / 60)} hours`;
      const or = u.role === 'admin' ? 'log in with your username and password' : 'ask your admin to reset your PIN';
      return new E(429, `Too many wrong PINs. Try again in ${wait}, or ${or}.`);
    };
    if (u.locked > Date.now()) throw locked();
    if (u.pin !== String(pin)) {
      if (++u.fails >= 5) {
        u.locked = Date.now() + Math.min(24 * 60, 15 * 2 ** Math.min(u.locks || 0, 10)) * 60000;
        u.fails = 0;
        u.locks = (u.locks || 0) + 1;
        throw locked();
      }
      return false;
    }
    Object.assign(u, { fails: 0, locks: 0, locked: 0 });
    return true;
  };
  const checkPassword = (pw) => {
    if (!pw || pw.length < 12) throw new E(400, 'Password must be at least 12 characters.');
    if (['change-me-now', 'changeme', 'password', 'admin-demo-1'].includes(pw.toLowerCase())) throw new E(400, 'That is the example password from the setup guide. Choose your own.');
    if (/^(.)\1+$/.test(pw)) throw new E(400, 'That password is too easy to guess.');
  };

  route('POST', /^\/login$/, (q, b) => {
    if (b.mobile !== undefined) {
      const k = key10(normPhone(b.mobile));
      if (!k || !b.pin) throw new E(400, 'Enter your mobile number and PIN.');
      const u = db.users.find((x) => x.mobile && key10(x.mobile) === k);
      if (!u || !u.active || !u.pin) throw new E(401, 'Wrong mobile number or PIN.');
      if (!tryPin(u, b.pin)) throw new E(401, 'Wrong mobile number or PIN.');
      db.me = u.id;
      db.loginAt = Date.now();
      log(u.id, 'login', 'Logged in', { subject: u.id });
      return { user: pub(u) };
    }
    const u = db.users.find((x) => x.username.toLowerCase() === String(b.username || '').trim().toLowerCase());
    if (!u || !u.active || !u.password || u.password !== b.password) throw new E(401, 'Wrong username or password.');
    if (u.role !== 'admin') throw new E(403, 'Salespeople log in with their mobile number and PIN. Ask your admin for your PIN.');
    db.me = u.id;
    db.loginAt = Date.now();
    log(u.id, 'login', 'Logged in', { subject: u.id });
    return { user: pub(u) };
  });
  route('POST', /^\/logout$/, () => { db.me = null; return { ok: true }; });
  route('GET', /^\/me$/, () => ({ user: pub(me()), config: { today: today(), timezone: TZ, country_code: CC } }));
  route('POST', /^\/me\/pin$/, (q, b) => {
    const u = me();
    if (u.role !== 'sales') throw new E(400, 'Admins log in with a password. Change it under Change password.');
    if (!u.pin || !tryPin(u, b.current)) throw new E(400, 'Current PIN is wrong.');
    checkPin(b.next, u.mobile);
    if (b.next === b.current) throw new E(400, 'Pick a PIN different from the current one.');
    u.pin = b.next;
    return { ok: true };
  });
  // The admin's own mobile and PIN login (same rules as src/app.js).
  route('POST', /^\/me\/pin-login$/, (q, b) => {
    const u = me();
    if (u.role !== 'admin') throw new E(400, 'Change your PIN under Change PIN.');
    const fresh = Date.now() - (db.loginAt || 0) < 15 * 60 * 1000;
    if (b.password || !(fresh && !u.pin)) {
      if (!b.password) throw new E(400, 'Enter your current password.');
      if (b.password !== u.password) throw new E(400, 'Current password is wrong.');
    }
    const mobile = loginMobile(b.mobile, u.id);
    checkPin(b.pin, mobile);
    log(u.id, 'user.pin', u.pin ? 'Changed their mobile and PIN login' : 'Set up mobile and PIN login', { subject: u.id });
    Object.assign(u, { mobile, pin: String(b.pin), fails: 0, locks: 0, locked: 0 });
    return { user: pub(u) };
  });
  route('DELETE', /^\/me\/pin-login$/, () => {
    const u = me();
    if (u.role !== 'admin') throw new E(400, 'Only an admin can turn off PIN login.');
    if (u.pin) {
      Object.assign(u, { pin: null, fails: 0, locks: 0, locked: 0 });
      log(u.id, 'user.pin', 'Turned off mobile and PIN login', { subject: u.id });
    }
    return { user: pub(u) };
  });
  route('POST', /^\/me\/password$/, (q, b) => {
    const u = me();
    if (u.role !== 'admin') throw new E(400, 'You log in with a PIN. Change it under Change PIN.');
    if (b.current !== u.password) throw new E(400, 'Current password is wrong.');
    checkPassword(b.next);
    u.password = b.next;
    return { ok: true };
  });

  route('GET', /^\/meta$/, (q) => {
    const u = me();
    const isAdmin = u.role === 'admin';
    const myCity = u.city || null;
    const inCity = db.leads.filter((l) => isAdmin || !myCity || same(l.city, myCity));
    const group = (keyFn, pick) => {
      const m = new Map();
      for (const l of inCity) {
        const k = keyFn(l);
        if (!k) continue;
        const e = m.get(k.toLowerCase()) || { ...pick(l), n: 0 };
        e.n++;
        m.set(k.toLowerCase(), e);
      }
      return [...m.values()].sort((a, b) => b.n - a.n);
    };
    const areas = group((l) => l.area && `${l.city}|${l.area}`, (l) => ({ city: l.city, area: l.area }));
    const subAreas = group((l) => l.sub_area && `${l.city}|${l.area}|${l.sub_area}`, (l) => ({ city: l.city, area: l.area, sub_area: l.sub_area }));
    const mine = scoped(q);
    const otherTypes = [...new Set(mine.map((l) => l.business_type).filter((t) => t && !TYPES.includes(t)))];
    const cityCount = new Map();
    for (const c of [...db.users.map((x) => x.city), ...db.leads.map((l) => l.city)].filter(Boolean)) {
      const e = cityCount.get(c.toLowerCase()) || { v: c, n: 0 };
      e.n++;
      cityCount.set(c.toLowerCase(), e);
    }
    const cities = isAdmin
      ? db.cities || [...cityCount.values()].sort((a, b) => b.n - a.n).map((e) => e.v)
      : [...new Set([myCity, ...mine.map((l) => l.city)].filter(Boolean))];
    const last = db.leads.filter((l) => l.created_by === u.id && l.area).sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id))[0];
    const o = {
      statuses: STATUSES, business_types: TYPES, other_types: otherTypes, lost_reasons: LOST_REASONS, cities, areas, sub_areas: subAreas,
      me: { city: myCity, last_city: last ? last.city : null, last_area: last ? last.area : null },
    };
    if (isAdmin) o.users = db.users.map((x) => ({ id: x.id, name: x.name, role: x.role, city: x.city, active: !!x.active }));
    return o;
  });

  route('PUT', /^\/cities$/, (q, b) => {
    const a = admin();
    if (!Array.isArray(b.cities)) throw new E(400, 'Send the list of cities.');
    const list = [];
    for (const c of b.cities) {
      const name = clean(str(c, 80));
      if (name && !list.some((x) => x.toLowerCase() === name.toLowerCase())) list.push(name);
    }
    if (list.length > 100) throw new E(400, 'Keep the list to 100 cities.');
    const before = db.cities || citiesInUse();
    const lc = (x) => x.toLowerCase();
    const removed = before.filter((c) => !list.some((x) => lc(x) === lc(c)));
    for (const c of removed) {
      const who = db.users.filter((x) => x.active && x.role === 'sales' && x.city && lc(x.city) === lc(c)).map((x) => x.name).sort();
      if (who.length) throw new E(400, `${who.join(', ')} ${who.length === 1 ? 'works' : 'work'} in ${c}. Give them another city first.`);
    }
    const added = list.filter((c) => !before.some((x) => lc(x) === lc(c)));
    db.cities = list;
    const said = [added.length ? `added ${added.join(', ')}` : '', removed.length ? `removed ${removed.join(', ')}` : ''].filter(Boolean);
    if (said.length) log(a.id, 'cities', `Changed the city list: ${said.join('; ')}`);
    return { cities: list };
  });
  route('GET', /^\/leads$/, (q) => {
    const t = today();
    let rows = scoped(q);
    const s = (q.get('q') || '').trim().toLowerCase();
    if (s) {
      const digits = s.replace(/\D/g, '');
      rows = rows.filter((l) =>
        ['business_name', 'owner_name', 'manager_name', 'staff_name', 'city', 'area', 'sub_area', 'business_type'].some((k) => (l[k] || '').toLowerCase().includes(s)) ||
        (digits.length >= 4 && PHONES.some((k) => (l[k] || '').includes(digits)))
      );
    }
    if (q.get('city')) rows = rows.filter((l) => same(l.city, q.get('city')));
    if (q.get('area')) rows = rows.filter((l) => same(l.area, q.get('area')));
    if (q.get('type')) rows = rows.filter((l) => same(l.business_type, q.get('type')));
    const due = q.get('due');
    const fd = (l) => l.next_followup_date;
    if (due === 'overdue') rows = rows.filter((l) => fd(l) && fd(l) < t);
    if (due === 'today') rows = rows.filter((l) => fd(l) === t);
    if (due === 'tomorrow') rows = rows.filter((l) => fd(l) === addDays(t, 1));
    if (due === 'week') rows = rows.filter((l) => fd(l) && fd(l) >= t && fd(l) <= addDays(t, 6));
    if (due === 'none') rows = rows.filter((l) => !fd(l));
    // Hot / Warm / Cold, or 'none' for leads before Setup that nobody has rated yet.
    const temp = q.get('temp');
    const tempOk = (l) => (['hot', 'warm', 'cold'].includes(temp) ? temperature(l, t) === temp
      : temp === 'none' ? !temperature(l, t) && TEMP_STAGES.includes(l.status) : true);
    const st = q.get('status');
    const stageOk = STATUSES.includes(stageKey(st)) ? (l) => l.status === stageKey(st)
      : STAGE_GROUPS[st] ? (l) => STAGE_GROUPS[st].includes(l.status)
      : st === 'open' ? (l) => !DONE.includes(l.status) : () => true;
    // Counts for the stage tabs follow every filter except the stage itself; the Hot / Warm / Cold
    // counts, every filter except that one.
    const stageCounts = Object.fromEntries(STATUSES.map((x) => [x, rows.filter((l) => tempOk(l) && l.status === x).length]));
    const tempCounts = { hot: 0, warm: 0, cold: 0, none: 0 };
    for (const l of rows) if (stageOk(l) && TEMP_STAGES.includes(l.status)) tempCounts[temperature(l, t) || 'none']++;
    rows = rows.filter((l) => tempOk(l) && stageOk(l));
    const sorts = {
      recent: (a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : b.id - a.id),
      followup: (a, b) => (!fd(a) && !fd(b) ? a.business_name.localeCompare(b.business_name) : !fd(a) ? 1 : !fd(b) ? -1 : fuSort(a, b)),
      outlets: (a, b) => (a.outlets == null) - (b.outlets == null) || (b.outlets || 0) - (a.outlets || 0) || a.business_name.localeCompare(b.business_name),
      amount: (a, b) => (a.quote_amount == null) - (b.quote_amount == null) || (b.quote_amount || 0) - (a.quote_amount || 0) || a.business_name.localeCompare(b.business_name),
      name: (a, b) => a.business_name.localeCompare(b.business_name),
      stuck: (a, b) => (a.stage_since === b.stage_since ? a.business_name.localeCompare(b.business_name) : a.stage_since < b.stage_since ? -1 : 1),
      created: (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id),
      // Hottest first: Setup, Hot, Warm, Cold, then the rest; the freshest answer first within each.
      hot: (a, b) => hotRank(a) - hotRank(b) || (b.interest_date || '').localeCompare(a.interest_date || '') || sorts.followup(a, b),
    };
    const hotRank = (l) => (l.status === 'converted' ? 0 : { hot: 1, warm: 2, cold: 3 }[temperature(l, t)] || 4);
    rows = [...rows].sort(sorts[q.get('sort')] || sorts.recent);
    const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 200);
    const offset = Math.max(Number(q.get('offset')) || 0, 0);
    return { total: rows.length, leads: rows.slice(offset, offset + limit).map(out), today: t, stage_counts: stageCounts, temp_counts: tempCounts };
  });

  route('GET', /^\/leads\/duplicates$/, (q) => {
    const u = me();
    const keys = (q.get('phones') || '').split(',').map((p) => key10(normPhone(p))).filter(Boolean);
    const ex = Number(q.get('exclude')) || 0;
    const hits = db.leads.filter((l) => l.id !== ex && PHONES.some((k) => keys.includes(key10(l[k]))));
    if (u.role === 'admin') return { mine: hits.map(out), others: 0 };
    const mine = hits.filter((l) => l.owner_id === u.id);
    return { mine: mine.map((l) => ({ id: l.id, business_name: l.business_name, area: l.area, city: l.city })), others: hits.length - mine.length };
  });

  route('POST', /^\/leads$/, (q, b) => {
    const u = me();
    const t = day();
    const data = parseLead(b, false);
    onePhone(data);
    const owner = u.role === 'admin' && b.owner_id ? activeUser(b.owner_id).id : u.id;
    data.city = cityFor(u, owner, u.role === 'admin' ? listedCity(data.city) : data.city);
    snapPlace(data);
    const visit = b.visit ? parseAct(b.visit, t, { firstVisit: true }) : null;
    if (visit) {
      checkStage(visit.status_after, visit, data);
      checkNextStep(data, visit, t);
    } else checkStage(data.status, data);
    if (data.status !== 'not_interested') data.lost_reason = null;
    const addedOn = u.role === 'admin' && visit && visit.date < t ? visit.date : t;
    const l = blankLead({ ...data, owner_id: owner, created_by: u.id, created_date: addedOn, stage_since: addedOn });
    db.leads.push(l);
    if (visit) record(l, u.id, visit);
    log(u.id, 'lead.add', `Added ${l.business_name}${owner !== u.id ? ` for ${out(l).salesperson}` : ''}`, { lead: l.id });
    return { lead: out(l) };
  });
  route('GET', /^\/leads\/(\d+)$/, (q, b, id) => {
    const l = getLead(id);
    const res = { lead: out(l), interactions: history(l), today: today() };
    if (me().role === 'admin') res.changes = auditRows((e) => e.lead_id === l.id).slice(0, 50);
    return res;
  });
  route('PATCH', /^\/leads\/(\d+)$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    const c = parseLead(b, true);
    if (b.owner_id !== undefined) {
      if (u.role !== 'admin') throw new E(403, 'Only the admin can reassign leads.');
      c.owner_id = activeUser(b.owner_id).id;
    }
    if (u.role !== 'admin' && u.city) delete c.city;
    if (c.city && String(c.city).toLowerCase() !== String(l.city || '').toLowerCase()) c.city = listedCity(c.city);
    if (c.area && c.city === undefined) c.city = l.city;
    snapPlace(c);
    if (c.status === l.status) delete c.status;
    if (c.status) throw new E(400, 'Use "Move stage" to change the stage, so the reason is kept in history.');
    const st = l.status;
    checkStage(st, { ...l, ...c });
    if (st !== 'not_interested') c.lost_reason = null;
    onePhone({ ...l, ...c });
    const { owner_id: moved, ...rest } = diff(l, c);
    const before = out(l).salesperson;
    Object.assign(l, c, { updated_at: nowIso() });
    if (Object.keys(rest).length) log(u.id, 'lead.edit', `Changed ${listWords(Object.keys(rest).map((k) => FIELD_WORDS[k] || k))} on ${l.business_name}`, { lead: l.id, details: rest });
    if (moved) log(u.id, 'lead.reassign', `Moved ${l.business_name} from ${before} to ${out(l).salesperson}`, { lead: l.id, details: { salesperson: [before, out(l).salesperson] } });
    return { lead: out(l) };
  });
  route('DELETE', /^\/leads\/(\d+)$/, (q, b, id) => {
    admin();
    const l = getLead(id);
    const its = db.acts.filter((a) => a.lead_id === l.id);
    db.trash.unshift({ lead: l, acts: its, deleted_at: nowIso(), deleted_by: me().id });
    db.leads = db.leads.filter((x) => x !== l);
    db.acts = db.acts.filter((a) => a.lead_id !== l.id);
    log(me().id, 'lead.delete', `Deleted ${l.business_name}`, { lead: l.id });
    return { ok: true };
  });
  route('POST', /^\/leads\/(\d+)\/interactions$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    const parsed = parseAct(b, day());
    if (parsed.met_with && !parsed.met_name) parsed.met_name = l[`${parsed.met_with}_name`] || null;
    const old = olderVisit(l, parsed);
    const a = old || parsed;
    checkStage(a.status_after, a, l);
    if (!old) checkNextStep(l, a, day());
    if (a.status_after && a.status_after !== l.status) logStage(u, l, a.status_after);
    record(l, u.id, a);
    return { lead: out(l), interactions: history(l) };
  });
  function logStage(u, l, status) {
    log(u.id, 'lead.stage', `Moved ${l.business_name} from ${LABELS[l.status]} to ${LABELS[status]}`, { lead: l.id, details: { stage: [LABELS[l.status], LABELS[status]] } });
  }
  route('POST', /^\/leads\/(\d+)\/stage$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    const status = stageKey(b.status);
    if (!STATUSES.includes(status)) throw new E(400, 'Unknown status.');
    if (status === l.status) throw new E(400, `The stage is already ${LABELS[status]}.`);
    const comment = str(b.comment, 2000);
    if (!comment) throw new E(400, 'Add a short note on why it is moving.');
    const extra = { quote_amount: amount(b.quote_amount), lost_reason: status === 'not_interested' ? clean(str(b.lost_reason, 200)) : null };
    checkStage(status, extra, l);
    const t = day();
    const done = DONE.includes(status);
    // A follow-up sent with the move replaces the lead's; Setup needs its date and time.
    const given = b.next_followup_date ? parseFu(b, t) : null;
    const keep = done ? parseFu({}, t) : {
      next_followup_date: l.next_followup_date, next_followup_time: l.next_followup_time,
      next_followup_type: l.next_followup_type, next_followup_note: l.next_followup_note,
    };
    const fu = given || keep;
    if (status === 'converted') {
      if (!given) throw new E(400, 'Pick the setup date.');
      if (!given.next_followup_time) throw new E(400, 'Pick the setup time.');
    } else if (!done) {
      if (!fu.next_followup_date) throw new E(400, 'Pick the next follow-up date.');
      if (given) checkWindow({ ...l, status }, given.next_followup_date, t);
    }
    logStage(u, l, status);
    record(l, u.id, { kind: 'note', date: t, met_with: null, met_name: null, comment, status_after: status, ...extra, ...fu, latitude: null, longitude: null });
    return { lead: out(l), interactions: history(l) };
  });
  route('POST', /^\/leads\/(\d+)\/followup$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    const t = day();
    const fu = parseFu(b, t);
    const reason = str(b.reason, 300);
    const open = !DONE.includes(l.status);
    if (open && !fu.next_followup_date) throw new E(400, l.status === 'converted' ? 'Pick the setup date.' : 'Pick the next follow-up date.');
    if (l.status === 'converted' && !fu.next_followup_time) throw new E(400, 'Pick the setup time.');
    // Past a Hot or Warm lead's window, the answer steps down (Hot to Interested or Maybe later, Warm to Maybe later).
    const temp = temperature(l, t);
    let interest = null;
    if (b.interest) {
      const allowed = temp === 'hot' ? ['interested', 'deciding', 'maybe'] : temp === 'warm' ? ['maybe'] : [];
      if (!allowed.includes(b.interest)) throw new E(400, 'That answer can only step a Hot or Warm lead down.');
      interest = b.interest;
    }
    if (open) checkWindow(interest ? { status: l.status, interest, interest_date: t } : l, fu.next_followup_date, t, { reschedule: true });
    const from = l.next_followup_date ? `from ${when(l.next_followup_date, l.next_followup_time)} ` : '';
    const what = l.status === 'converted' ? 'Setup' : 'Follow-up';
    const comment = (fu.next_followup_date
      ? `${from ? `${what} moved ${from}to` : `${what} set for`} ${when(fu.next_followup_date, fu.next_followup_time)}`
      : `${what} cancelled`) + (interest ? `. Now ${SAID[interest]}` : '') + (reason ? `: ${reason}` : '');
    record(l, u.id, { kind: 'note', date: t, met_with: null, met_name: null, comment, status_after: null, interest, ...fu, latitude: null, longitude: null });
    return { lead: out(l), interactions: history(l) };
  });

  route('GET', /^\/dashboard$/, (q) => {
    const u = me();
    const t = today();
    const tom = addDays(t, 1);
    const leads = scoped(q);
    const list = (fn) => leads.filter((l) => l.next_followup_date && fn(l.next_followup_date)).sort(rankSort(t)).map(out);
    const counts = {};
    for (const l of leads) {
      const f = l.next_followup_date;
      if (f && f >= addDays(t, 2) && f <= addDays(t, 7)) counts[f] = (counts[f] || 0) + 1;
    }
    const pipeline = Object.fromEntries(STATUSES.map((s) => [s, leads.filter((l) => l.status === s).length]));
    const pipelineValue = Object.fromEntries(STATUSES.map((s) => [s, leads.filter((l) => l.status === s).reduce((a, l) => a + (l.quote_amount || 0), 0)]));
    const reasonCount = new Map();
    for (const l of leads.filter((x) => x.status === 'not_interested')) {
      const r = l.lost_reason || 'No reason given';
      const e = reasonCount.get(r.toLowerCase()) || { reason: r, n: 0 };
      e.n++;
      reasonCount.set(r.toLowerCase(), e);
    }
    const lostReasons = [...reasonCount.values()].sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason));
    // Same as src/app.js: overdue 30+ days in an open stage is Lost touch; open leads with no date have
    // no next step (Setup leads first).
    const isCold = (l) => l.next_followup_date && l.next_followup_date < addDays(t, -COLD_DAYS) && COLD_STAGES.includes(l.status);
    const noNext = leads
      .filter((l) => !l.next_followup_date && !DONE.includes(l.status))
      .sort((a, b) => (b.status === 'converted') - (a.status === 'converted') || (a.last_contact_date || a.created_date || '').localeCompare(b.last_contact_date || b.created_date || '') || a.id - b.id);
    const ids = new Set(leads.map((l) => l.id));
    const wk0 = weekStart(t);
    const movesWeek = Object.fromEntries(STATUSES.map((x) => [x, 0]));
    for (const a of db.acts) {
      if (ids.has(a.lead_id) && a.date >= wk0 && a.date <= t && a.status_from && a.status_after && a.status_after !== a.status_from) movesWeek[a.status_after]++;
    }
    const o = {
      today: t,
      tomorrow: tom,
      pipeline,
      pipeline_value: pipelineValue,
      moves_week: movesWeek,
      lost_reasons: lostReasons,
      overdue: leads.filter((l) => l.next_followup_date && l.next_followup_date < t && !isCold(l)).sort(rankSort(t)).map(out),
      cold: leads.filter(isCold).sort(rankSort(t)).map(out),
      cold_days: COLD_DAYS,
      no_next: noNext.slice(0, 5).map(out),
      no_next_count: noNext.length,
      due_today: list((d) => d === t),
      due_tomorrow: list((d) => d === tom),
      next_days: Object.keys(counts).sort().map((date) => ({ date, n: counts[date] })),
      activity: activity(ownerOf(q), t),
      totals: { leads: leads.length, converted: leads.filter(won).length, interested: leads.filter((l) => l.status === 'interested').length },
    };
    if (u.role === 'admin') {
      o.backup_warning = backupStatus().warning;
      const wk = weekStart(t);
      o.team = db.users
        .filter((x) => x.active)
        .sort((a, b) => (a.role === 'admin') - (b.role === 'admin') || a.name.localeCompare(b.name))
        .map((x) => {
          const acts = db.acts.filter((a) => a.user_id === x.id);
          const own = db.leads.filter((l) => l.owner_id === x.id);
          return {
            id: x.id, name: x.name, role: x.role,
            visits_today: acts.filter((a) => a.kind === 'visit' && a.date === t).length,
            calls_today: acts.filter((a) => a.kind === 'call' && a.date === t).length,
            new_today: db.leads.filter((l) => !l.import_id && l.created_by === x.id && l.created_date === t).length,
            visits_week: acts.filter((a) => a.kind === 'visit' && a.date >= wk && a.date <= t).length,
            due_today: own.filter((l) => l.next_followup_date === t).length,
            overdue: own.filter((l) => l.next_followup_date && l.next_followup_date < t).length,
            leads: own.length,
            converted: own.filter(won).length,
          };
        });
    }
    return o;
  });

  // Same counting rules as src/reports.js: visits, calls and new leads for whoever logged them;
  // moves, wins, the funnel and money for the lead's salesperson.
  route('GET', /^\/reports$/, (q) => {
    const t = today();
    const PATH = ['interested', 'quotation_sent', 'closing', 'converted', 'onboarded'];
    const WON = ['converted', 'onboarded'];
    let from = isDate(q.get('from')) ? q.get('from') : t.slice(0, 8) + '01';
    let to = isDate(q.get('to')) ? q.get('to') : t;
    if (to > t) to = t;
    if (from > to) [from, to] = [to, from];
    const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
    if (span(from, to) >= 366) from = addDays(to, -365);
    const owner = ownerOf(q);
    const inRange = (d) => d >= from && d <= to;
    const leadOf = (id) => db.leads.find((l) => l.id === id);
    const blank = (id) => ({ id, visits: 0, calls: 0, days_active: 0, new_leads: 0,
      moved: Object.fromEntries([...PATH.slice(1), 'not_interested'].map((s) => [s, 0])), won: 0, won_value: 0, open_quotes: 0, open_value: 0, demos: 0, demo_won: 0,
      temp: { hot: 0, warm: 0, cold: 0, none: 0 }, hot_said: 0, hot_won: 0,
      followups: { on_time: 0, late: 0, not_done: 0 }, setups_scheduled: 0, setups_done: 0 });
    const people = new Map();
    const person = (id) => { if (!people.has(id)) people.set(id, blank(id)); return people.get(id); };
    const daily = new Map();
    const worked = new Set();
    for (const a of db.acts) {
      if (!inRange(a.date) || (a.kind !== 'visit' && a.kind !== 'call') || (owner && a.user_id !== owner)) continue;
      const x = person(a.user_id);
      x[a.kind === 'visit' ? 'visits' : 'calls']++;
      if (!worked.has(a.user_id + '|' + a.date)) { worked.add(a.user_id + '|' + a.date); x.days_active++; }
      const d = daily.get(a.date) || { date: a.date, visits: 0, calls: 0 };
      d[a.kind === 'visit' ? 'visits' : 'calls']++;
      daily.set(a.date, d);
    }
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(daily.get(d) || { date: d, visits: 0, calls: 0 });
    for (const l of db.leads) if (!l.import_id && inRange(l.created_date) && l.created_by && (!owner || l.created_by === owner)) person(l.created_by).new_leads++;
    const mine = (l) => l && (!owner || l.owner_id === owner);
    const movedSeen = new Set();
    const wonSeen = new Set();
    const lost = new Map();
    for (const a of db.acts) {
      const l = leadOf(a.lead_id);
      if (!inRange(a.date) || !mine(l) || !a.status_after) continue;
      if (a.status_from && a.status_after !== a.status_from) {
        const k = `${l.id}|${a.status_after}`;
        if (!movedSeen.has(k) && a.status_after in person(l.owner_id).moved) { movedSeen.add(k); person(l.owner_id).moved[a.status_after]++; }
      }
      if (WON.includes(a.status_after) && !WON.includes(a.status_from) && !wonSeen.has(l.id)) {
        wonSeen.add(l.id);
        person(l.owner_id).won++;
        person(l.owner_id).won_value += l.quote_amount || 0;
      }
      if (a.status_after === 'not_interested' && a.status_from !== 'not_interested') {
        const r = a.lost_reason || 'No reason given';
        const e = lost.get(r.toLowerCase()) || { reason: r, ids: new Set() };
        e.ids.add(l.id);
        lost.set(r.toLowerCase(), e);
      }
    }
    const pipeline = { quotation_sent: { n: 0, value: 0 }, closing: { n: 0, value: 0 } };
    for (const l of db.leads) {
      if (!mine(l) || !(l.status in pipeline)) continue;
      pipeline[l.status].n++;
      pipeline[l.status].value += l.quote_amount || 0;
      person(l.owner_id).open_quotes++;
      person(l.owner_id).open_value += l.quote_amount || 0;
    }
    // Demos (same as src/reports.js).
    const isWon = (l) => l && (l.status === 'converted' || l.status === 'onboarded');
    const demoWon = new Map();
    for (const a of db.acts) {
      if (a.demo !== 'done' || !inRange(a.date) || (owner && a.user_id !== owner)) continue;
      const l = db.leads.find((x) => x.id === a.lead_id);
      if (!l) continue;
      person(a.user_id).demos++;
      if (isWon(l)) { const k = a.user_id + ':' + l.id; if (!demoWon.has(k)) { demoWon.set(k, 1); person(a.user_id).demo_won++; } }
    }
    const demoEffect = { with_demo: { leads: 0, won: 0 }, without_demo: { leads: 0, won: 0 } };
    for (const l of db.leads) {
      if (!mine(l)) continue;
      const acts = db.acts.filter((a) => a.lead_id === l.id);
      if (!acts.some((a) => inRange(a.date) && (a.kind === 'visit' || a.kind === 'call'))) continue;
      const said = acts.filter((a) => a.demo && a.date <= to);
      if (!said.length) continue;
      const g = said.some((a) => a.demo === 'done') ? demoEffect.with_demo : demoEffect.without_demo;
      g.leads++;
      if (isWon(l)) g.won++;
    }
    const funnel = { added: 0, reached: Object.fromEntries(PATH.slice(1).map((s) => [s, 0])), not_interested: 0 };
    for (const l of db.leads) {
      if (l.import_id || !inRange(l.created_date) || !mine(l)) continue;
      funnel.added++;
      const seen = [l.status, ...db.acts.filter((a) => a.lead_id === l.id && a.status_after).map((a) => a.status_after)];
      const furthest = Math.max(...seen.map((s) => PATH.indexOf(s)));
      for (let k = 1; k <= furthest; k++) funnel.reached[PATH[k]]++;
      if (l.status === 'not_interested') funnel.not_interested++;
    }
    // ---------- Hot, Warm, Cold; follow-ups on time; setups (same as src/reports.js) ----------
    const temps = { hot: 0, warm: 0, cold: 0, none: 0 };
    for (const l of db.leads) {
      if (!mine(l) || !TEMP_STAGES.includes(l.status)) continue;
      const k = temperature(l, t) || 'none';
      temps[k]++;
      person(l.owner_id).temp[k]++;
    }
    // The whole story of each of my leads that has an interaction matching `keep`, oldest first.
    const story = (keep) => db.leads.filter(mine).map((l) => {
      const list = db.acts.filter((a) => a.lead_id === l.id).sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
      return list.some(keep) ? { l, list } : null;
    }).filter(Boolean);
    const isWin = (a) => WON.includes(a.status_after) && !WON.includes(stageKey(a.status_from));
    const hotWon = { said: 0, won_in_week: 0 };
    for (const { l, list } of story((a) => a.interest === 'ready' && inRange(a.date))) {
      const first = list.find((a) => a.interest === 'ready' && inRange(a.date));
      hotWon.said++;
      person(l.owner_id).hot_said++;
      const end = addDays(first.date, HOT_DAYS - 1);
      if (list.some((a) => isWin(a) && a.date >= first.date && a.date <= end)) { hotWon.won_in_week++; person(l.owner_id).hot_won++; }
    }
    const hotAgain = db.leads.filter((l) => mine(l) && !WON.includes(l.status)).map((l) => {
      const said = db.acts.filter((a) => a.lead_id === l.id && a.interest === 'ready');
      return { id: l.id, business_name: l.business_name, status: l.status, salesperson: out(l).salesperson, times: said.length,
        last: said.reduce((m, a) => (a.date > m ? a.date : m), '') };
    }).filter((x) => x.times >= 3).sort((a, b) => b.times - a.times || b.last.localeCompare(a.last)).slice(0, 20);
    // Follow-ups due in the range: on time, late (after the day, or moved once the day had passed),
    // or not done yet; moving a date before it is due just replans it.
    const onTime = { on_time: 0, late: 0, not_done: 0, by_temp: {} };
    for (const { l, list } of story((a) => a.next_followup_date && inRange(a.next_followup_date))) {
      let plan = null;
      let said = { interest: null, interest_date: null };
      let status = null;
      const close = (what) => {
        if (plan && inRange(plan.date)) {
          onTime[what]++;
          const b = (onTime.by_temp[plan.badge] = onTime.by_temp[plan.badge] || { on_time: 0, late: 0, not_done: 0 });
          b[what]++;
          person(l.owner_id).followups[what]++;
        }
        plan = null;
      };
      for (const a of list) {
        status = stageKey(a.status_after || a.status_from || status);
        if (a.kind !== 'note') { if (plan) close(a.date <= plan.date ? 'on_time' : 'late'); }
        else if (plan && a.next_followup_date !== plan.date) { if (a.date > plan.date) close('late'); else plan = null; }
        if (a.interest) said = { interest: a.interest, interest_date: a.date };
        if (a.next_followup_date && (!plan || plan.date !== a.next_followup_date)) {
          plan = { date: a.next_followup_date, badge: status === 'converted' ? 'setup' : temperature({ status, ...said }, a.next_followup_date) || 'none' };
        }
        if (!a.next_followup_date && (a.kind !== 'note' || a.status_after)) plan = null;
      }
      if (plan && plan.date < t) close('not_done');
    }
    const setups = { scheduled: 0, done: 0, avg_days: null, pushed: [] };
    const doneDays = [];
    for (const { l, list } of story((a) => (a.status_after === 'converted' || a.status_after === 'onboarded') && inRange(a.date))) {
      let since = null;
      list.forEach((a, k) => {
        if (a.status_after === 'converted' && (k === 0 || stageKey(a.status_from) !== 'converted')) {
          since = a.date;
          if (inRange(a.date)) { setups.scheduled++; person(l.owner_id).setups_scheduled++; }
        }
        if (a.status_after === 'onboarded' && a.status_from !== 'onboarded' && inRange(a.date)) {
          setups.done++;
          person(l.owner_id).setups_done++;
          if (since) doneDays.push(daysBetween(since, a.date));
        }
      });
    }
    if (doneDays.length) setups.avg_days = Math.round((doneDays.reduce((n, d) => n + d, 0) / doneDays.length) * 10) / 10;
    setups.pushed = db.leads.filter((l) => mine(l) && l.status === 'converted').map((l) => ({
      id: l.id, business_name: l.business_name, salesperson: out(l).salesperson, next_followup_date: l.next_followup_date,
      times: db.acts.filter((a) => a.lead_id === l.id && a.kind === 'note' && !a.status_after && a.status_from === 'converted' && a.next_followup_date && a.date >= l.stage_since).length,
    })).filter((x) => x.times >= 2).sort((a, b) => b.times - a.times || a.business_name.localeCompare(b.business_name)).slice(0, 20);

    if (!owner) for (const u of db.users) if (u.active && u.role === 'sales') person(u.id);
    const rows = [...people.values()].map((x) => {
      const u = db.users.find((y) => y.id === x.id) || { name: 'Unknown', role: 'sales', active: false };
      return { ...x, name: u.name, role: u.role, active: !!u.active };
    }).sort((a, b) => (a.role === 'admin') - (b.role === 'admin') || b.visits + b.calls - (a.visits + a.calls) || a.name.localeCompare(b.name));
    const sum = (k) => rows.reduce((n, x) => n + x[k], 0);
    return {
      from, to, today: t,
      owner: owner ? { id: owner, name: (db.users.find((u) => u.id === owner) || {}).name || null } : null,
      days,
      people: rows,
      totals: { visits: sum('visits'), calls: sum('calls'), new_leads: sum('new_leads'), won: sum('won'), won_value: sum('won_value'), demos: sum('demos'),
        moved: Object.fromEntries(Object.keys(blank(0).moved).map((s) => [s, rows.reduce((n, x) => n + x.moved[s], 0)])) },
      pipeline,
      funnel,
      demo_effect: demoEffect,
      lost_reasons: [...lost.values()].map((e) => ({ reason: e.reason, n: e.ids.size })).sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason)),
      temps,
      hot_won: hotWon,
      hot_again: hotAgain,
      followups: onTime,
      setups,
    };
  });


  // ---------- import from Excel (same rules as src/import.js, from the shared src/import-core.js) ----------
  let upload = null;
  async function readSheetHere(file) {
    const S = window.RiteSheet;
    const b = new Uint8Array(await file.arrayBuffer());
    S.checkFile(b, file.name);
    if (!S.isZip(b)) return S.tidy(S.csvRows(S.decodeText(b)));
    if (typeof DecompressionStream === 'undefined') throw new E(400, 'This browser cannot open .xlsx files in the preview. Save the sheet as .csv and try that.');
    const texts = new Map();
    let total = 0;
    for (const [name, f] of S.zipEntries(b)) {
      if (!/\.(xml|rels)$/.test(name)) continue;
      let data = f.data;
      if (f.method === 8) {
        try {
          data = new Uint8Array(await new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        } catch { throw new E(400, 'The Excel file is damaged.'); }
      }
      total += data.length;
      if (total > S.MAX_UNZIPPED) throw new E(400, 'The Excel file is too large.');
      texts.set(name, new TextDecoder().decode(data));
    }
    return S.tidy(S.xlsxRows((n) => (texts.has(n) ? texts.get(n) : null)));
  }
  route('POST', /^\/import\/upload$/, async (q, b) => {
    admin();
    const file = b.__file;
    if (!file) throw new E(400, 'Choose a file.');
    if (file.size > 8 * 1024 * 1024) throw new E(413, 'Request is too large.');
    const sheet = window.RiteImport.prepare(await readSheetHere(file));
    upload = { token: Math.random().toString(36).slice(2), name: file.name || 'sheet', header: sheet.header, rows: sheet.rows };
    return { token: upload.token, file_name: upload.name, header: sheet.header, header_row: sheet.header_row, rows: sheet.rows.length,
      sample: sheet.sample, mapping: sheet.mapping, fields: window.RiteImport.FIELDS };
  });
  const importPlan = (b) => {
    admin();
    if (!upload || b.token !== upload.token) throw new E(410, 'That upload has expired. Choose the file again.');
    return window.RiteImport.planImport({
      header: upload.header, rows: upload.rows, body: b, today: today(),
      team: db.users.map((u) => ({ id: u.id, name: u.name, mobile: u.mobile, city: u.city, role: u.role, active: !!u.active })),
      leads: db.leads.map((l) => ({ ...l, salesperson: (db.users.find((u) => u.id === l.owner_id) || {}).name })),
      statusLabels: LABELS,
      phone: { normalize: normPhone, valid: (p) => { const n = String(p || '').replace(/\D/g, '').length; return !p || (n >= 7 && n <= 15); }, key: key10 },
      checkLead: (l) => parseLead(l, false),
      snap: snapPlace,
    });
  };
  route('POST', /^\/import\/check$/, (q, b) => {
    const I = window.RiteImport;
    const p = importPlan(b);
    const show = [...p.rows.filter((r) => r.state !== 'ready'), ...p.rows.filter((r) => r.state === 'ready').slice(0, 5)];
    return { counts: I.summary(p), rows: show.slice(0, 300).map(I.view), stage_values: p.stage_values, salesperson_values: p.salesperson_values };
  });
  route('POST', /^\/import\/commit$/, (q, b) => {
    const p = importPlan(b);
    const ready = p.rows.filter((r) => r.state === 'ready');
    if (!ready.length) throw new E(400, 'No rows are ready to import.');
    const t = today();
    const imp = { id: db.imports.length + 1, at: nowIso(), user_id: me().id, file_name: upload.name, added: ready.length, skipped: p.rows.length - ready.length, undone_at: null };
    db.imports.push(imp);
    for (const r of ready) {
      const l = blankLead({ ...r.lead, owner_id: r.owner_id, created_by: me().id, created_date: t, stage_since: r.last_contact_date || t,
        last_contact_date: r.last_contact_date, next_followup_date: r.next_followup_date, next_followup_type: r.next_followup_date ? 'visit' : null, import_id: imp.id,
        interest: r.interest || null, interest_date: r.interest ? r.last_contact_date || t : null });
      db.leads.push(l);
      if (r.comment) {
        db.acts.push({ id: ++db.n.a, lead_id: l.id, user_id: me().id, kind: 'note', date: t, met_with: null, met_name: null, comment: r.comment,
          status_after: null, status_from: l.status, quote_amount: null, lost_reason: null, interest: null, created_at: nowIso() });
      }
    }
    const owner = b.owner_id ? (db.users.find((u) => u.id === Number(b.owner_id)) || {}).name : null;
    log(me().id, 'import', `Imported ${ready.length} lead${ready.length === 1 ? '' : 's'} from ${upload.name}${owner ? ` for ${owner}` : ''}${imp.skipped ? ` (${imp.skipped} skipped)` : ''}`);
    upload = null;
    return { import_id: imp.id, added: ready.length, ...window.RiteImport.summary(p) };
  });
  route('GET', /^\/imports$/, () => {
    admin();
    return { imports: db.imports.slice().reverse().map((x) => ({ ...x, user_name: (db.users.find((u) => u.id === x.user_id) || {}).name,
      still_there: db.leads.filter((l) => l.import_id === x.id).length })) };
  });
  route('POST', /^\/imports\/(\d+)\/undo$/, (q, b, id) => {
    admin();
    const imp = db.imports.find((x) => x.id === Number(id));
    if (!imp) throw new E(404, 'Import not found.');
    const untouched = (l) => {
      const its = db.acts.filter((a) => a.lead_id === l.id);
      return l.updated_at === l.created_at && its.length <= 1 && its.every((a) => a.kind === 'note' && !a.status_after);
    };
    const gone = db.leads.filter((l) => l.import_id === imp.id && untouched(l)).map((l) => l.id);
    db.leads = db.leads.filter((l) => !gone.includes(l.id));
    db.acts = db.acts.filter((a) => !gone.includes(a.lead_id));
    const kept = db.leads.filter((l) => l.import_id === imp.id).length;
    imp.undone_at = nowIso();
    log(me().id, 'import.undo', `Undid the import of ${imp.file_name}: removed ${gone.length} lead${gone.length === 1 ? '' : 's'}${kept ? `, kept ${kept} already worked on` : ''}`);
    return { removed: gone.length, kept };
  });

  route('GET', /^\/plan$/, (q) => {
    const t = today();
    const from = isDate(q.get('from')) ? q.get('from') : t;
    const days = Math.min(Math.max(Number(q.get('days')) || 14, 1), 62);
    const to = addDays(from, days - 1);
    const leads = scoped(q);
    const items = leads.filter((l) => l.next_followup_date && l.next_followup_date >= from && l.next_followup_date <= to).sort(rankSort(t)).map(out);
    const overdue = from <= t ? leads.filter((l) => l.next_followup_date && l.next_followup_date < t).sort(rankSort(t)).map(out) : [];
    const list = [];
    for (let i = 0; i < days; i++) {
      const date = addDays(from, i);
      list.push({ date, items: items.filter((l) => l.next_followup_date === date) });
    }
    return { today: t, from, to, overdue, days: list };
  });

  route('GET', /^\/users$/, () => {
    admin();
    const users = [...db.users].sort((a, b) => b.active - a.active || (b.role === 'admin') - (a.role === 'admin') || a.name.localeCompare(b.name));
    return { users: users.map((u) => ({ ...pub(u), lead_count: db.leads.filter((l) => l.owner_id === u.id).length })) };
  });
  route('POST', /^\/users$/, (q, b) => {
    admin();
    const name = str(b.name, 100);
    if (!name) throw new E(400, 'Name is required.');
    const role = b.role === 'admin' ? 'admin' : 'sales';
    let username = str(b.username, 40);
    if (username || role === 'admin') {
      if (!username || !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw new E(400, 'Username: 3–40 letters, numbers, dots, dashes or underscores.');
      if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new E(400, 'That username is taken.');
    }
    const city = snapPlace({ city: listedCity(clean(str(b.city, 80))) }).city;
    let id;
    if (role === 'sales') {
      const mobile = loginMobile(b.mobile);
      if (!city) throw new E(400, 'Choose the city this salesperson works in.');
      checkPin(b.pin, mobile);
      id = addUser(name, username || autoUsername(name), null, role, mobile, city, b.pin);
    } else {
      const mobile = b.mobile ? loginMobile(b.mobile) : null;
      checkPassword(b.password);
      id = addUser(name, username, b.password, role, mobile, city, null);
    }
    return { user: pub(db.users.find((u) => u.id === id)) };
  });
  route('PATCH', /^\/users\/(\d+)$/, (q, b, id) => {
    const a = admin();
    const u = db.users.find((x) => x.id === Number(id));
    if (!u) throw new E(404, 'User not found.');
    if (u.id === a.id && b.password !== undefined) throw new E(400, 'Change your own password from My account.');
    if (u.id === a.id && (b.active === false || b.role === 'sales')) throw new E(400, "You can't deactivate or demote your own account.");
    const role = b.role !== undefined ? (b.role === 'admin' ? 'admin' : 'sales') : u.role;
    const c = {};
    if (b.mobile !== undefined) c.mobile = role === 'sales' || b.mobile ? loginMobile(b.mobile, u.id) : null;
    const mobile = c.mobile !== undefined ? c.mobile : u.mobile;
    // An admin's PIN belongs to the number they set it up with.
    if (role === 'admin' && u.pin && c.mobile !== undefined && key10(c.mobile || '') !== key10(u.mobile || '')) c.pin = null;
    if (b.city !== undefined) {
      const named = clean(str(b.city, 80));
      const same = named && String(named).toLowerCase() === String(u.city || '').toLowerCase();
      c.city = snapPlace({ city: same ? named : listedCity(named) }).city || null;
      if (!c.city && role === 'sales') throw new E(400, 'A salesperson needs a city.');
    }
    if (b.password !== undefined) {
      if (role !== 'admin') throw new E(400, 'Salespeople log in with a PIN, not a password.');
      checkPassword(b.password);
      c.password = b.password;
    }
    if (b.pin !== undefined) {
      if (role !== 'sales') throw new E(400, 'Admins set their own PIN from My account.');
      checkPin(b.pin, mobile);
      Object.assign(c, { pin: b.pin, fails: 0, locks: 0, locked: 0 });
    }
    if (role !== u.role) {
      if (role === 'admin') {
        if (!c.password) throw new E(400, 'Set a password for their admin login.');
        c.pin = null;
      } else {
        if (!(c.city !== undefined ? c.city : u.city)) throw new E(400, 'A salesperson needs a city.');
        if (c.mobile === undefined) loginMobile(u.mobile, u.id);
        if (!c.pin) throw new E(400, 'Set a PIN for their mobile login.');
        c.password = null;
      }
      c.role = role;
    }
    if (b.name !== undefined) {
      c.name = str(b.name, 100);
      if (!c.name) throw new E(400, 'Name is required.');
    }
    if (b.active !== undefined) c.active = b.active ? 1 : 0;
    Object.assign(u, c);
    return { user: pub(u) };
  });
  route('POST', /^\/users\/(\d+)\/reassign$/, (q, b, id) => {
    admin();
    const from = db.users.find((x) => x.id === Number(id));
    if (!from) throw new E(404, 'User not found.');
    const to = activeUser(b.to_user_id);
    if (to.id === from.id) throw new E(400, 'Pick a different person.');
    let moved = 0;
    for (const l of db.leads) if (l.owner_id === from.id) { l.owner_id = to.id; l.updated_at = nowIso(); moved++; }
    if (moved) log(me().id, 'lead.reassign_all', `Moved ${moved} lead${moved === 1 ? '' : 's'} from ${from.name} to ${to.name}`, { subject: from.id });
    return { moved };
  });

  // ---------- backups (the preview shows what a server without off-site backup looks like) ----------
  const backupState = { kept: [1, 2, 3].map((n) => ({ date: addDays(today(), -n) })), last_at: new Date(Date.now() - 22 * 36e5).toISOString() };
  const backupStatus = () => ({
    time: '02:00', last_at: backupState.last_at, last_size: 48213, targets: [], offsite_last_ok: null, offsite_last_try: null,
    offsite_last_error: null, warning: 'Backups are not sent off the server. If its disk fails, every lead is lost.',
    kept: backupState.kept.map((k) => ({ name: `rite-crm-${k.date}.db.gz`, date: k.date, size: 48213 })),
    keep_rule: 'the last 7 days, plus one a week for 8 weeks before that',
  });
  route('GET', /^\/backups$/, () => { admin(); return backupStatus(); });
  route('POST', /^\/backups\/run$/, () => {
    admin();
    if (!backupState.kept.some((k) => k.date === today())) backupState.kept.unshift({ date: today() });
    backupState.last_at = nowIso();
    log(me().id, 'backup.run', 'Made a backup');
    return backupStatus();
  });

  // ---------- activity log and deleted leads ----------
  const KINDS = { leads: (a) => a.startsWith('lead.') || a.startsWith('import'), team: (a) => a.startsWith('user.') || a === 'cities', logins: (a) => a.startsWith('login'),
    downloads: (a) => a.startsWith('export.') || a.startsWith('backup.') };
  const nameOf = (id) => (db.users.find((u) => u.id === id) || {}).name || null;
  const auditRows = (keep) => db.audit.filter(keep).sort((a, b) => b.id - a.id).map((e) => ({
    ...e, user_name: nameOf(e.user_id), subject_name: nameOf(e.subject_user_id),
    lead_exists: db.leads.some((l) => l.id === e.lead_id), lead_deleted: db.trash.some((t) => t.lead.id === e.lead_id),
  }));
  route('GET', /^\/audit$/, (q) => {
    admin();
    const person = Number(q.get('user'));
    const kind = KINDS[q.get('kind')];
    const lead = Number(q.get('lead'));
    const before = Number(q.get('before'));
    const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 200);
    const rows = auditRows((e) => (!person || e.user_id === person || e.subject_user_id === person) && (!kind || kind(e.action))
      && (!lead || e.lead_id === lead) && (!before || e.id < before));
    return { entries: rows.slice(0, limit), more: rows.length > limit };
  });
  route('GET', /^\/trash$/, () => {
    admin();
    return { leads: db.trash.map((t) => ({ lead_id: t.lead.id, business_name: t.lead.business_name, city: t.lead.city, area: t.lead.area,
      deleted_at: t.deleted_at, owner_id: t.lead.owner_id, salesperson: nameOf(t.lead.owner_id), deleted_by_name: nameOf(t.deleted_by),
      visits: t.acts.filter((a) => a.kind !== 'note').length })) };
  });
  route('POST', /^\/trash\/(\d+)\/restore$/, (q, b, id) => {
    admin();
    const t = db.trash.find((x) => x.lead.id === Number(id));
    if (!t) throw new E(404, 'That lead is not in the deleted list.');
    db.trash = db.trash.filter((x) => x !== t);
    db.leads.push(t.lead);
    db.acts.push(...t.acts);
    log(me().id, 'lead.restore', `Restored ${t.lead.business_name}`, { lead: t.lead.id });
    return { lead: out(t.lead) };
  });
  route('DELETE', /^\/trash\/(\d+)$/, (q, b, id) => {
    admin();
    const t = db.trash.find((x) => x.lead.id === Number(id));
    if (!t) throw new E(404, 'That lead is not in the deleted list.');
    db.trash = db.trash.filter((x) => x !== t);
    log(me().id, 'lead.purge', `Deleted ${t.lead.business_name} for good`, { lead: t.lead.id });
    return { ok: true };
  });

  // ---------- fetch interception ----------
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  const reply = (status, data, extra = {}) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } });

  // "No signal" switch: like the installed app's service worker, pages already opened are
  // answered from the copy kept on this phone (marked with the time it was kept); saves fail,
  // so the app keeps them in its outbox and sends them when the signal comes back.
  let noSignal = false;
  const keptCopy = new Map();
  // Saves already answered, by one-time key, so a save sent twice is only added once (as on the server).
  const answered = new Map();

  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) return realFetch(input, init);
    await new Promise((r) => setTimeout(r, 90));
    const u = new URL(url, 'https://demo.invalid');
    const path = u.pathname.slice(4);
    const method = (init.method || 'GET').toUpperCase();
    const headers = init.headers || {};
    if (noSignal) {
      const kept = method === 'GET' && keptCopy.get(url);
      if (kept) return new Response(kept.body, { status: 200, headers: { 'Content-Type': 'application/json', 'X-Rite-Saved-At': kept.at } });
      throw new TypeError('Failed to fetch');
    }
    const res = await answer(u, path, method, init, headers);
    if (method === 'GET' && res.status === 200) keptCopy.set(url, { body: await res.clone().text(), at: new Date().toISOString() });
    if (res.status === 401 || path === '/logout') keptCopy.clear();
    return res;
  };

  async function answer(u, path, method, init, headers) {
    const key = method === 'POST' && db.me ? headers['Idempotency-Key'] : null;
    const memo = key && `${db.me}:${key}`;
    if (memo && answered.has(memo)) return reply(...answered.get(memo), { 'Idempotent-Replay': 'true' });
    savedOn = headers['X-Saved-On'] || null;
    try {
      const res = await route1(u, path, method, init);
      if (memo && res.status < 300) answered.set(memo, [res.status, await res.clone().json()]);
      return res;
    } finally {
      savedOn = null;
    }
  }

  async function route1(u, path, method, init) {
    let body = {};
    if (init.body instanceof Blob) body = { __file: init.body };
    else {
      try { body = init.body ? JSON.parse(init.body) : {}; } catch { return reply(400, { error: 'Invalid request.' }); }
    }
    for (const [m, re, fn] of routes) {
      const hit = m === method && path.match(re);
      if (!hit) continue;
      try {
        return reply(method === 'POST' && /^\/(leads|users)$/.test(path) ? 201 : 200, await fn(u.searchParams, body, hit[1]));
      } catch (e) {
        const known = e instanceof E || (e.status && e.status < 500);
        if (!known) console.error(e);
        return reply(known ? e.status : 500, { error: known ? e.message : 'Something went wrong.' });
      }
    }
    return reply(404, { error: 'Not found.' });
  }

  const signalBar = document.createElement('div');
  signalBar.className = 'demo-net';
  const drawSignal = () => {
    signalBar.classList.toggle('is-off', noSignal);
    signalBar.innerHTML = noSignal
      ? '<span>Preview: <strong>no signal</strong>. Saves wait on the phone.</span><button type="button">Turn signal on</button>'
      : '<span>Preview: the phone has signal.</span><button type="button">Turn signal off</button>';
  };
  signalBar.addEventListener('click', (e) => {
    if (!e.target.closest('button')) return;
    noSignal = !noSignal;
    drawSignal();
    window.dispatchEvent(new Event(noSignal ? 'offline' : 'online'));
  });
  drawSignal();
  const placeBar = () => { if (document.body && !signalBar.isConnected) document.body.prepend(signalBar); };
  if (document.body) placeBar();
  else document.addEventListener('DOMContentLoaded', placeBar);

  // ---------- demo hints ----------
  const toast = (msg) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 3200);
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="/api/"]');
    if (a) {
      e.preventDefault();
      toast('Downloads work in the installed app, not in this preview.');
    }
  }, true);

  function addLoginHint() {
    const card = document.querySelector('.login-card');
    if (!card || card.querySelector('.demo-hint')) return;
    const box = document.createElement('div');
    box.className = 'demo-hint';
    box.innerHTML =
      '<p><strong>Preview with sample data.</strong> Pick who to log in as. Changes stay in this tab only and reset when you reload.</p>' +
      '<div class="demo-btns"><button type="button" class="btn secondary" data-as="admin">Admin (you)</button>' +
      '<button type="button" class="btn secondary" data-as="ravi">Ravi, salesperson (Mumbai)</button></div>' +
      '<p class="small muted">Salespeople: Ravi, mobile 98220 00001, PIN 482913. Priya (Pune), mobile 98220 00002, PIN 731846. ' +
      'Admin: tap "Admin? Log in with username and password", then admin / admin-demo-1. To switch, log out from My account (admin) or Me (salesperson).</p>';
    const fill = (who) => {
      const asAdmin = who === 'admin';
      let c = document.querySelector('.login-card');
      if (!!c.querySelector('[name=username]') !== asAdmin) {
        c.querySelector('#switch-login').click();
        c = document.querySelector('.login-card');
      }
      if (asAdmin) {
        c.querySelector('[name=username]').value = 'admin';
        c.querySelector('[name=password]').value = 'admin-demo-1';
      } else {
        c.querySelector('[name=mobile]').value = '98220 00001';
        c.querySelector('[name=pin]').value = '482913';
      }
      c.requestSubmit();
    };
    box.querySelectorAll('[data-as]').forEach((b) => b.addEventListener('click', () => fill(b.dataset.as)));
    card.appendChild(box);
  }
  new MutationObserver(addLoginHint).observe(document.documentElement, { childList: true, subtree: true });
})();
