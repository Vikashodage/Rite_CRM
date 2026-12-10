/* Demo only. Stands in for the Rite CRM server so the real app (public/app.js)
   can run as a single preview page with no backend. It answers the app's
   /api calls from sample data kept in this browser tab, following the same
   access rules as src/app.js. Nothing here is used by the real server. */
(() => {
  'use strict';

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
          setTimeout(() => ok({ coords: { latitude: 18.5074 + Math.random() / 200, longitude: 73.8077 + Math.random() / 200, accuracy: 18 } }), 600);
        },
      },
    });
  } catch { /* the app shows its own message */ }

  // ---------- helpers (same rules as src/util.js) ----------
  const TZ = 'Asia/Kolkata';
  const CC = '91';
  const dfmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = () => dfmt.format(new Date());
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

  const STATUSES = ['new', 'interested', 'converted', 'not_interested'];
  const MET = ['owner', 'manager', 'staff', 'other'];
  const TYPES = ['Retail shop', 'Wholesaler', 'Distributor', 'Kirana / grocery', 'Medical / pharmacy', 'Restaurant / hotel', 'Hardware', 'Electronics', 'Clothing / textiles', 'Salon / beauty', 'Office / company', 'Other'];

  // ---------- sample data ----------
  const db = { users: [], leads: [], acts: [], me: null, n: { u: 0, l: 0, a: 0 } };
  const addUser = (name, username, password, role, mobile) => {
    const u = { id: ++db.n.u, name, username, password, role, mobile, active: 1, created_at: nowIso() };
    db.users.push(u);
    return u.id;
  };
  (function seed() {
    addUser('Admin', 'admin', 'admin-demo-1', 'admin', null);
    const ravi = addUser('Ravi Patil', 'ravi', 'ravi-demo-1', 'sales', '9822000001');
    const priya = addUser('Priya Deshmukh', 'priya', 'priya-demo-1', 'sales', '9822000002');
    const t = today();
    const d = (n) => addDays(t, n);
    const rows = [
      [ravi, 'Sharma Electricals', 'Electronics', 'Pune', 'Kothrud', 'Rakesh Sharma', '9822011111', 'Wants a demo of the billing software. Asked to call after the 12th.', 'interested', d(0), 'call', 'Confirm demo time', -2],
      [ravi, 'Shree Ganesh Kirana', 'Kirana / grocery', 'Pune', 'Karve Nagar', 'Mahesh Kulkarni', '9822011112', 'Owner was busy. Manager said come back on Friday morning.', 'new', d(0), 'visit', 'Meet owner before 11 am', -3],
      [ravi, 'Om Sai Medical', 'Medical / pharmacy', 'Pune', 'Warje', 'Sunil Jadhav', '9822011113', 'Using a competitor, contract ends next month. Send rates on WhatsApp.', 'interested', d(1), 'call', 'Share rate card', -1],
      [ravi, 'Hotel Annapurna', 'Restaurant / hotel', 'Pune', 'Deccan', 'Vijay Shetty', '9822011114', 'Interested in 3 counters. Needs approval from partner.', 'interested', d(1), 'visit', 'Bring printed quote', -4],
      [ravi, 'Patil Hardware', 'Hardware', 'Pune', 'Kothrud', 'Anil Patil', '9822011115', 'Asked for a callback in the evening.', 'new', d(-2), 'call', null, -6],
      [ravi, 'Gupta Garments', 'Clothing / textiles', 'Pune', 'Laxmi Road', 'Rajesh Gupta', '9822011116', 'Signed up for the annual plan.', 'converted', null, null, null, -8],
      [ravi, 'New Bharat Traders', 'Wholesaler', 'Pune', 'Market Yard', 'Imran Shaikh', '9822011117', 'Wants pricing for 5 branches.', 'interested', d(3), 'visit', 'Meet accounts head', -1],
      [ravi, 'Look Smart Salon', 'Salon / beauty', 'Pune', 'Aundh', 'Neha Joshi', '9822011118', 'Not interested right now, already has software.', 'not_interested', null, null, null, -5],
      [ravi, 'Kothari Paints', 'Hardware', 'Pune', 'Bibwewadi', 'Sanjay Kothari', '9822011119', 'Asked to visit again with a sample report.', 'interested', d(2), 'visit', 'Carry sample report', 0],
      [priya, 'Mahalaxmi Sweets', 'Retail shop', 'Mumbai', 'Dadar', 'Prakash More', '9833011111', 'Will decide after Diwali rush. Call next week.', 'new', d(0), 'call', null, -7],
      [priya, 'City Mobile Gallery', 'Electronics', 'Mumbai', 'Andheri West', 'Farhan Khan', '9833011112', 'Needs inventory module, asked for a demo at the shop.', 'interested', d(1), 'visit', 'Laptop demo', -2],
      [priya, 'Swami Distributors', 'Distributor', 'Mumbai', 'Bhiwandi', 'Kiran Shah', '9833011113', 'Spoke to manager, owner travelling.', 'new', d(-1), 'visit', 'Owner back on Monday', -9],
      [priya, 'Fresh Mart', 'Kirana / grocery', 'Mumbai', 'Borivali', 'Deepak Rao', '9833011114', 'Interested, comparing two quotes.', 'interested', d(4), 'call', null, -3],
      [priya, 'Royal Bakery', 'Retail shop', 'Mumbai', 'Bandra', 'Joseph D’Souza', '9833011115', 'Liked the demo video. Wants a call tomorrow.', 'interested', d(1), 'call', null, 0],
    ];
    for (const [owner, name, type, city, area, person, mobile, comment, status, next, nextType, note, ago] of rows) {
      const date = d(ago);
      const l = blankLead({
        owner_id: owner, business_name: name, business_type: type, status, city, area,
        owner_name: person, owner_mobile: mobile, next_followup_date: next, next_followup_type: nextType,
        next_followup_note: note, last_contact_date: date, created_by: owner, created_date: date,
      });
      db.leads.push(l);
      db.acts.push({ id: ++db.n.a, lead_id: l.id, user_id: owner, kind: 'visit', date, met_with: 'owner', met_name: person, comment, status_after: status, next_followup_date: next, next_followup_type: nextType, next_followup_note: note, latitude: null, longitude: null, created_at: nowIso() });
    }
  })();

  function blankLead(v) {
    const now = nowIso();
    return {
      id: ++db.n.l, owner_id: null, business_name: null, business_type: null, status: 'new', city: null, area: null,
      address: null, latitude: null, longitude: null, owner_name: null, owner_mobile: null, manager_name: null,
      manager_mobile: null, staff_name: null, staff_mobile: null, next_followup_date: null, next_followup_type: null,
      next_followup_note: null, last_contact_date: null, created_by: null, created_date: today(), created_at: now, updated_at: now,
      ...v,
    };
  }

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
    return { ...l, salesperson: (db.users.find((u) => u.id === l.owner_id) || {}).name, last_comment: last ? last.comment : null };
  };
  const history = (l) =>
    db.acts.filter((a) => a.lead_id === l.id).sort(byNew).map((a) => ({ ...a, user_name: (db.users.find((u) => u.id === a.user_id) || {}).name }));
  const pub = (u) => ({ id: u.id, name: u.name, username: u.username, mobile: u.mobile, role: u.role, active: !!u.active, created_at: u.created_at });
  const fuSort = (a, b) =>
    a.next_followup_date !== b.next_followup_date
      ? (a.next_followup_date < b.next_followup_date ? -1 : 1)
      : a.next_followup_type !== b.next_followup_type
        ? (a.next_followup_type === 'visit' ? -1 : 1)
        : a.business_name.localeCompare(b.business_name);

  // ---------- input parsing ----------
  function parseLead(b, partial) {
    const o = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
    const set = (k, fn) => { if (!partial || has(k)) o[k] = fn(b[k]); };
    set('business_name', (v) => str(v, 150));
    set('business_type', (v) => str(v, 80));
    set('status', (v) => {
      const s = v ? String(v) : 'new';
      if (!STATUSES.includes(s)) throw new E(400, 'Unknown status.');
      return s;
    });
    set('city', (v) => str(v, 80));
    set('area', (v) => str(v, 120));
    set('address', (v) => str(v, 300));
    set('latitude', (v) => (v === '' || v == null ? null : Number(v)));
    set('longitude', (v) => (v === '' || v == null ? null : Number(v)));
    for (const r of ['owner', 'manager', 'staff']) {
      set(`${r}_name`, (v) => str(v, 100));
      set(`${r}_mobile`, (v) => phone(v, `${r[0].toUpperCase()}${r.slice(1)} mobile`));
    }
    if ((!partial || has('business_name')) && !o.business_name) throw new E(400, 'Business name is required.');
    return o;
  }
  function parseFu(b, t) {
    const date = b.next_followup_date || null;
    if (!date) return { next_followup_date: null, next_followup_type: null, next_followup_note: null };
    if (!isDate(date)) throw new E(400, 'Next follow-up date is not a valid date.');
    if (date < t) throw new E(400, 'Next follow-up date is in the past.');
    return { next_followup_date: date, next_followup_type: b.next_followup_type === 'call' ? 'call' : 'visit', next_followup_note: str(b.next_followup_note, 300) };
  }
  function parseAct(b, t) {
    const kind = b.kind || 'visit';
    if (!['visit', 'call'].includes(kind)) throw new E(400, 'Log a visit or a call.');
    const date = b.date || t;
    if (!isDate(date)) throw new E(400, 'Visit date is not a valid date.');
    if (date > t) throw new E(400, "You can't log a visit in the future.");
    if (b.met_with && !MET.includes(b.met_with)) throw new E(400, 'Unknown contact person.');
    const comment = str(b.comment, 2000);
    if (!comment) throw new E(400, 'Write what they said.');
    if (b.status && !STATUSES.includes(b.status)) throw new E(400, 'Unknown status.');
    return {
      kind, date, met_with: b.met_with || null, met_name: str(b.met_name, 100), comment, status_after: b.status || null,
      ...parseFu(b, t), latitude: b.latitude ? Number(b.latitude) : null, longitude: b.longitude ? Number(b.longitude) : null,
    };
  }
  function record(l, userId, a) {
    db.acts.push({ id: ++db.n.a, lead_id: l.id, user_id: userId, created_at: nowIso(), ...a });
    l.next_followup_date = a.next_followup_date;
    l.next_followup_type = a.next_followup_type;
    l.next_followup_note = a.next_followup_note;
    if (a.kind !== 'note' && (!l.last_contact_date || l.last_contact_date <= a.date)) l.last_contact_date = a.date;
    if (a.status_after) l.status = a.status_after;
    l.updated_at = nowIso();
  }
  const onePhone = (l) => {
    if (!l.owner_mobile && !l.manager_mobile && !l.staff_mobile) throw new E(400, 'Add at least one mobile number.');
  };
  const activeUser = (id) => {
    const u = db.users.find((x) => x.id === Number(id));
    if (!u || !u.active) throw new E(400, 'Choose an active team member.');
    return u;
  };

  function activity(userId, t) {
    const count = (kind, from) => db.acts.filter((a) => a.kind === kind && a.date >= from && a.date <= t && (!userId || a.user_id === userId)).length;
    const fresh = (from) => db.leads.filter((l) => l.created_date >= from && l.created_date <= t && (!userId || l.created_by === userId)).length;
    const block = (from) => ({ visits: count('visit', from), calls: count('call', from), new_leads: fresh(from) });
    return { today: block(t), week: block(weekStart(t)), month: block(t.slice(0, 8) + '01') };
  }

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, fn) => routes.push([method, pattern, fn]);

  route('POST', /^\/login$/, (q, b) => {
    const u = db.users.find((x) => x.username.toLowerCase() === String(b.username || '').trim().toLowerCase());
    if (!u || !u.active || u.password !== b.password) throw new E(401, 'Wrong username or password.');
    db.me = u.id;
    return { user: pub(u) };
  });
  route('POST', /^\/logout$/, () => { db.me = null; return { ok: true }; });
  route('GET', /^\/me$/, () => ({ user: pub(me()), config: { today: today(), timezone: TZ, country_code: CC } }));
  route('POST', /^\/me\/password$/, (q, b) => {
    const u = me();
    if (b.current !== u.password) throw new E(400, 'Current password is wrong.');
    if (!b.next || b.next.length < 8) throw new E(400, 'Password must be at least 8 characters.');
    u.password = b.next;
    return { ok: true };
  });

  route('GET', /^\/meta$/, (q) => {
    const u = me();
    const leads = scoped(q);
    const uniq = (k) => [...new Set(leads.map((l) => l[k]).filter(Boolean))];
    const o = { statuses: STATUSES, business_types: [...new Set([...TYPES, ...uniq('business_type')])], cities: uniq('city'), areas: uniq('area') };
    if (u.role === 'admin') o.users = db.users.map((x) => ({ id: x.id, name: x.name, role: x.role, active: !!x.active }));
    return o;
  });

  route('GET', /^\/leads$/, (q) => {
    const t = today();
    let rows = scoped(q);
    const s = (q.get('q') || '').trim().toLowerCase();
    if (s) {
      const digits = s.replace(/\D/g, '');
      rows = rows.filter((l) =>
        ['business_name', 'owner_name', 'manager_name', 'staff_name', 'city', 'area', 'business_type'].some((k) => (l[k] || '').toLowerCase().includes(s)) ||
        (digits.length >= 4 && ['owner_mobile', 'manager_mobile', 'staff_mobile'].some((k) => (l[k] || '').includes(digits)))
      );
    }
    const st = q.get('status');
    if (STATUSES.includes(st)) rows = rows.filter((l) => l.status === st);
    else if (st === 'open') rows = rows.filter((l) => !['converted', 'not_interested'].includes(l.status));
    if (q.get('city')) rows = rows.filter((l) => (l.city || '').toLowerCase() === q.get('city').toLowerCase());
    const due = q.get('due');
    const fd = (l) => l.next_followup_date;
    if (due === 'overdue') rows = rows.filter((l) => fd(l) && fd(l) < t);
    if (due === 'today') rows = rows.filter((l) => fd(l) === t);
    if (due === 'tomorrow') rows = rows.filter((l) => fd(l) === addDays(t, 1));
    if (due === 'week') rows = rows.filter((l) => fd(l) && fd(l) >= t && fd(l) <= addDays(t, 6));
    if (due === 'none') rows = rows.filter((l) => !fd(l));
    const sorts = {
      recent: (a, b) => (a.updated_at < b.updated_at ? 1 : -1),
      followup: (a, b) => (!fd(a) && !fd(b) ? a.business_name.localeCompare(b.business_name) : !fd(a) ? 1 : !fd(b) ? -1 : fuSort(a, b)),
      name: (a, b) => a.business_name.localeCompare(b.business_name),
      created: (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id),
    };
    rows = [...rows].sort(sorts[q.get('sort')] || sorts.recent);
    const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 200);
    const offset = Math.max(Number(q.get('offset')) || 0, 0);
    return { total: rows.length, leads: rows.slice(offset, offset + limit).map(out), today: t };
  });

  route('GET', /^\/leads\/duplicates$/, (q) => {
    const u = me();
    const keys = (q.get('phones') || '').split(',').map((p) => key10(normPhone(p))).filter(Boolean);
    const ex = Number(q.get('exclude')) || 0;
    const hits = db.leads.filter((l) => l.id !== ex && ['owner_mobile', 'manager_mobile', 'staff_mobile'].some((k) => keys.includes(key10(l[k]))));
    if (u.role === 'admin') return { mine: hits.map(out), others: 0 };
    const mine = hits.filter((l) => l.owner_id === u.id);
    return { mine: mine.map((l) => ({ id: l.id, business_name: l.business_name, area: l.area, city: l.city })), others: hits.length - mine.length };
  });

  route('POST', /^\/leads$/, (q, b) => {
    const u = me();
    const t = today();
    const data = parseLead(b, false);
    onePhone(data);
    const owner = u.role === 'admin' && b.owner_id ? activeUser(b.owner_id).id : u.id;
    const visit = b.visit ? parseAct(b.visit, t) : null;
    const l = blankLead({ ...data, owner_id: owner, created_by: u.id, created_date: t });
    db.leads.push(l);
    if (visit) record(l, u.id, visit);
    return { lead: out(l) };
  });
  route('GET', /^\/leads\/(\d+)$/, (q, b, id) => {
    const l = getLead(id);
    return { lead: out(l), interactions: history(l), today: today() };
  });
  route('PATCH', /^\/leads\/(\d+)$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    const c = parseLead(b, true);
    if (b.owner_id !== undefined) {
      if (u.role !== 'admin') throw new E(403, 'Only the admin can reassign leads.');
      c.owner_id = activeUser(b.owner_id).id;
    }
    onePhone({ ...l, ...c });
    Object.assign(l, c, { updated_at: nowIso() });
    return { lead: out(l) };
  });
  route('DELETE', /^\/leads\/(\d+)$/, (q, b, id) => {
    admin();
    const l = getLead(id);
    db.leads = db.leads.filter((x) => x !== l);
    db.acts = db.acts.filter((a) => a.lead_id !== l.id);
    return { ok: true };
  });
  route('POST', /^\/leads\/(\d+)\/interactions$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    record(l, u.id, parseAct(b, today()));
    return { lead: out(l), interactions: history(l) };
  });
  route('POST', /^\/leads\/(\d+)\/followup$/, (q, b, id) => {
    const u = me();
    const l = getLead(id);
    const fu = parseFu(b, today());
    const reason = str(b.reason, 300);
    const from = l.next_followup_date ? `from ${pretty(l.next_followup_date)} ` : '';
    const comment = fu.next_followup_date
      ? `Follow-up moved ${from}to ${pretty(fu.next_followup_date)}${reason ? ': ' + reason : ''}`
      : `Follow-up cancelled${reason ? ': ' + reason : ''}`;
    record(l, u.id, { kind: 'note', date: today(), met_with: null, met_name: null, comment, status_after: null, ...fu, latitude: null, longitude: null });
    return { lead: out(l), interactions: history(l) };
  });

  route('GET', /^\/dashboard$/, (q) => {
    const u = me();
    const t = today();
    const tom = addDays(t, 1);
    const leads = scoped(q);
    const list = (fn) => leads.filter((l) => l.next_followup_date && fn(l.next_followup_date)).sort(fuSort).map(out);
    const counts = {};
    for (const l of leads) {
      const f = l.next_followup_date;
      if (f && f >= addDays(t, 2) && f <= addDays(t, 7)) counts[f] = (counts[f] || 0) + 1;
    }
    const o = {
      today: t,
      tomorrow: tom,
      overdue: list((d) => d < t),
      due_today: list((d) => d === t),
      due_tomorrow: list((d) => d === tom),
      next_days: Object.keys(counts).sort().map((date) => ({ date, n: counts[date] })),
      activity: activity(ownerOf(q), t),
      totals: { leads: leads.length, converted: leads.filter((l) => l.status === 'converted').length, interested: leads.filter((l) => l.status === 'interested').length },
    };
    if (u.role === 'admin') {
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
            new_today: db.leads.filter((l) => l.created_by === x.id && l.created_date === t).length,
            visits_week: acts.filter((a) => a.kind === 'visit' && a.date >= wk && a.date <= t).length,
            due_today: own.filter((l) => l.next_followup_date === t).length,
            overdue: own.filter((l) => l.next_followup_date && l.next_followup_date < t).length,
            leads: own.length,
            converted: own.filter((l) => l.status === 'converted').length,
          };
        });
    }
    return o;
  });

  route('GET', /^\/plan$/, (q) => {
    const t = today();
    const from = isDate(q.get('from')) ? q.get('from') : t;
    const days = Math.min(Math.max(Number(q.get('days')) || 14, 1), 62);
    const to = addDays(from, days - 1);
    const leads = scoped(q);
    const items = leads.filter((l) => l.next_followup_date && l.next_followup_date >= from && l.next_followup_date <= to).sort(fuSort).map(out);
    const overdue = from <= t ? leads.filter((l) => l.next_followup_date && l.next_followup_date < t).sort(fuSort).map(out) : [];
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
    const username = str(b.username, 40);
    if (!name) throw new E(400, 'Name is required.');
    if (!username || !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw new E(400, 'Username: 3–40 letters, numbers, dots, dashes or underscores.');
    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new E(400, 'That username is taken.');
    if (!b.password || b.password.length < 8) throw new E(400, 'Password must be at least 8 characters.');
    const id = addUser(name, username, b.password, b.role === 'admin' ? 'admin' : 'sales', phone(b.mobile, 'Mobile'));
    return { user: pub(db.users.find((u) => u.id === id)) };
  });
  route('PATCH', /^\/users\/(\d+)$/, (q, b, id) => {
    const a = admin();
    const u = db.users.find((x) => x.id === Number(id));
    if (!u) throw new E(404, 'User not found.');
    if (u.id === a.id && (b.active === false || b.role === 'sales')) throw new E(400, "You can't deactivate or demote your own account.");
    if (b.name !== undefined) u.name = str(b.name, 100) || u.name;
    if (b.mobile !== undefined) u.mobile = phone(b.mobile, 'Mobile');
    if (b.role !== undefined) u.role = b.role === 'admin' ? 'admin' : 'sales';
    if (b.active !== undefined) u.active = b.active ? 1 : 0;
    if (b.password !== undefined) {
      if (!b.password || b.password.length < 8) throw new E(400, 'Password must be at least 8 characters.');
      u.password = b.password;
    }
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
    return { moved };
  });

  // ---------- fetch interception ----------
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) return realFetch(input, init);
    await new Promise((r) => setTimeout(r, 90));
    const u = new URL(url, 'https://demo.invalid');
    const path = u.pathname.slice(4);
    const method = (init.method || 'GET').toUpperCase();
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { return reply(400, { error: 'Invalid request.' }); }
    for (const [m, re, fn] of routes) {
      const hit = m === method && path.match(re);
      if (!hit) continue;
      try {
        return reply(method === 'POST' && /^\/(leads|users)$/.test(path) ? 201 : 200, fn(u.searchParams, body, hit[1]));
      } catch (e) {
        if (!(e instanceof E)) console.error(e);
        return reply(e.status || 500, { error: e instanceof E ? e.message : 'Something went wrong.' });
      }
    }
    return reply(404, { error: 'Not found.' });
  };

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
      toast('Excel export and backup download work in the installed app, not in this preview.');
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
      '<button type="button" class="btn secondary" data-as="ravi">Ravi, salesperson</button></div>' +
      '<p class="small muted">Admin password: admin-demo-1. Ravi: ravi-demo-1. To switch, log out from My account (admin) or Me (salesperson).</p>';
    box.querySelectorAll('[data-as]').forEach((b) =>
      b.addEventListener('click', () => {
        const who = b.dataset.as;
        card.querySelector('[name=username]').value = who;
        card.querySelector('[name=password]').value = `${who}-demo-1`;
        card.requestSubmit();
      })
    );
    card.appendChild(box);
  }
  new MutationObserver(addLoginHint).observe(document.documentElement, { childList: true, subtree: true });
})();
