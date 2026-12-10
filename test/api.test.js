'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createApp, ensureAdmin } = require('../src/app');
const U = require('../src/util');

let server;
let base;
let db;

before(async () => {
  db = openDb(':memory:');
  await ensureAdmin(db, { ADMIN_USERNAME: 'boss', ADMIN_PASSWORD: 'boss-password-1' });
  const app = createApp({ db });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
});

/** Minimal client that keeps its own session cookie. */
function client() {
  let cookie = '';
  async function call(method, path, body, { csrf = true } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (csrf) headers['X-Requested-With'] = 'rite-crm';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + '/api' + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  return {
    get: (p, o) => call('GET', p, undefined, o),
    post: (p, b, o) => call('POST', p, b ?? {}, o),
    patch: (p, b, o) => call('PATCH', p, b, o),
    del: (p, o) => call('DELETE', p, undefined, o),
    login: async (username, password) => {
      const r = await call('POST', '/login', { username, password });
      assert.equal(r.status, 200, `login ${username}: ${JSON.stringify(r.data)}`);
      return r;
    },
  };
}

const today = U.today();
const tomorrow = U.addDays(today, 1);

const admin = client();
const ravi = client();
const priya = client();
let raviId;
let priyaId;
let raviLead;
let priyaLead;

test('admin logs in and creates two salespeople', async () => {
  await admin.login('boss', 'boss-password-1');
  const a = await admin.post('/users', { name: 'Ravi', username: 'ravi', password: 'ravi-pass-123', mobile: '98765 43210' });
  assert.equal(a.status, 201);
  raviId = a.data.user.id;
  const b = await admin.post('/users', { name: 'Priya', username: 'priya', password: 'priya-pass-123' });
  assert.equal(b.status, 201);
  priyaId = b.data.user.id;
  await ravi.login('ravi', 'ravi-pass-123');
  await priya.login('priya', 'priya-pass-123');
});

test('wrong password is rejected', async () => {
  const c = client();
  const r = await c.post('/login', { username: 'ravi', password: 'nope-nope' });
  assert.equal(r.status, 401);
});

test('salesperson creates a lead with a first visit and a follow-up', async () => {
  const r = await ravi.post('/leads', {
    business_name: 'Sharma Electricals',
    business_type: 'Electronics',
    city: 'Pune',
    area: 'Kothrud',
    owner_name: 'Rakesh Sharma',
    owner_mobile: '+91 98220 11111',
    manager_mobile: '098220 22222',
    visit: {
      kind: 'visit',
      met_with: 'owner',
      met_name: 'Rakesh',
      comment: 'Wants a demo, call after the 12th',
      status: 'interested',
      next_followup_date: tomorrow,
      next_followup_type: 'call',
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  raviLead = r.data.lead;
  assert.equal(raviLead.owner_mobile, '+919822011111');
  assert.equal(raviLead.manager_mobile, '9822022222');
  assert.equal(raviLead.status, 'interested');
  assert.equal(raviLead.next_followup_date, tomorrow);
  assert.equal(raviLead.last_comment, 'Wants a demo, call after the 12th');

  const p = await priya.post('/leads', {
    business_name: 'Gupta Traders',
    city: 'Pune',
    area: 'Baner',
    owner_mobile: '9000000001',
    visit: { comment: 'Not now', next_followup_date: today, next_followup_type: 'visit' },
  });
  assert.equal(p.status, 201);
  priyaLead = p.data.lead;
});

test('a lead needs a business name and at least one phone number', async () => {
  assert.equal((await ravi.post('/leads', { business_name: '', owner_mobile: '9000000000' })).status, 400);
  assert.equal((await ravi.post('/leads', { business_name: 'No Phone Co' })).status, 400);
  assert.equal((await ravi.post('/leads', { business_name: 'Bad', owner_mobile: '12' })).status, 400);
});

test("salespeople cannot see each other's leads", async () => {
  // Direct read
  assert.equal((await priya.get(`/leads/${raviLead.id}`)).status, 404);
  assert.equal((await ravi.get(`/leads/${priyaLead.id}`)).status, 404);
  // Edit / log / reschedule
  assert.equal((await priya.patch(`/leads/${raviLead.id}`, { business_name: 'hacked' })).status, 404);
  assert.equal((await priya.post(`/leads/${raviLead.id}/interactions`, { comment: 'x' })).status, 404);
  assert.equal((await priya.post(`/leads/${raviLead.id}/followup`, { next_followup_date: tomorrow })).status, 404);
  // Lists
  const list = await priya.get('/leads');
  assert.deepEqual(list.data.leads.map((l) => l.id), [priyaLead.id]);
  // ?owner= is ignored for salespeople
  const sneaky = await priya.get(`/leads?owner=${raviId}`);
  assert.deepEqual(sneaky.data.leads.map((l) => l.id), [priyaLead.id]);
  // Dashboard and plan
  const dash = await priya.get(`/dashboard?owner=${raviId}`);
  assert.equal(dash.data.due_tomorrow.length, 0);
  assert.equal(dash.data.team, undefined);
  const plan = await priya.get('/plan');
  const planIds = plan.data.days.flatMap((d) => d.items.map((l) => l.id));
  assert.ok(!planIds.includes(raviLead.id));
  // Meta does not leak the team list
  const meta = await priya.get('/meta');
  assert.equal(meta.data.users, undefined);
});

test('duplicate check warns without revealing the other lead', async () => {
  const r = await priya.get('/leads/duplicates?phones=9822011111');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.mine, []);
  assert.equal(r.data.others, 1);
  const own = await ravi.get('/leads/duplicates?phones=98220%2011111');
  assert.equal(own.data.mine.length, 1);
  assert.equal(own.data.mine[0].business_name, 'Sharma Electricals');
});

test('salespeople cannot use admin functions', async () => {
  assert.equal((await ravi.get('/users')).status, 403);
  assert.equal((await ravi.post('/users', { name: 'x', username: 'xxx', password: 'xxxxxxxx' })).status, 403);
  assert.equal((await ravi.get('/export/leads.csv')).status, 403);
  assert.equal((await ravi.get('/backup')).status, 403);
  assert.equal((await ravi.del(`/leads/${raviLead.id}`)).status, 403);
  assert.equal((await ravi.patch(`/leads/${raviLead.id}`, { owner_id: priyaId })).status, 403);
});

test('admin sees everyone and can filter by salesperson', async () => {
  const all = await admin.get('/leads');
  assert.equal(all.data.total, 2);
  const onlyRavi = await admin.get(`/leads?owner=${raviId}`);
  assert.deepEqual(onlyRavi.data.leads.map((l) => l.id), [raviLead.id]);
  assert.equal((await admin.get(`/leads/${priyaLead.id}`)).status, 200);
  const dash = await admin.get('/dashboard');
  assert.equal(dash.data.due_tomorrow.length, 1);
  assert.equal(dash.data.due_today.length, 1);
  const raviRow = dash.data.team.find((t) => t.id === raviId);
  assert.equal(raviRow.visits_today, 1);
  assert.equal(raviRow.new_today, 1);
});

test("dashboard shows today's and tomorrow's follow-ups", async () => {
  const d = await ravi.get('/dashboard');
  assert.equal(d.status, 200);
  assert.equal(d.data.today, today);
  assert.deepEqual(d.data.due_tomorrow.map((l) => l.id), [raviLead.id]);
  assert.equal(d.data.due_today.length, 0);
  assert.equal(d.data.activity.today.visits, 1);
  assert.equal(d.data.activity.today.new_leads, 1);
  const p = await priya.get('/dashboard');
  assert.deepEqual(p.data.due_today.map((l) => l.id), [priyaLead.id]);
});

test('logging a call updates the next follow-up and keeps history', async () => {
  const next = U.addDays(today, 5);
  const r = await ravi.post(`/leads/${raviLead.id}/interactions`, {
    kind: 'call',
    comment: 'Asked for price list',
    next_followup_date: next,
    next_followup_type: 'visit',
    next_followup_note: 'Carry price list',
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.lead.next_followup_date, next);
  assert.equal(r.data.lead.next_followup_type, 'visit');
  assert.equal(r.data.interactions.length, 2);
  assert.equal(r.data.lead.last_comment, 'Asked for price list');
  const d = await ravi.get('/dashboard');
  assert.equal(d.data.due_tomorrow.length, 0);
  assert.equal(d.data.activity.today.calls, 1);
});

test('follow-up dates cannot be in the past; visits cannot be in the future', async () => {
  const past = await ravi.post(`/leads/${raviLead.id}/interactions`, {
    comment: 'x',
    next_followup_date: U.addDays(today, -1),
  });
  assert.equal(past.status, 400);
  const future = await ravi.post(`/leads/${raviLead.id}/interactions`, { comment: 'x', date: tomorrow });
  assert.equal(future.status, 400);
});

test('rescheduling is recorded as a note', async () => {
  const r = await ravi.post(`/leads/${raviLead.id}/followup`, { next_followup_date: tomorrow, reason: 'Shop closed' });
  assert.equal(r.status, 200);
  assert.equal(r.data.lead.next_followup_date, tomorrow);
  assert.match(r.data.interactions[0].comment, /^Follow-up moved from .+ to .+: Shop closed$/);
  // Notes don't count as visits or calls
  const d = await ravi.get('/dashboard');
  assert.equal(d.data.activity.today.visits, 1);
  assert.equal(d.data.activity.today.calls, 1);
});

test('requests without the app header are blocked', async () => {
  const r = await ravi.post('/leads', { business_name: 'x', owner_mobile: '9000000000' }, { csrf: false });
  assert.equal(r.status, 403);
});

test('admin can reassign leads; the old owner loses access', async () => {
  const r = await admin.post(`/users/${priyaId}/reassign`, { to_user_id: raviId });
  assert.equal(r.status, 200);
  assert.equal(r.data.moved, 1);
  assert.equal((await priya.get(`/leads/${priyaLead.id}`)).status, 404);
  assert.equal((await ravi.get(`/leads/${priyaLead.id}`)).status, 200);
});

test('deactivating a user signs them out immediately', async () => {
  const r = await admin.patch(`/users/${priyaId}`, { active: false });
  assert.equal(r.status, 200);
  assert.equal((await priya.get('/me')).status, 401);
  const again = client();
  const login = await again.post('/login', { username: 'priya', password: 'priya-pass-123' });
  assert.equal(login.status, 401);
});

test('admin cannot lock themselves out', async () => {
  const me = await admin.get('/me');
  const r = await admin.patch(`/users/${me.data.user.id}`, { active: false });
  assert.equal(r.status, 400);
});

test('CSV export works for admin and neutralises formulas', async () => {
  await ravi.post('/leads', { business_name: '=HYPERLINK("x")', owner_mobile: '9111111111' });
  const r = await admin.get('/export/leads.csv');
  assert.equal(r.status, 200);
  assert.match(r.data, /Sharma Electricals/);
  assert.match(r.data, /"'=HYPERLINK\(""x""\)"/);
});

test('admin can delete a lead', async () => {
  const r = await admin.del(`/leads/${priyaLead.id}`);
  assert.equal(r.status, 200);
  assert.equal((await admin.get(`/leads/${priyaLead.id}`)).status, 404);
});

test('changing password signs out other sessions', async () => {
  const phone2 = client();
  await phone2.login('ravi', 'ravi-pass-123');
  const r = await ravi.post('/me/password', { current: 'ravi-pass-123', next: 'ravi-new-pass-1' });
  assert.equal(r.status, 200);
  assert.equal((await phone2.get('/me')).status, 401);
  assert.equal((await ravi.get('/me')).status, 200);
});

test('phone normalisation', () => {
  assert.equal(U.normalizePhone('098765 43210'), '9876543210');
  assert.equal(U.normalizePhone('+91 98765-43210'), '+919876543210');
  assert.equal(U.normalizePhone('919876543210'), '+919876543210');
  assert.equal(U.normalizePhone('0091 98765 43210'), '+919876543210');
  assert.equal(U.phoneKey('+919876543210'), '9876543210');
  assert.equal(U.weekStart('2026-12-10'), '2026-12-07');
  assert.equal(U.weekStart('2026-12-13'), '2026-12-07');
});
