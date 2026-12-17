'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createApp, ensureAdmin, resetAdminPassword } = require('../src/app');
const { createLoginLimiter, hashPin, verifyPin, hashPassword } = require('../src/auth');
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
function client(at) {
  let cookie = '';
  async function call(method, path, body, { csrf = true, headers: extra = {}, raw = false } = {}) {
    const headers = { ...extra };
    if (cookie) headers.Cookie = cookie;
    if (csrf) headers['X-Requested-With'] = 'rite-crm';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch((at || base) + '/api' + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = raw ? Buffer.from(await res.arrayBuffer()) : type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  return {
    get: (p, o) => call('GET', p, undefined, o),
    post: (p, b, o) => call('POST', p, b ?? {}, o),
    patch: (p, b, o) => call('PATCH', p, b, o),
    put: (p, b, o) => call('PUT', p, b, o),
    del: (p, o) => call('DELETE', p, undefined, o),
    login: async (username, password) => {
      const r = await call('POST', '/login', { username, password });
      assert.equal(r.status, 200, `login ${username}: ${JSON.stringify(r.data)}`);
      return r;
    },
    upload: async (p, buf, name) => {
      const headers = { 'X-Requested-With': 'rite-crm', 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) };
      if (cookie) headers.Cookie = cookie;
      const res = await fetch((at || base) + '/api' + p, { method: 'POST', headers, body: buf });
      return { status: res.status, data: await res.json() };
    },
    pinLogin: async (mobile, pin) => {
      const r = await call('POST', '/login', { mobile, pin });
      assert.equal(r.status, 200, `login ${mobile}: ${JSON.stringify(r.data)}`);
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
  const noCity = await admin.post('/users', { name: 'X', mobile: '9000000001', pin: '482913' });
  assert.equal(noCity.status, 400, 'a salesperson must have a city');
  const a = await admin.post('/users', { name: 'Ravi Patil', mobile: '98765 43210', city: 'Mumbai', pin: '482913' });
  assert.equal(a.status, 201);
  assert.equal(a.data.user.city, 'Mumbai');
  assert.equal(a.data.user.username, 'ravi', 'username made from the name');
  assert.equal(a.data.user.has_pin, true);
  raviId = a.data.user.id;
  const b = await admin.post('/users', { name: 'Priya', mobile: '+91 91234 56780', city: ' pune ', pin: '731846' });
  assert.equal(b.data.user.city, 'pune');
  assert.equal(b.status, 201);
  priyaId = b.data.user.id;
  // The mobile number can be typed any way.
  await ravi.pinLogin('+91 98765-43210', '482913');
  await priya.pinLogin('091234 56780', '731846');
});

test('wrong PIN is rejected; salespeople need a mobile and a hard PIN', async () => {
  const c = client();
  assert.equal((await c.post('/login', { mobile: '9876543210', pin: '000001' })).status, 401);
  assert.equal((await c.post('/login', { mobile: '9999999999', pin: '482913' })).status, 401, 'unknown number');
  assert.equal((await c.post('/login', { username: 'ravi', password: 'nope-nope' })).status, 401);
  const add = (body) => admin.post('/users', { name: 'Sunil', city: 'Mumbai', ...body });
  assert.match((await add({ mobile: '9876543210', pin: '371946' })).data.error, /Ravi Patil already uses this mobile/);
  assert.match((await add({ mobile: '022 2857 1234', pin: '371946' })).data.error, /10-digit mobile/);
  assert.match((await add({ pin: '371946' })).data.error, /10-digit mobile/);
  for (const pin of ['123456', '111111', '987654', '121212', '456456', '431122']) {
    assert.match((await add({ mobile: '9876431122', pin })).data.error, /too easy/, pin);
  }
  assert.match((await add({ mobile: '9876431122', pin: '12345' })).data.error, /exactly 6 digits/);
  assert.match((await add({ mobile: '9876431122', pin: 'abcdef' })).data.error, /exactly 6 digits/);
  assert.equal((await admin.post('/users', { name: 'New Admin', role: 'admin', password: 'short' })).status, 400, 'admins need a username and password');
});

test('five wrong PINs lock the account until the admin resets the PIN', async () => {
  const u = await admin.post('/users', { name: 'Lock Test', mobile: '9811122233', city: 'Mumbai', pin: '582914' });
  assert.equal(u.status, 201);
  const c = client();
  for (let i = 0; i < 4; i++) assert.equal((await c.post('/login', { mobile: '9811122233', pin: '000101' })).status, 401);
  const fifth = await c.post('/login', { mobile: '9811122233', pin: '000101' });
  assert.equal(fifth.status, 429);
  assert.match(fifth.data.error, /Try again in 15 minutes, or ask your admin to reset your PIN/);
  assert.equal((await c.post('/login', { mobile: '9811122233', pin: '582914' })).status, 429, 'locked even with the right PIN');
  const listed = (await admin.get('/users')).data.users.find((x) => x.id === u.data.user.id);
  assert.equal(listed.pin_locked, true);
  assert.equal((await admin.patch(`/users/${u.data.user.id}`, { pin: '693027' })).status, 200);
  await c.pinLogin('9811122233', '693027');
  // Tries sent all at once still stop at the limit.
  const d = client();
  const burst = await Promise.all(Array.from({ length: 12 }, () => d.post('/login', { mobile: '9811122233', pin: '000101' })));
  assert.ok(burst.filter((r) => r.status === 401).length <= 4, burst.map((r) => r.status).join(','));
  await admin.patch(`/users/${u.data.user.id}`, { active: false });
});

test('admins use a password, salespeople a PIN; changing role needs the new one', async () => {
  const u = await admin.post('/users', { name: 'Meena Rao', mobile: '9822334455', city: 'Pune', pin: '815273' });
  const id = u.data.user.id;
  assert.equal(u.data.user.username, 'meena');
  assert.equal((await admin.patch(`/users/${id}`, { password: 'meena-pass-123' })).status, 400, 'no password for a salesperson');
  assert.match((await admin.patch(`/users/${id}`, { role: 'admin' })).data.error, /Set a password/);
  assert.equal((await admin.patch(`/users/${id}`, { role: 'admin', password: 'meena-pass-123' })).status, 200);
  const c = client();
  assert.equal((await c.post('/login', { mobile: '9822334455', pin: '815273' })).status, 401, 'PIN no longer works for an admin');
  await c.login('meena', 'meena-pass-123');
  assert.equal((await admin.patch(`/users/${id}`, { pin: '815273' })).status, 400, 'no PIN for an admin');
  assert.match((await admin.patch(`/users/${id}`, { role: 'sales' })).data.error, /Set a PIN/);
  assert.equal((await admin.patch(`/users/${id}`, { role: 'sales', pin: '926384' })).status, 200);
  assert.equal((await client().post('/login', { username: 'meena', password: 'meena-pass-123' })).status, 401);
  await client().pinLogin('9822334455', '926384');
  // A salesperson who still has an old password is pointed to the PIN.
  db.prepare('UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE username = ?) WHERE id = ?').run('boss', id);
  const old = await client().post('/login', { username: 'meena', password: 'boss-password-1' });
  assert.equal(old.status, 403);
  assert.match(old.data.error, /mobile number and PIN/);
  // The mobile can be changed, but not to someone else's.
  assert.match((await admin.patch(`/users/${id}`, { mobile: '9876543210' })).data.error, /Ravi Patil already uses/);
  assert.equal((await admin.patch(`/users/${id}`, { mobile: '9822334466' })).status, 200);
  await client().pinLogin('9822334466', '926384');
  await admin.patch(`/users/${id}`, { active: false });
});

test('salesperson creates a lead with a first visit and a follow-up', async () => {
  const r = await ravi.post('/leads', {
    business_name: 'Sharma Electricals',
    business_type: 'Restaurant',
    outlets: 4,
    city: 'Pune', // ignored: Ravi works in Mumbai
    area: 'Powai',
    sub_area: 'Hiranandani  Gardens',
    owner_name: 'Rakesh Sharma',
    owner_mobile: '+91 98220 11111',
    manager_mobile: '098220 22222',
    visit: {
      demo: 'not_done',
      kind: 'visit',
      met_with: 'owner',
      met_name: 'Rakesh',
      comment: 'Wants a demo, call after the 12th',
      interest: 'interested',
      status: 'interested',
      next_followup_date: tomorrow,
      next_followup_time: '18:30',
      next_followup_type: 'call',
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  raviLead = r.data.lead;
  assert.equal(raviLead.city, 'Mumbai', "city comes from the salesperson's profile");
  assert.equal(raviLead.sub_area, 'Hiranandani Gardens');
  assert.equal(raviLead.outlets, 4);
  assert.equal(raviLead.next_followup_time, '18:30');
  assert.equal(raviLead.owner_mobile, '+919822011111');
  assert.equal(raviLead.manager_mobile, '9822022222');
  assert.equal(raviLead.status, 'interested');
  assert.equal(raviLead.next_followup_date, tomorrow);
  assert.equal(raviLead.last_comment, 'Wants a demo, call after the 12th');

  const p = await priya.post('/leads', {
    business_name: 'Gupta Traders',
    area: 'Baner',
    business_mobile: '022 2345 6789',
    visit: { demo: 'not_done', comment: 'Not now', interest: 'maybe', next_followup_date: today, next_followup_type: 'visit' },
  });
  assert.equal(p.status, 201);
  priyaLead = p.data.lead;
  assert.equal(priyaLead.city, 'pune');
  assert.equal(priyaLead.business_mobile, '2223456789');
});

test('area spelling is reused and the last area is offered for the next lead', async () => {
  const r = await ravi.post('/leads', { business_name: 'Cafe Uno', area: ' powai ', sub_area: 'hiranandani gardens', owner_mobile: '9000000101' });
  assert.equal(r.status, 201);
  assert.equal(r.data.lead.area, 'Powai');
  assert.equal(r.data.lead.sub_area, 'Hiranandani Gardens');
  const meta = await ravi.get('/meta');
  assert.equal(meta.data.me.city, 'Mumbai');
  assert.equal(meta.data.me.last_area, 'Powai');
  assert.ok(meta.data.areas.every((a) => a.city === 'Mumbai'), 'area names are limited to their city');
  assert.ok(meta.data.business_types.includes('Spa'));
  await admin.del(`/leads/${r.data.lead.id}`);
});

test('outlets and follow-up time are validated', async () => {
  const bad = await ravi.post('/leads', { business_name: 'X', owner_mobile: '9000000102', outlets: 2.5 });
  assert.equal(bad.status, 400);
  const badTime = await ravi.post('/leads', {
    business_name: 'X', owner_mobile: '9000000102',
    visit: { demo: 'not_done', comment: 'x', next_followup_date: tomorrow, next_followup_time: '25:00' },
  });
  assert.equal(badTime.status, 400);
});

test('a lead needs a business name and at least one phone number', async () => {
  assert.equal((await ravi.post('/leads', { business_name: '', owner_mobile: '9000000000' })).status, 400);
  assert.equal((await ravi.post('/leads', { business_name: 'No Phone Co' })).status, 400);
  assert.equal((await ravi.post('/leads', { business_name: 'Business line only', business_mobile: '9000000103' })).status, 201);
  assert.equal((await ravi.post('/leads', { business_name: 'Bad', owner_mobile: '12' })).status, 400);
});

test("salespeople cannot see each other's leads", async () => {
  // Direct read
  assert.equal((await priya.get(`/leads/${raviLead.id}`)).status, 404);
  assert.equal((await ravi.get(`/leads/${priyaLead.id}`)).status, 404);
  // Edit / log / reschedule
  assert.equal((await priya.patch(`/leads/${raviLead.id}`, { business_name: 'hacked' })).status, 404);
  assert.equal((await priya.post(`/leads/${raviLead.id}/interactions`, { demo: 'not_done', comment: 'x' })).status, 404);
  assert.equal((await priya.post(`/leads/${raviLead.id}/followup`, { next_followup_date: tomorrow })).status, 404);
  // Lists
  const list = await priya.get('/leads');
  assert.deepEqual(list.data.leads.map((l) => l.id), [priyaLead.id]);
  // Priya (Pune) gets no Mumbai area names
  const pMeta = await priya.get('/meta');
  assert.ok(!pMeta.data.areas.some((a) => a.area === 'Powai'));
  // ?owner= is ignored for salespeople
  const sneaky = await priya.get(`/leads?owner=${raviId}`);
  assert.deepEqual(sneaky.data.leads.map((l) => l.id), [priyaLead.id]);
  const pipe = await priya.get('/dashboard');
  assert.equal(Object.values(pipe.data.pipeline).reduce((a, b) => a + b, 0), 1);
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

test('health check answers without login and gives nothing away', async () => {
  const r = await client().get('/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { ok: true });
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
  assert.equal(all.data.total, 3);
  const byOutlets = await admin.get('/leads?sort=outlets');
  assert.equal(byOutlets.data.leads[0].id, raviLead.id);
  const onlyRavi = await admin.get(`/leads?owner=${raviId}&area=powai`);
  assert.deepEqual(onlyRavi.data.leads.map((l) => l.id), [raviLead.id]);
  assert.equal((await admin.get(`/leads/${priyaLead.id}`)).status, 200);
  const dash = await admin.get('/dashboard');
  assert.equal(dash.data.due_tomorrow.length, 1);
  assert.equal(dash.data.due_today.length, 1);
  const raviRow = dash.data.team.find((t) => t.id === raviId);
  assert.equal(raviRow.visits_today, 1);
  assert.equal(raviRow.new_today, 2);
  assert.equal(dash.data.pipeline.interested, 3, 'every lead not moved on is In follow-up');
});

test("dashboard shows today's and tomorrow's follow-ups", async () => {
  const d = await ravi.get('/dashboard');
  assert.equal(d.status, 200);
  assert.equal(d.data.today, today);
  assert.deepEqual(d.data.due_tomorrow.map((l) => l.id), [raviLead.id]);
  assert.equal(d.data.due_today.length, 0);
  assert.equal(d.data.activity.today.visits, 1);
  assert.equal(d.data.activity.today.new_leads, 2);
  const p = await priya.get('/dashboard');
  assert.deepEqual(p.data.due_today.map((l) => l.id), [priyaLead.id]);
});

test('logging a call updates the next follow-up and keeps history', async () => {
  const next = U.addDays(today, 5);
  const call = {
    kind: 'call',
    comment: 'Asked for price list',
    interest: 'interested',
    next_followup_date: next,
    next_followup_type: 'visit',
    next_followup_note: 'Carry price list',
    status: 'quotation_sent',
  };
  const noPrice = await ravi.post(`/leads/${raviLead.id}/interactions`, call);
  assert.equal(noPrice.status, 400);
  assert.match(noPrice.data.error, /quotation amount/);
  const r = await ravi.post(`/leads/${raviLead.id}/interactions`, { demo: 'not_done', ...call, quote_amount: '45,000' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.lead.quote_amount, 45000);
  assert.equal(r.data.interactions[0].quote_amount, 45000, 'the price is kept in history');
  assert.equal(r.data.lead.next_followup_date, next);
  assert.equal(r.data.lead.next_followup_type, 'visit');
  assert.equal(r.data.interactions.length, 2);
  assert.equal(r.data.lead.last_comment, 'Asked for price list');
  assert.equal(r.data.lead.status, 'quotation_sent');
  assert.equal(r.data.lead.next_followup_time, null, 'time is cleared when not given');
  const d = await ravi.get('/dashboard');
  assert.equal(d.data.due_tomorrow.length, 0);
  assert.equal(d.data.activity.today.calls, 1);
});

test('follow-up dates cannot be in the past; visits cannot be in the future', async () => {
  const past = await ravi.post(`/leads/${raviLead.id}/interactions`, {
    demo: 'not_done',
    comment: 'x',
    next_followup_date: U.addDays(today, -1),
  });
  assert.equal(past.status, 400);
  const future = await ravi.post(`/leads/${raviLead.id}/interactions`, { demo: 'not_done', comment: 'x', date: tomorrow });
  assert.equal(future.status, 400);
});

test('rescheduling is recorded as a note', async () => {
  const r = await ravi.post(`/leads/${raviLead.id}/followup`, { next_followup_date: today, next_followup_time: '17:00', reason: 'Owner back in the evening' });
  assert.equal(r.status, 200);
  assert.equal(r.data.lead.next_followup_date, today);
  assert.match(r.data.interactions[0].comment, /^Follow-up moved from .+ to .+ 5 pm: Owner back in the evening$/);
  const d0 = await ravi.get('/dashboard');
  assert.deepEqual(d0.data.due_today.map((l) => l.id), [raviLead.id]);
  // The stage is changed with "Move stage" (with a note), not through the edit form.
  const viaEdit = await ravi.patch(`/leads/${raviLead.id}`, { status: 'onboarded' });
  assert.equal(viaEdit.status, 400);
  const c = await ravi.patch(`/leads/${raviLead.id}`, { city: 'Delhi' });
  assert.equal(c.data.lead.city, 'Mumbai', 'a salesperson cannot move a lead to another city');
  const noNote = await ravi.post(`/leads/${raviLead.id}/stage`, { status: 'closing' });
  assert.equal(noNote.status, 400);
  const closing = await ravi.post(`/leads/${raviLead.id}/stage`, { status: 'closing', comment: 'Owner agreed on price, wants 2 weeks' });
  assert.equal(closing.status, 200, JSON.stringify(closing.data));
  assert.equal(closing.data.lead.status, 'closing');
  assert.equal(closing.data.lead.stage_since, today);
  assert.equal(closing.data.lead.next_followup_date, today, 'an open stage keeps the follow-up');
  const note = closing.data.interactions[0];
  assert.deepEqual([note.kind, note.status_from, note.status_after], ['note', 'quotation_sent', 'closing']);
  assert.equal((await ravi.post(`/leads/${raviLead.id}/stage`, { status: 'closing', comment: 'again' })).status, 400);
  const s = await ravi.post(`/leads/${raviLead.id}/stage`, { status: 'onboarded', comment: 'Setup finished' });
  assert.equal(s.data.lead.status, 'onboarded');
  assert.equal(s.data.lead.next_followup_date, null, 'a finished stage clears the follow-up');
  const open = await ravi.get('/leads?status=open');
  assert.ok(!open.data.leads.some((l) => l.id === raviLead.id));
  const tabs = (await ravi.get('/leads?status=open')).data.stage_counts;
  assert.equal(tabs.onboarded, 1, 'tab counts ignore the stage filter');
  const week = (await ravi.get('/dashboard')).data.moves_week;
  assert.equal(week.closing, 1);
  assert.equal(week.onboarded, 1);
  assert.equal(week.quotation_sent, 1);
  await ravi.post(`/leads/${raviLead.id}/followup`, { next_followup_date: tomorrow });
  // Notes don't count as visits or calls
  const d = await ravi.get('/dashboard');
  assert.equal(d.data.activity.today.visits, 1);
  assert.equal(d.data.activity.today.calls, 1);
});

test('quotation amounts add up in the pipeline; a reason is needed for not interested', async () => {
  const mk = (name, mobile, visit) =>
    priya.post('/leads', {
      business_name: name, business_type: 'Cafe', area: 'Baner', sub_area: 'Baner Road', owner_mobile: mobile,
      visit: { demo: 'not_done', comment: 'Visited', met_with: 'owner', interest: 'ready', ...visit },
    });
  const bad = await mk('Cafe A', '9811100001', { status: 'quotation_sent', next_followup_date: tomorrow });
  assert.equal(bad.status, 400);
  assert.equal((await priya.get('/leads?q=Cafe%20A')).data.total, 0, 'nothing saved when refused');
  const a = await mk('Cafe A', '9811100001', { status: 'quotation_sent', quote_amount: 60000, next_followup_date: tomorrow });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  const b = await mk('Cafe B', '9811100002', { status: 'quotation_sent', quote_amount: 140000, next_followup_date: tomorrow });
  assert.equal(b.status, 201);
  for (const bad of [0, -5, 1.5, 'abc', 1e12]) {
    const r = await priya.patch(`/leads/${a.data.lead.id}`, { quote_amount: bad });
    assert.equal(r.status, 400, `amount ${bad} should be refused`);
  }
  const cleared = await priya.patch(`/leads/${a.data.lead.id}`, { quote_amount: null });
  assert.equal(cleared.status, 400, 'a quoted lead keeps its amount');

  // Not interested needs a reason; the reason is kept and tallied.
  const noReason = await priya.post(`/leads/${b.data.lead.id}/interactions`, { demo: 'not_done', comment: 'Went with a cheaper vendor', status: 'not_interested' });
  assert.equal(noReason.status, 400);
  assert.match(noReason.data.error, /why/);
  const lost = await priya.post(`/leads/${b.data.lead.id}/interactions`, {
    demo: 'not_done',
    comment: 'Went with a cheaper vendor', status: 'not_interested', lost_reason: 'Price too high',
  });
  assert.equal(lost.status, 201);
  assert.equal(lost.data.lead.lost_reason, 'Price too high');
  assert.equal(lost.data.lead.next_followup_date, null);
  assert.equal(lost.data.interactions[0].lost_reason, 'Price too high');

  let d = (await priya.get('/dashboard')).data;
  assert.equal(d.pipeline_value.quotation_sent, 60000);
  assert.equal(d.pipeline.not_interested, 1);
  assert.deepEqual(d.lost_reasons, [{ reason: 'Price too high', n: 1 }]);
  const meta = (await priya.get('/meta')).data;
  assert.ok(meta.lost_reasons.includes('Price too high'));

  // Converting can update the price to the final deal amount.
  const won = await priya.post(`/leads/${a.data.lead.id}/interactions`, { demo: 'not_done', comment: 'Signed', status: 'converted', quote_amount: 55000, next_followup_date: tomorrow, next_followup_time: '11:00' });
  assert.equal(won.status, 201);
  d = (await priya.get('/dashboard')).data;
  assert.equal(d.pipeline_value.quotation_sent, 0);
  assert.equal(d.pipeline_value.converted, 55000);
  const byAmount = (await priya.get('/leads?sort=amount')).data.leads;
  assert.equal(byAmount[0].id, b.data.lead.id, 'biggest quotation first');

  // Reviving a lost lead clears the old reason.
  const back = await priya.post(`/leads/${b.data.lead.id}/interactions`, { demo: 'not_done', comment: 'Vendor let them down, wants to talk again', status: 'interested', interest: 'interested', next_followup_date: tomorrow });
  assert.equal(back.data.lead.lost_reason, null);
  assert.equal((await priya.get('/dashboard')).data.lost_reasons.length, 0);
  // Edit form: marking not interested also needs a reason.
  // Moving to not interested also needs a reason.
  const e1 = await priya.post(`/leads/${b.data.lead.id}/stage`, { status: 'not_interested', comment: 'Changed their mind' });
  assert.equal(e1.status, 400);
  const e2 = await priya.post(`/leads/${b.data.lead.id}/stage`, { status: 'not_interested', comment: 'Changed their mind', lost_reason: 'Too small' });
  assert.equal(e2.data.lead.lost_reason, 'Too small');
  const e3 = await priya.patch(`/leads/${b.data.lead.id}`, { lost_reason: 'Not needed now' });
  assert.equal(e3.data.lead.lost_reason, 'Not needed now', 'the reason can be corrected on the edit screen');
});

test('requests without the app header are blocked', async () => {
  const r = await ravi.post('/leads', { business_name: 'x', owner_mobile: '9000000000' }, { csrf: false });
  assert.equal(r.status, 403);
});

test('admin can reassign leads; the old owner loses access', async () => {
  const r = await admin.post(`/users/${priyaId}/reassign`, { to_user_id: raviId });
  assert.equal(r.status, 200);
  assert.equal(r.data.moved, 3, "Priya's first lead plus the two cafes");
  assert.equal((await priya.get(`/leads/${priyaLead.id}`)).status, 404);
  assert.equal((await ravi.get(`/leads/${priyaLead.id}`)).status, 200);
});

test('deactivating a user signs them out immediately', async () => {
  const r = await admin.patch(`/users/${priyaId}`, { active: false });
  assert.equal(r.status, 200);
  assert.equal((await priya.get('/me')).status, 401);
  const again = client();
  const login = await again.post('/login', { mobile: '9123456780', pin: '731846' });
  assert.equal(login.status, 401);
});

test('admin cannot lock themselves out', async () => {
  const me = await admin.get('/me');
  const r = await admin.patch(`/users/${me.data.user.id}`, { active: false });
  assert.equal(r.status, 400);
});

test('CSV export works for admin and neutralises formulas', async () => {
  await ravi.post('/leads', { business_name: '=HYPERLINK("x")', owner_mobile: '9111111111' });
  assert.match((await admin.get('/export/leads.csv')).data, /Business number/);
  assert.match((await admin.get('/export/leads.csv')).data, /Hot \/ Warm \/ Cold,Customer said,Said on,Amount \(Rs\),Not interested reason/);
  assert.match((await admin.get('/export/leads.csv')).data, /Gupta Traders,,,In follow-up,[\d-]+,Cold,Maybe later,/);
  const r = await admin.get('/export/leads.csv');
  assert.equal(r.status, 200);
  assert.match(r.data, /Sharma Electricals/);
  assert.match(r.data, /"'=HYPERLINK\(""x""\)"/);
});

test('Excel export: real dates and numbers, phones kept as text, two sheets', async () => {
  assert.equal((await ravi.get('/export/leads.xlsx')).status, 403, 'salespeople cannot download');
  const r = await admin.get('/export/leads.xlsx', { raw: true });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(r.headers.get('content-disposition'), /rite-crm-leads-\d{4}-\d{2}-\d{2}\.xlsx/);
  // Read it back with the same reader the import uses.
  const { readSheet } = require('../src/sheet');
  const rows = readSheet(r.data, 'x.xlsx');
  const head = rows[0];
  const csvHead = (await admin.get('/export/leads.csv')).data.replace(/^\ufeff/, '').split('\r\n')[0].split(',');
  assert.deepEqual(head, csvHead, 'same columns as the CSV');
  const col = (name) => head.indexOf(name);
  const sharma = rows.find((x) => x[col('Business')] === 'Sharma Electricals');
  assert.ok(sharma, 'lead is in the file');
  assert.equal(typeof sharma[col('ID')], 'number');
  assert.match(sharma[col('Added on')], /^\d{4}-\d{2}-\d{2}$/, 'a date cell, read back as a date');
  const phoneCell = rows.slice(1).map((x) => x[col('Owner mobile')]).find(Boolean);
  assert.equal(typeof phoneCell, 'string', 'phones stay text, so no digits are lost');
  // Formula-looking text is stored as plain text, never as a formula.
  assert.ok(rows.some((x) => x[col('Business')] === '=HYPERLINK("x")'));
  const zipText = require('zlib');
  const core = require('../src/sheet-core');
  const files = core.zipEntries(r.data);
  const sheet = (n) => zipText.inflateRawSync(files.get(`xl/worksheets/sheet${n}.xml`).data).toString();
  assert.doesNotMatch(sheet(1), /<f>/, 'no formulas anywhere');
  assert.match(zipText.inflateRawSync(files.get('xl/workbook.xml').data).toString(), /name="Visits and calls"/);
  assert.match(sheet(2), /Sharma Electricals/, 'visits sheet lists the visit');
  // Filtered to one salesperson: only their leads, and the log says whose.
  const one = readSheet((await admin.get(`/export/leads.xlsx?owner=${raviId}`, { raw: true })).data, 'x.xlsx');
  assert.ok(one.slice(1).every((x) => x[col('Salesperson')] === 'Ravi Patil'), 'only Ravi');
  const log = (await admin.get('/audit?kind=downloads')).data;
  const entries = log.entries || log.items || log;
  assert.ok(JSON.stringify(entries).includes("Ravi Patil's leads"), 'activity log names whose leads');
});

test('admin can delete a lead', async () => {
  const visitsBefore = (await admin.get(`/leads/${priyaLead.id}`)).data.interactions.length;
  const r = await admin.del(`/leads/${priyaLead.id}`);
  assert.equal(r.status, 200);
  assert.equal((await admin.get(`/leads/${priyaLead.id}`)).status, 404);
  assert.equal((await ravi.del(`/leads/${priyaLead.id}`)).status, 403, 'salespeople cannot delete');
  // It waits in the deleted list with its history, and comes back whole with the same id.
  assert.equal((await ravi.get('/trash')).status, 403);
  const trash = (await admin.get('/trash')).data.leads;
  const t = trash.find((x) => x.lead_id === priyaLead.id);
  assert.ok(t, 'in the deleted list');
  assert.equal(t.deleted_by_name, 'Admin');
  // A new lead never takes a deleted lead's id.
  const fresh = await ravi.post('/leads', { business_name: 'Id Check Stores', business_mobile: '9822099999' });
  assert.ok(fresh.data.lead.id > priyaLead.id);
  const back = await admin.post(`/trash/${priyaLead.id}/restore`);
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(back.data.lead.id, priyaLead.id);
  const restored = await ravi.get(`/leads/${priyaLead.id}`);
  assert.equal(restored.status, 200, 'the owner sees it again');
  assert.equal(restored.data.interactions.length, visitsBefore);
  assert.equal((await admin.get('/trash')).data.leads.some((x) => x.lead_id === priyaLead.id), false);
  // Delete again, then for good.
  await admin.del(`/leads/${priyaLead.id}`);
  assert.equal((await admin.del(`/trash/${priyaLead.id}`)).status, 200);
  assert.equal((await admin.post(`/trash/${priyaLead.id}/restore`)).status, 404);
  const log = (await admin.get(`/audit?lead=${priyaLead.id}`)).data.entries.map((e) => e.action);
  assert.deepEqual(log.slice(0, 4), ['lead.purge', 'lead.delete', 'lead.restore', 'lead.delete']);
  await admin.del(`/leads/${fresh.data.lead.id}`);
});

test('activity log: edits keep old and new values; stage moves, team changes and logins are recorded', async () => {
  await admin.patch(`/users/${priyaId}`, { active: true });
  const lead = (await ravi.post('/leads', { business_name: 'Audit Mart', owner_mobile: '9822044444', area: 'Powai' })).data.lead;
  await ravi.patch(`/leads/${lead.id}`, { owner_mobile: '9822055555', area: 'Andheri', business_name: 'Audit Mart' });
  assert.match((await ravi.post(`/leads/${lead.id}/stage`, { status: 'visited', comment: 'x' })).data.error, /The stage is already In follow-up/, 'a new lead starts In follow-up; old phones may still say visited');
  await ravi.post(`/leads/${lead.id}/stage`, { status: 'closing', comment: 'Liked the demo', next_followup_date: tomorrow });
  // The salesperson doesn't see the change log; the admin does, on the lead page.
  assert.equal((await ravi.get(`/leads/${lead.id}`)).data.changes, undefined);
  const changes = (await admin.get(`/leads/${lead.id}`)).data.changes;
  const edit = changes.find((c) => c.action === 'lead.edit');
  assert.equal(edit.summary, 'Changed area and owner mobile on Audit Mart');
  assert.deepEqual(edit.details.owner_mobile, ['9822044444', '9822055555']);
  assert.deepEqual(edit.details.area, ['Powai', 'Andheri']);
  assert.equal(edit.details.business_name, undefined, 'unchanged fields are left out');
  assert.equal(edit.user_name, 'Ravi Patil');
  assert.ok(changes.some((c) => c.action === 'lead.stage' && c.summary === 'Moved Audit Mart from In follow-up to Closing'));
  assert.ok(changes.some((c) => c.action === 'lead.add' && c.summary === 'Added Audit Mart'));
  await admin.patch(`/leads/${lead.id}`, { owner_id: priyaId });
  const moved = (await admin.get(`/audit?lead=${lead.id}`)).data.entries[0];
  assert.equal(moved.summary, 'Moved Audit Mart from Ravi Patil to Priya');
  // Team page changes say what happened, never the PIN itself.
  await admin.patch(`/users/${priyaId}`, { city: 'Nashik', pin: '402917' });
  await admin.patch(`/users/${priyaId}`, { city: 'Pune' });
  const team = (await admin.get(`/audit?kind=team&user=${priyaId}`)).data.entries;
  assert.match(team[1].summary, /^Changed Priya's city to Nashik; reset Priya's PIN$/);
  assert.ok(!JSON.stringify(team).includes('402917'));
  await priya.pinLogin('9123456780', '402917');
  const logins = (await admin.get('/audit?kind=logins')).data.entries;
  assert.ok(logins.some((e) => e.summary === 'Logged in' && e.user_name === 'Priya'));
  assert.ok(logins.some((e) => /login locked for 15 minutes after 5 wrong PINs/.test(e.summary)));
  // Paging, and salespeople can't read it.
  const page = await admin.get('/audit?limit=2');
  assert.equal(page.data.entries.length, 2);
  assert.equal(page.data.more, true);
  const next = await admin.get(`/audit?limit=2&before=${page.data.entries[1].id}`);
  assert.ok(next.data.entries[0].id < page.data.entries[1].id);
  assert.equal((await ravi.get('/audit')).status, 403);
  await admin.get('/export/leads.csv');
  assert.match((await admin.get('/audit?kind=downloads')).data.entries[0].summary, /^Downloaded \d+ leads as CSV$/);
});

test('changing PIN signs out other sessions', async () => {
  const phone2 = client();
  await phone2.pinLogin('9876543210', '482913');
  assert.match((await ravi.post('/me/pin', { current: '000000', next: '305829' })).data.error, /Current PIN is wrong/);
  assert.match((await ravi.post('/me/pin', { current: '482913', next: '135135' })).data.error, /too easy/);
  assert.match((await ravi.post('/me/password', { current: 'x', next: 'xxxxxxxxx' })).data.error, /Change PIN/);
  const r = await ravi.post('/me/pin', { current: '482913', next: '305829' });
  assert.equal(r.status, 200);
  assert.equal((await phone2.get('/me')).status, 401);
  assert.equal((await ravi.get('/me')).status, 200);
  await client().pinLogin('9876543210', '305829');
});

test('changing the admin password signs out other sessions', async () => {
  const pc = client();
  await pc.login('boss', 'boss-password-1');
  assert.equal((await admin.post('/me/password', { current: 'boss-password-1', next: 'boss-password-2' })).status, 200);
  assert.equal((await pc.get('/me')).status, 401);
  assert.equal((await admin.get('/me')).status, 200);
  assert.equal((await admin.post('/me/pin', { current: '1', next: '305829' })).status, 400);
});

test('phone normalisation', () => {
  assert.equal(U.normalizePhone('098765 43210'), '9876543210');
  assert.equal(U.normalizePhone('+91 98765-43210'), '+919876543210');
  assert.equal(U.normalizePhone('919876543210'), '+919876543210');
  assert.equal(U.normalizePhone('0091 98765 43210'), '+919876543210');
  assert.equal(U.phoneKey('+919876543210'), '9876543210');
  assert.equal(U.weekStart('2026-12-10'), '2026-12-07');
  assert.equal(U.weekStart('2026-12-13'), '2026-12-07');
  assert.equal(U.prettyTime('18:30'), '6:30 pm');
  assert.equal(U.prettyTime('09:00'), '9 am');
  assert.equal(U.prettyTime('00:15'), '12:15 am');
});

test('upgrading a version-1 database keeps leads and visit history', () => {
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const Database = require('better-sqlite3');
  const { MIGRATIONS } = require('../src/db');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rite-')), 'old.db');
  const old = new Database(file);
  old.exec(MIGRATIONS[0]);
  old.pragma('user_version = 1');
  old.prepare("INSERT INTO users VALUES (1, 'A', 'a', NULL, 'x', 'sales', 1, 'now')").run();
  old.prepare(`INSERT INTO leads (id, owner_id, business_name, status, city, area, owner_mobile, next_followup_date,
    created_date, created_at, updated_at) VALUES (7, 1, 'Old Shop', 'converted', 'Pune', 'Baner', '9000000000', '2026-12-20', '2026-11-20', 'now', 'now')`).run();
  old.prepare(`INSERT INTO leads (id, owner_id, business_name, status, owner_mobile, created_date, created_at, updated_at)
    VALUES (8, 1, 'New Shop', 'new', '9000000001', '2026-12-02', 'now', 'now')`).run();
  const visit = old.prepare("INSERT INTO interactions (lead_id, user_id, kind, date, comment, status_after, created_at) VALUES (?, 1, 'visit', ?, 'hello', ?, 'now')");
  visit.run(7, '2026-11-20', 'interested');
  visit.run(7, '2026-12-01', 'converted');
  visit.run(7, '2026-12-05', 'converted');
  visit.run(8, '2026-12-02', 'new');
  old.close();
  old.close();
  const db2 = openDb(file);
  assert.equal(db2.pragma('user_version', { simple: true }), MIGRATIONS.length);
  const lead = db2.prepare('SELECT * FROM leads WHERE id = 7').get();
  assert.equal(lead.business_name, 'Old Shop');
  assert.equal(lead.status, 'converted');
  assert.equal(lead.outlets, null);
  assert.equal(lead.stage_since, '2026-12-01', 'in Converted since the first visit that marked it');
  assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM interactions WHERE lead_id = 7').get().n, 3);
  const renamed = db2.prepare('SELECT * FROM leads WHERE id = 8').get();
  assert.equal(renamed.status, 'interested', '"new" became "visited", now In follow-up');
  assert.equal(db2.prepare('SELECT status_after FROM interactions WHERE lead_id = 8').get().status_after, 'visited', 'history stays as recorded');
  db2.prepare("UPDATE leads SET status = 'onboarded' WHERE id = 7").run();
  assert.throws(() => db2.prepare("UPDATE leads SET status = 'setup_done' WHERE id = 7").run(), /CHECK/);
  db2.close();
});

test('merging Visited into In follow-up keeps when each lead started being followed up', () => {
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const { openDb } = require('../src/db');
  const Database = require('better-sqlite3');
  const { MIGRATIONS } = require('../src/db');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rite-')), 'v11.db');
  const old = new Database(file);
  for (let v = 0; v < 11; v++) old.exec(MIGRATIONS[v]);
  old.pragma('user_version = 11');
  old.prepare("INSERT INTO users (id, name, username, password_hash, role, active, created_at) VALUES (1, 'A', 'a', 'x', 'sales', 1, 'now')").run();
  const lead = old.prepare(`INSERT INTO leads (id, owner_id, business_name, status, stage_since, created_date, created_at, updated_at)
    VALUES (?, 1, ?, ?, ?, ?, 'now', 'now')`);
  const it = old.prepare(`INSERT INTO interactions (lead_id, user_id, kind, date, comment, status_from, status_after, created_at)
    VALUES (?, 1, 'visit', ?, 'x', ?, ?, 'now')`);
  // 1: Visited, then Interested. In follow-up since the first visit.
  lead.run(1, 'Went interested', 'interested', '2026-11-10', '2026-11-01');
  it.run(1, '2026-11-01', null, 'visited');
  it.run(1, '2026-11-10', 'visited', 'interested');
  // 2: still Visited. Unchanged date.
  lead.run(2, 'Still visited', 'visited', '2026-11-05', '2026-11-05');
  it.run(2, '2026-11-05', null, 'visited');
  // 3: back to Interested from a quotation. That move started this run.
  lead.run(3, 'Back from quote', 'interested', '2026-11-20', '2026-11-01');
  it.run(3, '2026-11-01', null, 'visited');
  it.run(3, '2026-11-05', 'visited', 'interested');
  it.run(3, '2026-11-10', 'interested', 'quotation_sent');
  it.run(3, '2026-11-20', 'quotation_sent', 'interested');
  // 4: said no, came back as Visited, then Interested. Since it came back.
  lead.run(4, 'Reopened', 'interested', '2026-11-18', '2026-11-01');
  it.run(4, '2026-11-01', null, 'visited');
  it.run(4, '2026-11-03', 'visited', 'not_interested');
  it.run(4, '2026-11-15', 'not_interested', 'visited');
  it.run(4, '2026-11-18', 'visited', 'interested');
  // 5: a converted lead is left alone.
  lead.run(5, 'Won', 'converted', '2026-11-12', '2026-11-01');
  old.close();
  const db2 = openDb(file);
  const rows = db2.prepare('SELECT id, status, stage_since FROM leads ORDER BY id').all();
  assert.deepEqual(rows.map((r) => [r.id, r.status, r.stage_since]), [
    [1, 'interested', '2026-11-01'],
    [2, 'interested', '2026-11-05'],
    [3, 'interested', '2026-11-20'],
    [4, 'interested', '2026-11-15'],
    [5, 'converted', '2026-11-12'],
  ]);
  assert.equal(db2.prepare("SELECT COUNT(*) AS n FROM interactions WHERE status_after = 'visited'").get().n, 5, 'history stays as recorded');
  db2.close();
});

/** A separate server with its own database and login limits, for tests that use up the limits. */
async function freshServer(opts = {}) {
  const fdb = openDb(':memory:');
  await ensureAdmin(fdb, { ADMIN_USERNAME: 'boss', ADMIN_PASSWORD: 'boss-password-1' });
  const app = createApp({ db: fdb, ...opts });
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const at = `http://127.0.0.1:${srv.address().port}`;
  const boss = client(at);
  await boss.login('boss', 'boss-password-1');
  return { db: fdb, at, boss, reminders: app.locals.reminders, close: () => (srv.close(), fdb.close()) };
}

test('login limiter: per address, per account across addresses, long names, bounded memory', () => {
  const L = createLoginLimiter();
  const req = (ip) => ({ ip });
  // One address trying many accounts.
  for (let i = 0; i < 30; i++) L.hit(req('1.1.1.1'), `user${i}`);
  assert.throws(() => L.hit(req('1.1.1.1'), 'user99'), /Too many wrong attempts/);
  // Many addresses sharing out guesses on one account.
  for (let i = 0; i < 50; i++) L.hit(req(`2.0.0.${i}`), 'admin');
  assert.throws(() => L.hit(req('3.3.3.3'), 'admin'), /Too many wrong attempts/);
  // Huge usernames are cut, so they neither grow memory nor dodge the account limit.
  const L2 = createLoginLimiter();
  const big = 'x'.repeat(100000);
  for (let i = 0; i < 10; i++) L2.hit(req('4.4.4.4'), big + i);
  assert.throws(() => L2.hit(req('4.4.4.4'), big + 'z'), /Too many/);
  assert.ok(L2.size() <= 3);
  // The table never grows past its cap.
  const L3 = createLoginLimiter({ maxEntries: 100 });
  for (let i = 0; i < 2000; i++) L3.hit(req(`5.${i >> 8}.${i & 255}.1`), `a${i}`);
  assert.ok(L3.size() <= 103, String(L3.size()));
  // A successful login gives back that address's tries.
  const L4 = createLoginLimiter();
  for (let i = 0; i < 9; i++) L4.hit(req('6.6.6.6'), 'boss');
  L4.clear(req('6.6.6.6'), 'boss');
  for (let i = 0; i < 10; i++) L4.hit(req('6.6.6.6'), 'boss');
});

test('admin password guesses sent all at once are still limited', async () => {
  const f = await freshServer();
  try {
    const c = client(f.at);
    const burst = await Promise.all(
      Array.from({ length: 25 }, (_, i) => c.post('/login', { username: 'boss', password: `guess-number-${i}` }))
    );
    const wrong = burst.filter((r) => r.status === 401).length;
    assert.ok(wrong <= 10, burst.map((r) => r.status).join(','));
    assert.equal(burst.filter((r) => r.status === 429).length, 25 - wrong);
    assert.equal((await c.post('/login', { username: 'boss', password: 'boss-password-1' })).status, 429);
    // An unknown username takes about as long as a real one, so it doesn't reveal which exist.
    const time = async (username) => {
      const t = performance.now();
      await client(f.at).post('/login', { username, password: 'wrong-password-1' });
      return performance.now() - t;
    };
    const unknown = await time('nobody-here');
    assert.ok(unknown > 5, `unknown username answered in ${unknown.toFixed(1)} ms`);
  } finally {
    f.close();
  }
});

test('each PIN lock in a row lasts twice as long; the right PIN clears it', async () => {
  const f = await freshServer();
  try {
    const u = await f.boss.post('/users', { name: 'Esha', mobile: '9811100011', city: 'Pune', pin: '582914' });
    const id = u.data.user.id;
    const c = client(f.at);
    for (let i = 0; i < 4; i++) await c.post('/login', { mobile: '9811100011', pin: '000101' });
    assert.match((await c.post('/login', { mobile: '9811100011', pin: '000101' })).data.error, /15 minutes/);
    // Three locks already in a row: the next one is 15 × 2³ = 2 hours.
    f.db.prepare("UPDATE users SET pin_locks = 3, pin_fails = 4, pin_locked_until = '2000-01-01' WHERE id = ?").run(id);
    assert.match((await c.post('/login', { mobile: '9811100011', pin: '000101' })).data.error, /2 hours/);
    assert.equal(f.db.prepare('SELECT pin_locks FROM users WHERE id = ?').get(id).pin_locks, 4);
    f.db.prepare("UPDATE users SET pin_locked_until = '2000-01-01' WHERE id = ?").run(id);
    await client(f.at).pinLogin('9811100011', '582914');
    const row = f.db.prepare('SELECT pin_locks, pin_fails, pin_locked_until FROM users WHERE id = ?').get(id);
    assert.deepEqual({ ...row }, { pin_locks: 0, pin_fails: 0, pin_locked_until: null });
    // Never more than a day.
    f.db.prepare("UPDATE users SET pin_locks = 40, pin_fails = 4 WHERE id = ?").run(id);
    assert.match((await client(f.at).post('/login', { mobile: '9811100011', pin: '000101' })).data.error, /24 hours/);
  } finally {
    f.close();
  }
});

test('a number that is not a salesperson locks the same way', async () => {
  const f = await freshServer();
  try {
    const c = client(f.at);
    for (let i = 0; i < 4; i++) assert.equal((await c.post('/login', { mobile: '9800000099', pin: '000101' })).status, 401);
    const fifth = await c.post('/login', { mobile: '9800000099', pin: '000101' });
    assert.equal(fifth.status, 429);
    assert.match(fifth.data.error, /Too many wrong PINs.*ask your admin to reset your PIN/);
  } finally {
    f.close();
  }
});

test('wrong current PINs on Change PIN count toward the lock', async () => {
  const f = await freshServer();
  try {
    await f.boss.post('/users', { name: 'Farah', mobile: '9811100022', city: 'Pune', pin: '582914' });
    const c = client(f.at);
    await c.pinLogin('9811100022', '582914');
    for (let i = 0; i < 4; i++) {
      assert.match((await c.post('/me/pin', { current: '000101', next: '305829' })).data.error, /Current PIN is wrong/);
    }
    assert.equal((await c.post('/me/pin', { current: '000101', next: '305829' })).status, 429);
    assert.equal((await client(f.at).post('/login', { mobile: '9811100022', pin: '582914' })).status, 429);
  } finally {
    f.close();
  }
});

test('wrong current admin passwords are limited too', async () => {
  const f = await freshServer();
  try {
    for (let i = 0; i < 10; i++) {
      assert.equal((await f.boss.post('/me/password', { current: `wrong-${i}`, next: 'boss-password-9' })).status, 400);
    }
    assert.equal((await f.boss.post('/me/password', { current: 'boss-password-1', next: 'boss-password-9' })).status, 429);
  } finally {
    f.close();
  }
});

test('PINs are stored with a key kept outside the database', async () => {
  const f = await freshServer();
  try {
    const u = await f.boss.post('/users', { name: 'Gita', mobile: '9811100033', city: 'Pune', pin: '582914' });
    const stored = () => f.db.prepare('SELECT pin_hash FROM users WHERE id = ?').get(u.data.user.id).pin_hash;
    assert.match(stored(), /^pscrypt\$/);
    // Without the key, the database copy is useless for guessing.
    const k1 = require('crypto').randomBytes(32);
    const k2 = require('crypto').randomBytes(32);
    const h = await hashPin('582914', k1);
    assert.equal(await verifyPin('582914', h, k1), true);
    assert.equal(await verifyPin('582914', h, k2), false);
    // PINs set before the key existed still work, and are re-stored with it.
    f.db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(await hashPassword('582914'), u.data.user.id);
    await client(f.at).pinLogin('9811100033', '582914');
    assert.match(stored(), /^pscrypt\$/);
    await client(f.at).pinLogin('9811100033', '582914');
  } finally {
    f.close();
  }
});

test('admin passwords: 12+ characters, no example values, not reset from the Team page for yourself', async () => {
  const f = await freshServer();
  try {
    const add = (password) => f.boss.post('/users', { name: 'Hari', role: 'admin', username: 'hari', password });
    assert.match((await add('eleven-char')).data.error, /at least 12 characters/);
    assert.match((await add('change-me-now')).data.error, /example password/);
    assert.match((await add('aaaaaaaaaaaaaa')).data.error, /too easy/);
    assert.equal((await add('hari-password-1')).status, 201);
    const me = (await f.boss.get('/me')).data.user.id;
    assert.match((await f.boss.patch(`/users/${me}`, { password: 'boss-password-7' })).data.error, /My account/);
    await assert.rejects(ensureAdmin(openDb(':memory:'), { ADMIN_PASSWORD: 'change-me-now' }), /ADMIN_PASSWORD: That is the example password/);
    await assert.rejects(ensureAdmin(openDb(':memory:'), { ADMIN_PASSWORD: 'short-pw' }), /at least 12/);
    assert.ok(await ensureAdmin(openDb(':memory:'), { ADMIN_PASSWORD: 'admin-demo-1' }, { allowDemo: true }));
    const gen = await ensureAdmin(openDb(':memory:'), {});
    assert.ok(gen.generated && gen.password.length >= 12);
  } finally {
    f.close();
  }
});

test('staying logged in: 30 days, renewed by use, so daily users are never logged out', async () => {
  const f = await freshServer();
  try {
    const login = await fetch(f.at + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'rite-crm' },
      body: JSON.stringify({ username: 'boss', password: 'boss-password-1' }),
    });
    const set = login.headers.get('set-cookie');
    assert.match(set, /Max-Age=2592000/, 'the phone keeps the login for 30 days');
    const cookie = set.split(';')[0];
    const me = (extra = {}) => fetch(f.at + '/api/me', { headers: { Cookie: cookie, ...extra } });
    const days = (n) => new Date(Date.now() + n * 864e5).toISOString();
    const expiry = () => f.db.prepare('SELECT expires_at FROM sessions ORDER BY rowid DESC LIMIT 1').get().expires_at;
    // Used again 29 days later (1 day left): pushed out to 30 days from now, and the phone is told so.
    f.db.prepare('UPDATE sessions SET expires_at = ?').run(days(1));
    const r = await me();
    assert.equal(r.status, 200);
    assert.match(r.headers.get('set-cookie') || '', /Max-Age=2592000/);
    assert.ok(Date.parse(expiry()) > Date.now() + 29.9 * 864e5, 'renewed');
    // Not used for more than 30 days: logged out.
    f.db.prepare('UPDATE sessions SET expires_at = ?').run(days(-1));
    assert.equal((await me()).status, 401);
  } finally {
    f.close();
  }
});

test('forgotten admin password: ADMIN_RESET_PASSWORD works once, signs out, is logged', async () => {
  const f = await freshServer();
  try {
    const env = { ADMIN_USERNAME: 'boss', ADMIN_RESET_PASSWORD: 'fresh-start-pass-1' };
    assert.equal(await resetAdminPassword(f.db, {}), null, 'nothing happens without the variable');
    await assert.rejects(resetAdminPassword(f.db, { ...env, ADMIN_RESET_PASSWORD: 'short-pw' }), /ADMIN_RESET_PASSWORD: .*at least 12/);
    assert.equal((await resetAdminPassword(f.db, { ...env, ADMIN_USERNAME: 'nobody' })).status, 'no_such_admin');
    // The boss was switched off by mistake and forgot the password.
    f.db.prepare("UPDATE users SET active = 0 WHERE username = 'boss'").run();
    assert.equal((await resetAdminPassword(f.db, env)).status, 'reset');
    assert.equal((await f.boss.get('/me')).status, 401, 'old sessions are signed out');
    const again = client(f.at);
    assert.equal((await again.post('/login', { username: 'boss', password: 'boss-password-1' })).status, 401, 'old password no longer works');
    await again.login('boss', 'fresh-start-pass-1');
    const log = (await again.get('/audit?kind=team')).data.entries;
    assert.ok(log.some((e) => e.action === 'user.password_reset' && /reset from the server settings/.test(e.summary)));
    // The admin sets their own password; a restart with the variable still set must not undo it.
    assert.equal((await again.post('/me/password', { current: 'fresh-start-pass-1', next: 'my-own-password-9' })).status, 200);
    assert.equal((await resetAdminPassword(f.db, env)).status, 'already_used');
    await client(f.at).login('boss', 'my-own-password-9');
    // A new value works again.
    assert.equal((await resetAdminPassword(f.db, { ...env, ADMIN_RESET_PASSWORD: 'second-reset-pass-2' })).status, 'reset');
    await client(f.at).login('boss', 'second-reset-pass-2');
    // The used value is not kept in plain text.
    const kept = f.db.prepare("SELECT value FROM settings WHERE key = 'admin_reset_used'").get().value;
    assert.ok(!kept.includes('second-reset-pass-2'));
  } finally {
    f.close();
  }
});

test('a badly encoded cookie is ignored, HSTS on HTTPS, gzip for app code', async () => {
  const c = client();
  const r = await c.get('/me', { headers: { Cookie: 'rite_sid=%E0%A4%A; other=1' } });
  assert.equal(r.status, 401);
  const js = await fetch(base + '/app.js', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(js.headers.get('content-encoding'), 'gzip');
  assert.equal(js.headers.get('strict-transport-security'), null, 'not on plain HTTP');
  process.env.TRUST_PROXY = '1';
  const f = await freshServer();
  delete process.env.TRUST_PROXY;
  try {
    const h = await fetch(f.at + '/', { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(h.headers.get('strict-transport-security'), 'max-age=31536000');
  } finally {
    f.close();
  }
});

test('backups: which copies are kept, and when the nightly one is due', () => {
  const { filesToDelete, isDue } = require('../src/backup');
  const names = Array.from({ length: 120 }, (_, i) => `rite-crm-${U.addDays('2026-12-10', -i)}.db.gz`);
  const gone = new Set(filesToDelete([...names, 'notes.txt']));
  const kept = names.filter((n) => !gone.has(n));
  assert.equal(kept.length, 15, 'seven days plus eight weeks');
  assert.deepEqual(kept.slice(0, 7), names.slice(0, 7));
  assert.ok(!gone.has('notes.txt'), 'other files are left alone');
  // 02:00 India time = 20:30 UTC the day before.
  assert.equal(isDue(null), true);
  assert.equal(isDue('2026-12-10', new Date('2026-12-10T20:00:00Z'), '02:00'), false, '01:30 on the 11th: not yet');
  assert.equal(isDue('2026-12-10', new Date('2026-12-10T20:31:00Z'), '02:00'), true);
  assert.equal(isDue('2026-12-11', new Date('2026-12-10T22:00:00Z'), '02:00'), false, 'already done today');
});

test('backups: kept on the server, emailed and sent to Telegram; failures are reported', async () => {
  const http = require('http');
  const zlib = require('zlib');
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const got = [];
  let emailStatus = 200;
  const mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      got.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      const isEmail = req.url === '/emails';
      res.writeHead(isEmail ? emailStatus : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(isEmail && emailStatus !== 200 ? { message: 'API key is invalid' } : { ok: true }));
    });
  });
  await new Promise((r) => mock.listen(0, r));
  const m = `http://127.0.0.1:${mock.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rite-bk-'));
  const f = await freshServer({
    backupDir: dir,
    env: {
      RESEND_API_KEY: 're_test_key',
      BACKUP_EMAIL_TO: 'owner@example.com',
      RESEND_API_URL: `${m}/emails`,
      TELEGRAM_BOT_TOKEN: '123:secret-token',
      TELEGRAM_CHAT_ID: '4242',
      TELEGRAM_API_URL: m,
    },
  });
  try {
    await f.boss.post('/leads', { business_name: 'Backup Bakery', business_mobile: '9822012345' });
    const before = (await f.boss.get('/backups')).data;
    assert.equal(before.targets.length, 2);
    const r = await f.boss.post('/backups/run');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.kept.length, 1);
    assert.equal(r.data.warning, null);
    assert.ok(r.data.offsite_last_ok);
    // The email carries the gzipped database.
    const email = got.find((g) => g.url === '/emails');
    assert.equal(email.headers.authorization, 'Bearer re_test_key');
    const body = JSON.parse(email.body);
    assert.deepEqual(body.to, ['owner@example.com']);
    assert.match(body.subject, /^Rite CRM backup \d{4}-\d{2}-\d{2}$/);
    const dbBytes = zlib.gunzipSync(Buffer.from(body.attachments[0].content, 'base64'));
    assert.equal(dbBytes.subarray(0, 15).toString(), 'SQLite format 3');
    const restoredFile = path.join(dir, 'check.db');
    fs.writeFileSync(restoredFile, dbBytes);
    const copy = openDb(restoredFile);
    assert.equal(copy.prepare("SELECT COUNT(*) AS n FROM leads WHERE business_name = 'Backup Bakery'").get().n, 1);
    copy.close();
    fs.rmSync(restoredFile);
    // And Telegram gets the file.
    const tg = got.find((g) => g.url === '/bot123:secret-token/sendDocument');
    assert.ok(tg, got.map((g) => g.url).join(','));
    assert.match(tg.body.toString('latin1'), /name="chat_id"\r\n\r\n4242/);
    assert.match(tg.body.toString('latin1'), /filename="rite-crm-\d{4}-\d{2}-\d{2}\.db\.gz"/);
    // Downloading a kept copy: admin only, and only names the app made.
    const name = r.data.kept[0].name;
    const dl = await fetch(`${f.at}/api/backups/file/${name}`, { headers: { Cookie: '' } });
    assert.equal(dl.status, 401);
    const ok = await f.boss.get(`/backups/file/${name}`);
    assert.equal(ok.status, 200);
    assert.equal((await f.boss.get('/backups/file/..%2F..%2Fetc%2Fpasswd')).status, 404);
    assert.equal((await f.boss.get('/backups/file/rite-crm-2020-01-01.db.gz')).status, 404);
    // A failed send is reported, and the copy on the server is still made.
    emailStatus = 401;
    const bad = (await f.boss.post('/backups/run')).data;
    assert.match(bad.offsite_last_error, /email: Email service answered 401: API key is invalid\./);
    assert.ok(!bad.offsite_last_error.includes('secret-token'));
    assert.match(bad.warning, /couldn't be sent off the server/);
    assert.match((await f.boss.get('/dashboard')).data.backup_warning, /couldn't be sent/);
    emailStatus = 200;
    assert.equal((await f.boss.post('/backups/run')).data.warning, null, 'clears once it works again');
    assert.ok((await f.boss.get('/audit?kind=downloads')).data.entries.some((e) => e.action === 'backup.run'));
  } finally {
    f.close();
    mock.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('backups: the admin is warned when nothing is sent off the server', async () => {
  const s = (await admin.get('/backups')).data;
  assert.deepEqual(s.targets, []);
  assert.match(s.warning, /not sent off the server/);
  assert.match((await admin.get('/dashboard')).data.backup_warning, /not sent off the server/);
  assert.equal((await ravi.get('/dashboard')).data.backup_warning, undefined);
  assert.equal((await ravi.get('/backups')).status, 403);
  assert.equal((await ravi.post('/backups/run')).status, 403);
});

test('reports: visits per day, the funnel, money in the pipeline, per person', async () => {
  const f = await freshServer();
  try {
    const add = async (name, mobile, pin) => (await f.boss.post('/users', { name, mobile, city: 'Pune', pin })).data.user;
    const a = await add('Asha Rao', '9811100071', '582914');
    const b = await add('Bilal Khan', '9811100072', '693027');
    const ca = client(f.at);
    const cb = client(f.at);
    await ca.pinLogin('9811100071', '582914');
    await cb.pinLogin('9811100072', '693027');
    const t = U.today();
    const yesterday = U.addDays(t, -1);
    const visit = (extra = {}) => ({ comment: 'Met them', date: t, demo: 'done', interest: 'interested', next_followup_date: U.addDays(t, 3), ...extra });
    // Asha: three leads. One goes all the way to Onboarded, one to Quotation sent, one says no.
    const l1 = (await ca.post('/leads', { business_name: 'One', business_mobile: '9822000101', visit: visit({ status: 'interested', date: yesterday }) })).data.lead;
    await ca.post(`/leads/${l1.id}/interactions`, visit({ kind: 'call', status: 'quotation_sent', quote_amount: 50000 }));
    await ca.post(`/leads/${l1.id}/stage`, { status: 'converted', comment: 'Signed', next_followup_date: U.addDays(t, 2), next_followup_time: '11:00' });
    await ca.post(`/leads/${l1.id}/stage`, { status: 'onboarded', comment: 'Live' });
    const l2 = (await ca.post('/leads', { business_name: 'Two', business_mobile: '9822000102', visit: visit() })).data.lead;
    await ca.post(`/leads/${l2.id}/interactions`, visit({ status: 'quotation_sent', quote_amount: 80000 }));
    const l3 = (await ca.post('/leads', { business_name: 'Three', business_mobile: '9822000103', visit: visit() })).data.lead;
    await ca.post(`/leads/${l3.id}/interactions`, visit({ kind: 'call', status: 'not_interested', lost_reason: 'Price too high', next_followup_date: null }));
    // Bilal: one lead, still in follow-up.
    await cb.post('/leads', { business_name: 'Four', business_mobile: '9822000104', visit: visit() });

    const r = (await f.boss.get(`/reports?from=${yesterday}&to=${t}`)).data;
    assert.equal(r.from, yesterday);
    assert.equal(r.days.length, 2);
    assert.deepEqual(r.days.map((d) => d.visits + d.calls), [1, 6]);
    assert.equal(r.totals.visits, 5);
    assert.equal(r.totals.calls, 2);
    assert.equal(r.totals.new_leads, 4);
    assert.deepEqual(r.funnel, {
      added: 4,
      reached: { quotation_sent: 2, closing: 1, converted: 1, onboarded: 1 }, // "got at least this far"
      not_interested: 1,
    });
    assert.equal(r.totals.won, 1);
    assert.equal(r.totals.won_value, 50000);
    assert.deepEqual(r.pipeline.quotation_sent, { n: 1, value: 80000 });
    assert.deepEqual(r.lost_reasons, [{ reason: 'Price too high', n: 1 }]);
    const asha = r.people.find((x) => x.id === a.id);
    assert.equal(asha.days_active, 2);
    assert.equal(asha.moved.quotation_sent, 2);
    assert.equal(r.people[0].id, a.id, 'busiest first');
    assert.ok(r.people.some((x) => x.id === b.id && x.visits === 1));
    // The admin can narrow to one person; a salesperson only ever sees their own numbers.
    const onlyB = (await f.boss.get(`/reports?from=${yesterday}&to=${t}&owner=${b.id}`)).data;
    assert.equal(onlyB.totals.visits, 1);
    assert.equal(onlyB.funnel.added, 1);
    const own = (await cb.get(`/reports?from=${yesterday}&to=${t}&owner=${a.id}`)).data;
    assert.equal(own.owner.id, b.id);
    assert.equal(own.totals.won, 0);
    assert.equal(own.people.length, 1);
    // Bad and future dates are put right.
    const fixed = (await f.boss.get(`/reports?from=nope&to=2999-01-01`)).data;
    assert.equal(fixed.to, t);
    assert.equal(fixed.from, U.monthStart(t));
    const csv = await f.boss.get(`/reports/people.csv?from=${yesterday}&to=${t}`);
    assert.match(csv.data, /Salesperson,Visits,Calls/);
    assert.match(csv.data, /Asha Rao,4,2,2,2\.0,3,2,6,1,0,1,0,0,0,0,0,0,0,1,1,1,50000,1,1,80000/);
  } finally {
    f.close();
  }
});

test('import: reading dates, amounts, stages, phone cells, headers and CSV files', () => {
  const I = require('../src/import-core');
  const { readSheet } = require('../src/sheet');
  const t = '2026-12-10';
  assert.equal(I.dateOf('05/12/2026', t), '2026-12-05'); // day first, as in India
  assert.equal(I.dateOf('5-1-27', t), '2027-01-05');
  assert.equal(I.dateOf('12/31/2026', t, true), '2026-12-31');
  assert.equal(I.dateOf('15th Jan 2027', t), '2027-01-15');
  assert.equal(I.dateOf('Jan 15', t), '2026-01-15');
  assert.equal(I.dateOf('2027-01-15 10:30', t), '2027-01-15');
  assert.equal(I.dateOf(46036, t), '2026-01-14'); // an Excel date number
  assert.equal(I.dateOf('31/02/2027', t), undefined);
  assert.equal(I.dateOf('next week', t), undefined);
  assert.equal(I.monthFirstColumn(['12/31/2026', '01/05/2027']), true);
  assert.equal(I.monthFirstColumn(['31/12/2026', '01/05/2027']), false);
  assert.equal(I.amountOf('₹1,50,000'), 150000);
  assert.equal(I.amountOf('1.5 L'), 150000);
  assert.equal(I.amountOf('45k'), 45000);
  assert.equal(I.amountOf('Rs. 60,000/-'), 60000);
  assert.equal(I.amountOf(2.5e6), 2500000);
  assert.ok(Number.isNaN(I.amountOf('call for price')));
  assert.equal(I.stageOf(''), 'interested');
  assert.equal(I.stageOf('Visited'), 'interested', 'the old first stage is In follow-up now');
  assert.equal(I.stageOf('In follow-up'), 'interested');
  assert.equal(I.stageOf('Not Intrested'), 'not_interested');
  assert.equal(I.stageOf('Quotation Sent'), 'quotation_sent');
  assert.equal(I.stageOf('WON'), 'converted');
  assert.equal(I.stageOf('maybe later'), null);
  assert.deepEqual(I.phonesOf('98200 22222 / 98200 33333'), ['98200 22222', '98200 33333']);
  assert.deepEqual(I.phonesOf(9820011111), ['9820011111']);
  assert.deepEqual(I.guessMapping(['Name', 'Owner Mobile No. (WhatsApp)', 'Mobile', 'Date of next visit', 'Remarks / feedback', 'Assigned to']), {
    0: 'business_name', 1: 'owner_mobile', 2: 'business_mobile', 3: 'next_followup_date', 4: 'comment', 5: 'salesperson',
  });
  // CSV: quotes, commas inside a cell, semicolons, and an old Excel save that isn't UTF-8.
  assert.deepEqual(readSheet(Buffer.from('﻿Shop,Remarks\r\n"Cafe, Bar","said ""call later"""\r\n'), 'a.csv'), [
    ['Shop', 'Remarks'],
    ['Cafe, Bar', 'said "call later"'],
  ]);
  assert.deepEqual(readSheet(Buffer.from('Shop;Area\nCafe;Powai\n'), 'b.csv'), [['Shop', 'Area'], ['Cafe', 'Powai']]);
  assert.deepEqual(readSheet(Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x0a]), 'c.csv'), [['Café']]);
  assert.throws(() => readSheet(Buffer.from('not a spreadsheet'), 'old.xls'), /old \.xls file/);
});

test('import: an Excel sheet becomes leads; problems and duplicates are shown first; undo', async () => {
  const fs = require('fs');
  const path = require('path');
  const f = await freshServer();
  try {
    const add = async (name, mobile, pin) => (await f.boss.post('/users', { name, mobile, city: 'Mumbai', pin })).data.user;
    const ravi = await add('Ravi Patil', '9811100081', '582914');
    const priya = await add('Priya Deshmukh', '9811100082', '693027');
    const existing = (await f.boss.post('/leads', { business_name: 'Spice Route', business_mobile: '9820044444', owner_id: ravi.id })).data.lead;
    const xlsx = fs.readFileSync(path.join(__dirname, 'fixtures', 'leads.xlsx'));

    // Salespeople can't import.
    const r = client(f.at);
    await r.pinLogin('9811100081', '582914');
    assert.equal((await r.upload('/import/upload', xlsx, 'leads.xlsx')).status, 403);

    const up = await f.boss.upload('/import/upload', xlsx, 'leads.xlsx');
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.equal(up.data.header_row, 3); // the title row above the header is skipped
    assert.equal(up.data.rows, 6);
    assert.equal(up.data.mapping[1], 'business_name');
    assert.equal(up.data.mapping[6], 'owner_mobile');
    assert.equal(up.data.mapping[13], 'salesperson');
    const base = { token: up.data.token, mapping: up.data.mapping };

    // Without a default salesperson, unknown names and empty cells can't be placed.
    let c = (await f.boss.post('/import/check', base)).data;
    assert.deepEqual(
      { ready: c.counts.ready, duplicates: c.counts.duplicates, errors: c.counts.errors },
      { ready: 2, duplicates: 1, errors: 3 }
    );
    const byName = Object.fromEntries(c.salesperson_values.map((x) => [x.value, x.user_id]));
    assert.deepEqual(byName, { Ravi: ravi.id, priya: priya.id, 'Ravi Patil': ravi.id, 'Unknown Guy': null });
    assert.deepEqual(Object.fromEntries(c.stage_values.map((x) => [x.value, x.stage])), {
      Interested: 'interested', Quotation: 'quotation_sent', Hot: 'interested', 'Not interested': 'not_interested',
      visited: 'interested', Won: 'converted',
    });
    assert.equal(c.rows[0].state, 'error'); // problems come first
    assert.ok(c.rows.find((x) => x.business_name === 'Gold Gym').problems.includes('No phone number'));
    assert.match(c.rows.find((x) => x.business_name === 'Cafe Mocha Two').duplicate, /Same number as row 5/);

    // With a default salesperson, and "Unknown Guy" pointed at Ravi.
    const choices = { ...base, owner_id: priya.id, owner_map: { 'Unknown Guy': ravi.id } };
    c = (await f.boss.post('/import/check', choices)).data;
    assert.deepEqual({ ready: c.counts.ready, duplicates: c.counts.duplicates, errors: c.counts.errors }, { ready: 3, duplicates: 2, errors: 1 });
    const spice = c.rows.find((x) => x.business_name === 'Spice Route');
    assert.equal(spice.duplicate_id, existing.id);

    const done = await f.boss.post('/import/commit', choices);
    assert.equal(done.status, 201, JSON.stringify(done.data));
    assert.equal(done.data.added, 3);
    // The upload is used up.
    assert.equal((await f.boss.post('/import/commit', choices)).status, 410);

    const leads = (await f.boss.get('/leads?limit=50')).data.leads;
    const get = (name) => leads.find((l) => l.business_name === name);
    const cafe = get('Cafe Mocha');
    assert.equal(cafe.salesperson, 'Priya Deshmukh');
    assert.equal(cafe.status, 'quotation_sent');
    assert.equal(cafe.quote_amount, 150000);
    assert.equal(cafe.owner_mobile, '9820022222');
    assert.equal(cafe.next_followup_date, '2027-01-20');
    assert.equal(cafe.last_contact_date, '2026-11-28');
    assert.equal(cafe.last_comment, 'Sent rates on WhatsApp\nOther number: 9820033333');
    const sai = get('Hotel Sai Palace');
    assert.equal(sai.salesperson, 'Ravi Patil');
    assert.equal(sai.business_mobile, '2228501111');
    assert.equal(sai.next_followup_date, '2027-01-15'); // a real Excel date cell
    assert.equal(sai.city, 'Mumbai');
    const lodge = get('Lodge Comfort');
    assert.equal(lodge.status, 'converted');
    assert.equal(lodge.quote_amount, 60000);
    assert.equal(lodge.salesperson, 'Priya Deshmukh');
    assert.ok(!get('Gold Gym') && !get('Cafe Mocha Two'));

    // Ravi sees only his own imported lead.
    const mine = (await r.get('/leads')).data.leads.map((l) => l.business_name).sort();
    assert.deepEqual(mine, ['Hotel Sai Palace', 'Spice Route']);

    // Imported leads aren't "new leads added today" in reports.
    const rep = (await f.boss.get('/reports')).data;
    assert.equal(rep.totals.new_leads, 1);
    assert.equal(rep.funnel.added, 1);

    const log = (await f.boss.get('/audit?kind=leads')).data.entries.map((e) => e.summary);
    assert.ok(log.includes('Imported 3 leads from leads.xlsx for Priya Deshmukh (3 skipped)'), log.join(' | '));

    // Undo keeps leads someone has already worked on.
    const p = client(f.at);
    await p.pinLogin('9811100082', '693027');
    assert.equal((await p.post(`/leads/${lodge.id}/interactions`, { demo: 'not_done', comment: 'Setup on Monday', next_followup_date: tomorrow, next_followup_time: '11:00' })).status, 201);
    const imports = (await f.boss.get('/imports')).data.imports;
    assert.equal(imports[0].added, 3);
    const undo = await f.boss.post(`/imports/${imports[0].id}/undo`, {});
    assert.deepEqual(undo.data, { removed: 2, kept: 1 });
    const left = (await f.boss.get('/leads?limit=50')).data.leads.map((l) => l.business_name).sort();
    assert.deepEqual(left, ['Lodge Comfort', 'Spice Route']);

    // Files that can't be read say why.
    assert.match((await f.boss.upload('/import/upload', Buffer.from('Shop,Area\n'), 'empty.csv')).data.error, /No rows found/);
    assert.match((await f.boss.upload('/import/upload', Buffer.from('xx'), 'old.xls')).data.error, /Save As/);
    const noPhone = await f.boss.upload('/import/upload', Buffer.from('Shop,Area\nCafe,Powai\n'), 'x.csv');
    assert.match((await f.boss.post('/import/check', { token: noPhone.data.token, mapping: noPhone.data.mapping, owner_id: ravi.id })).data.error, /phone number/);
  } finally {
    f.close();
  }
});

test('offline saves: sending the same save twice adds it once; the day it was saved on the phone is kept', async () => {
  const f = await freshServer();
  try {
    await f.boss.post('/users', { name: 'Om Field', mobile: '9811100091', city: 'Pune', pin: '582914' });
    const c = client(f.at);
    await c.pinLogin('9811100091', '582914');
    const t = U.today();
    const yesterday = U.addDays(t, -1);
    const key = 'k-' + Math.random().toString(36).slice(2, 12);
    const body = { business_name: 'Offline Cafe', business_mobile: '9822000301', visit: { demo: 'not_done', comment: 'Met in the basement', interest: 'interested', next_followup_date: yesterday } };
    const headers = { 'Idempotency-Key': key, 'X-Saved-On': yesterday };
    const a = await c.post('/leads', body, { headers });
    assert.equal(a.status, 201, JSON.stringify(a.data));
    // The phone never got the answer and sends it again.
    const b = await c.post('/leads', body, { headers });
    assert.equal(b.status, 201);
    assert.equal(b.data.lead.id, a.data.lead.id);
    const mine = (await c.get('/leads')).data.leads.filter((l) => l.business_name === 'Offline Cafe');
    assert.equal(mine.length, 1);
    // Saved yesterday: the lead, the visit and the follow-up check all use yesterday.
    const lead = (await c.get(`/leads/${a.data.lead.id}`)).data;
    assert.equal(lead.lead.created_date, yesterday);
    assert.equal(lead.interactions[0].date, yesterday);
    assert.equal(lead.lead.next_followup_date, yesterday);
    // A visit logged offline on the same lead, sent twice.
    const vkey = 'v-' + Math.random().toString(36).slice(2, 12);
    const v1 = await c.post(`/leads/${a.data.lead.id}/interactions`, { demo: 'not_done', kind: 'call', comment: 'Called back', interest: 'interested', next_followup_date: yesterday }, { headers: { 'Idempotency-Key': vkey, 'X-Saved-On': yesterday } });
    const v2 = await c.post(`/leads/${a.data.lead.id}/interactions`, { demo: 'not_done', kind: 'call', comment: 'Called back', interest: 'interested', next_followup_date: yesterday }, { headers: { 'Idempotency-Key': vkey, 'X-Saved-On': yesterday } });
    assert.equal(v1.status, 201);
    assert.equal(v2.status, 201);
    assert.equal(v2.data.interactions.length, 2);
    // A failed save isn't remembered, so it can be fixed and sent again with the same key.
    const bad = await c.post('/leads', { business_name: 'No phone' }, { headers: { 'Idempotency-Key': 'retry-key-1' } });
    assert.equal(bad.status, 400);
    const good = await c.post('/leads', { business_name: 'No phone', business_mobile: '9822000302' }, { headers: { 'Idempotency-Key': 'retry-key-1' } });
    assert.equal(good.status, 201);
    // Keys belong to one person: someone else's key is just a new save.
    const other = client(f.at);
    await other.login('boss', 'boss-password-1');
    assert.equal((await other.post('/leads', { ...body, business_name: 'Boss copy', business_mobile: '9822000303' }, { headers })).data.lead.business_name, 'Boss copy');
    // "Saved on" more than 7 days ago, or in the future, is ignored.
    const old = await c.post('/leads', { business_name: 'Old', business_mobile: '9822000304', visit: { demo: 'not_done', comment: 'x', next_followup_date: yesterday } }, { headers: { 'X-Saved-On': U.addDays(t, -9) } });
    assert.equal(old.status, 400);
    assert.match(old.data.error, /in the past/);
    assert.equal((await c.post('/leads', { business_name: 'Odd key', business_mobile: '9822000305' }, { headers: { 'Idempotency-Key': 'bad key!' } })).status, 400);
  } finally {
    f.close();
  }
});

test('reminders: messages are encrypted and signed to the Web Push standard', () => {
  const crypto = require('crypto');
  const ece = require('http_ece');
  const { encrypt, vapidAuth, loadKeys, checkSubscription } = require('../src/push');
  // The phone's side: its key pair and secret.
  const phone = crypto.createECDH('prime256v1');
  phone.generateKeys();
  const auth = crypto.randomBytes(16);
  const msg = JSON.stringify({ title: 'Call at 4:30 pm: Sharma Sweets', body: 'Bring the price list ₹' });
  const box = encrypt(msg, phone.getPublicKey('base64url'), auth.toString('base64url'));
  // Decrypted by an independent implementation (by the standard's author).
  const plain = ece.decrypt(box, { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') });
  assert.equal(plain.toString(), msg);
  assert.notEqual(box.toString('latin1').includes('Sharma'), true, 'the push service sees no text');

  // VAPID: a JWT signed with the server key, for the push service's origin.
  const keys = loadKeys(':memory:', {});
  const h = vapidAuth('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://crm.example.com', Date.UTC(2026, 0, 1));
  const [, t, k] = h.match(/^vapid t=([^,]+), k=(\S+)$/);
  assert.equal(k, keys.publicKey);
  const [head, body, sig] = t.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(Buffer.from(body, 'base64url')), { aud: 'https://fcm.googleapis.com', exp: Date.UTC(2026, 0, 1) / 1000 + 43200, sub: 'https://crm.example.com' });
  const pub = Buffer.from(k, 'base64url');
  const verifyKey = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${body}`), { key: verifyKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));

  // Only the browsers' push services, and real keys.
  const ok = { endpoint: 'https://fcm.googleapis.com/fcm/send/x1', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } };
  assert.equal(checkSubscription(ok).endpoint, ok.endpoint);
  assert.ok(checkSubscription({ ...ok, endpoint: 'https://web.push.apple.com/QOk' }));
  assert.ok(checkSubscription({ ...ok, endpoint: 'https://wns2-pn1p.notify.windows.com/w/?token=x' }));
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.example.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://169.254.169.254/latest', 'not a url']) {
    assert.throws(() => checkSubscription({ ...ok, endpoint }), /isn't supported|invalid reminder address/, endpoint);
  }
  assert.throws(() => checkSubscription({ ...ok, keys: { ...ok.keys, auth: 'short' } }), /invalid reminder keys/);
  const offCurve = Buffer.alloc(65, 7);
  offCurve[0] = 4;
  assert.throws(() => checkSubscription({ ...ok, keys: { ...ok.keys, p256dh: offCurve.toString('base64url') } }), /invalid reminder keys/);
});

test('reminders: 9 am summary and 15 minutes before a timed follow-up, each sent once', async () => {
  const crypto = require('crypto');
  const ece = require('http_ece');
  const inbox = [];
  const gone = new Set();
  const phones = new Map();
  const fakePush = async (url, init) => {
    if (gone.has(url)) return new Response('', { status: 410 });
    const phone = phones.get(url);
    const plain = ece.decrypt(Buffer.from(init.body), { version: 'aes128gcm', privateKey: phone.ecdh, authSecret: phone.auth });
    inbox.push({ url, headers: init.headers, msg: JSON.parse(plain) });
    return new Response('', { status: 201 });
  };
  const f = await freshServer({ push: { fetchImpl: fakePush, extraHosts: ['push.test'] } });
  try {
    const newPhone = (name) => {
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.generateKeys();
      const auth = crypto.randomBytes(16).toString('base64url');
      const endpoint = `https://push.test/${name}`;
      phones.set(endpoint, { ecdh, auth });
      return { endpoint, keys: { p256dh: ecdh.getPublicKey('base64url'), auth } };
    };
    const boss = f.boss;
    assert.equal((await boss.post('/users', { name: 'Ravi Patil', mobile: '9822000401', city: 'Mumbai', pin: '482913' })).status, 201);
    assert.equal((await boss.post('/users', { name: 'Priya', mobile: '9822000402', city: 'Pune', pin: '731846' })).status, 201);
    const ravi = client(f.at);
    await ravi.pinLogin('9822000401', '482913');
    const priya = client(f.at);
    await priya.pinLogin('9822000402', '731846');

    const tomorrow = U.addDays(U.today(), 1);
    const lead = async (who, name, phone, fu) => {
      const r = await who.post('/leads', {
        business_name: name, business_type: 'Cafe', area: 'Powai', sub_area: 'Main road', owner_mobile: phone,
        visit: { demo: 'not_done', kind: 'visit', met_with: 'owner', comment: 'Met', status: 'interested', interest: 'interested', next_followup_date: tomorrow, next_followup_type: 'call', ...fu },
      });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data.lead;
    };
    const timed = await lead(ravi, 'Sharma Sweets', '9822000411', { next_followup_time: '16:30', next_followup_note: 'Bring the price list' });
    await lead(ravi, 'Hotel Blue', '9822000412', { next_followup_type: 'visit', interest: 'ready' });
    const late = await lead(ravi, 'Old Cafe', '9822000413', {});
    await lead(priya, 'Pune Bakery', '9822000414', {});
    f.db.prepare('UPDATE leads SET next_followup_date = ? WHERE id = ?').run(U.addDays(tomorrow, -3), late.id);
    // Gone cold (due 40 days before the reminder day): left out of the morning counts.
    const coldOne = await lead(ravi, 'Cold Kitchen', '9822000415', {});
    f.db.prepare("UPDATE leads SET next_followup_date = ?, status = 'interested' WHERE id = ?").run(U.addDays(tomorrow, -40), coldOne.id);

    // Turning reminders on: the key, a subscription, a test message.
    const key = await ravi.get('/push/key');
    assert.equal(key.status, 200);
    assert.equal(Buffer.from(key.data.key, 'base64url').length, 65);
    assert.equal(key.data.time, '09:00');
    assert.equal((await ravi.post('/push/test')).status, 400, 'nothing to send to yet');
    const bad = await ravi.post('/push/subscribe', { ...newPhone('x'), endpoint: 'https://attacker.example/x' });
    assert.equal(bad.status, 400);
    const raviPhone = newPhone('ravi');
    assert.equal((await ravi.post('/push/subscribe', raviPhone)).status, 200);
    assert.equal((await ravi.post('/push/subscribe', raviPhone)).data.phones, 1, 'same phone again is not a second one');
    const t = await ravi.post('/push/test');
    assert.equal(t.status, 200, JSON.stringify(t.data));
    assert.equal(inbox.pop().msg.title, 'Reminders are on');
    assert.equal((await priya.post('/push/subscribe', newPhone('priya'))).status, 200);
    const bossPhone = newPhone('boss');
    assert.equal((await boss.post('/push/subscribe', bossPhone)).status, 200);

    const at = (hhmm) => new Date(`${tomorrow}T${hhmm}:00+05:30`);
    const app = f.reminders;
    assert.equal(await app.tick(at('08:59')), 0, 'nothing before 9');
    assert.equal(await app.tick(at('09:00')), 3);
    const byUrl = Object.fromEntries(inbox.splice(0).map((m) => [m.url.split('/').pop(), m]));
    assert.equal(byUrl.ravi.msg.title, 'Today: 2 follow-ups (1 hot, 1 warm), 1 overdue');
    assert.match(byUrl.ravi.msg.body, /^Hotel Blue \(hot, visit\), Sharma Sweets \(warm, call 4:30 pm\) and 1 more$/, 'Hot first');
    assert.equal(byUrl.priya.msg.title, 'Today: 1 follow-up (1 warm)');
    assert.doesNotMatch(byUrl.priya.msg.body, /Sharma|Hotel/, 'only her own leads');
    assert.equal(byUrl.boss.msg.title, 'Team today: 3 follow-ups (1 hot, 2 warm), 1 overdue');
    assert.equal(byUrl.boss.msg.body, 'Ravi Patil 3, Priya 1');
    assert.match(byUrl.ravi.headers.Authorization, /^vapid t=.+, k=/);
    assert.equal(byUrl.ravi.headers['Content-Encoding'], 'aes128gcm');
    assert.equal(await app.tick(at('09:01')), 0, 'once a day');
    f.db.prepare("DELETE FROM reminders_sent WHERE key LIKE 'day:%'").run();
    assert.equal(await app.tick(at('12:01')), 0, 'not sent more than 3 hours late');

    // Timed follow-up: 15 minutes before, once.
    assert.equal(await app.tick(at('16:14')), 0);
    assert.equal(await app.tick(at('16:15')), 1);
    const m = inbox.pop();
    assert.equal(m.url, raviPhone.endpoint);
    assert.deepEqual(m.msg, { title: 'Call at 4:30 pm: Sharma Sweets', body: 'Bring the price list', url: `/#/leads/${timed.id}`, tag: `lead-${timed.id}` });
    assert.equal(await app.tick(at('16:20')), 0, 'not twice');
    // Moved to a new time: reminded again for the new time.
    assert.equal((await ravi.post(`/leads/${timed.id}/followup`, { next_followup_date: tomorrow, next_followup_time: '18:00', next_followup_type: 'visit' })).status, 200);
    assert.equal(await app.tick(at('17:50')), 1);
    assert.equal(inbox.pop().msg.title, 'Visit at 6 pm: Sharma Sweets');
    // Several at the same time: one message, setups and Hot first.
    for (const [name, phone, extra] of [['Tea Stall', '9822000416', {}], ['Juice Bar', '9822000417', { interest: 'ready' }], ['Pan Shop', '9822000418', {}], ['Snack Hut', '9822000419', {}]]) {
      await lead(ravi, name, phone, { next_followup_time: '19:00', ...extra });
    }
    assert.equal(await app.tick(at('18:45')), 1, 'one message for four');
    assert.deepEqual(inbox.pop().msg, {
      title: '4 follow-ups at 7 pm',
      body: 'Juice Bar (call), Tea Stall (call), Pan Shop (call) and 1 more',
      url: '/#/',
      tag: `at-${tomorrow}-19:00`,
    });
    assert.equal(await app.tick(at('18:50')), 0, 'not twice');

    // A phone that turned reminders off at the push service is forgotten.
    gone.add(raviPhone.endpoint);
    const dead = await ravi.post('/push/test');
    assert.deepEqual([dead.status, dead.data.sent], [200, 0]);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM push_subs WHERE endpoint = ?').get(raviPhone.endpoint).n, 0);

    // A phone handed to someone else moves to them; turning off removes it.
    gone.clear();
    assert.equal((await ravi.post('/push/subscribe', bossPhone)).status, 200);
    assert.equal(f.db.prepare('SELECT user_id FROM push_subs WHERE endpoint = ?').get(bossPhone.endpoint).user_id, f.db.prepare("SELECT id FROM users WHERE name = 'Ravi Patil'").get().id);
    assert.equal((await ravi.post('/push/unsubscribe', { endpoint: bossPhone.endpoint })).status, 200);
    assert.equal((await ravi.post('/push/test')).status, 400);

    // Deactivated people get nothing.
    const pid = f.db.prepare("SELECT id FROM users WHERE name = 'Priya'").get().id;
    assert.equal((await boss.patch(`/users/${pid}`, { active: false })).status, 200);
    f.db.prepare('DELETE FROM reminders_sent').run();
    await app.tick(at('09:30'));
    assert.ok(!inbox.some((x) => x.url.endsWith('/priya')));
  } finally {
    f.close();
  }
});

test('admin sets up their own mobile and PIN: first time without password, later with it', async () => {
  const f = await freshServer();
  try {
    const { boss, at, db } = f;
    const me = (await boss.get('/me')).data.user;
    assert.equal(me.has_pin, false);
    // Salespeople can't use it, and nobody can PIN-login as the admin yet.
    const s = await boss.post('/users', { name: 'Ravi Patil', mobile: '9876543210', city: 'Mumbai', pin: '482913' });
    const ravi = client(at);
    await ravi.pinLogin('9876543210', '482913');
    assert.equal((await ravi.post('/me/pin-login', { mobile: '9811111111', pin: '739182' })).status, 400);
    // Checks: a salesperson's number, a weak PIN, a non-mobile.
    assert.match((await boss.post('/me/pin-login', { mobile: '9876543210', pin: '739182' })).data.error, /Ravi Patil already uses/);
    assert.match((await boss.post('/me/pin-login', { mobile: '9811111111', pin: '123456' })).data.error, /too easy/);
    assert.match((await boss.post('/me/pin-login', { mobile: '12345', pin: '739182' })).data.error, /10-digit|phone number/);
    const laptop = client(at);
    await laptop.login('boss', 'boss-password-1');
    // Just logged in with the password: no need to type it again.
    const set = await boss.post('/me/pin-login', { mobile: '98111 11111', pin: '739182' });
    assert.equal(set.status, 200, JSON.stringify(set.data));
    assert.equal(set.data.user.has_pin, true);
    assert.equal((await boss.get('/me')).data.user.has_pin, true, 'still logged in on this phone');
    assert.equal((await laptop.get('/me')).status, 200, 'adding a PIN signs nobody out');
    const phone = client(at);
    const r = await phone.pinLogin('9811111111', '739182');
    assert.equal(r.data.user.role, 'admin');
    assert.equal((await phone.get('/users')).status, 200, 'a full admin login');
    // Changing it later needs the password, even on a fresh login.
    assert.match((await phone.post('/me/pin-login', { mobile: '9811111111', pin: '582047' })).data.error, /current password/);
    assert.match((await phone.post('/me/pin-login', { mobile: '9811111111', pin: '582047', password: 'nope' })).data.error, /wrong/);
    assert.equal((await phone.post('/me/pin-login', { mobile: '9811111111', pin: '582047', password: 'boss-password-1' })).status, 200);
    assert.equal((await boss.get('/me')).status, 401, 'other phones signed out on a change');
    assert.equal((await laptop.get('/me')).status, 401);
    // An older login can't set it up without the password either.
    db.prepare("UPDATE sessions SET created_at = '2020-01-01T00:00:00.000Z'").run();
    db.prepare('UPDATE users SET pin_hash = NULL WHERE username = ?').run('boss');
    assert.match((await phone.post('/me/pin-login', { mobile: '9811111111', pin: '582047' })).data.error, /current password/);
    assert.equal((await phone.post('/me/pin-login', { mobile: '9811111111', pin: '582047', password: 'boss-password-1' })).status, 200);

    // Five wrong PINs lock the PIN route only; the password still works, and the message says so.
    const thief = client(at);
    for (let i = 0; i < 4; i++) assert.equal((await thief.post('/login', { mobile: '9811111111', pin: '000001' })).status, 401);
    const locked = await thief.post('/login', { mobile: '9811111111', pin: '000002' });
    assert.equal(locked.status, 429);
    assert.match(locked.data.error, /log in with your username and password/);
    await client(at).login('boss', 'boss-password-1');
    // Setting it up again clears the lock.
    assert.equal((await phone.post('/me/pin-login', { mobile: '9811111111', pin: '582047', password: 'boss-password-1' })).status, 200);
    await client(at).pinLogin('9811111111', '582047');

    // Team edits: another admin can't set this admin's PIN; a new number turns PIN login off.
    const bossId = me.id;
    assert.match((await phone.patch(`/users/${bossId}`, { pin: '582047' })).data.error, /from My account/);
    assert.equal((await phone.patch(`/users/${bossId}`, { mobile: '9822222222' })).status, 200);
    assert.equal((await client(at).post('/login', { mobile: '9822222222', pin: '582047' })).status, 401);
    assert.ok(db.prepare("SELECT summary FROM audit_log WHERE action = 'user.edit'").all().some((a) => /turned off Admin's PIN login, because the mobile changed/i.test(a.summary)));
    // Turning it off.
    const p2 = client(at);
    await p2.login('boss', 'boss-password-1');
    assert.equal((await p2.post('/me/pin-login', { mobile: '9822222222', pin: '582047' })).status, 200);
    assert.equal((await p2.del('/me/pin-login')).data.user.has_pin, false);
    assert.equal((await client(at).post('/login', { mobile: '9822222222', pin: '582047' })).status, 401);
    const audit = db.prepare("SELECT summary FROM audit_log WHERE action = 'user.pin' ORDER BY id").all().map((a) => a.summary);
    assert.deepEqual(audit.slice(0, 2), ['Set up mobile and PIN login', 'Changed their mobile and PIN login']);
    assert.equal(audit.at(-1), 'Turned off mobile and PIN login');
    assert.equal(s.status, 201);
  } finally {
    f.close();
  }
});

test('typing in old records: back-dated new lead, older visits go into history only', async () => {
  const f = await freshServer();
  try {
    const { boss, at, db } = f;
    const s = await boss.post('/users', { name: 'Ravi Patil', mobile: '9876543210', city: 'Mumbai', pin: '482913' });
    const raviId = s.data.user.id;
    const d = (n) => U.addDays(today, -n);
    // The admin enters a lead visited 40 days ago, for Ravi.
    const add = await boss.post('/leads', {
      business_name: 'Old Bakery', owner_mobile: '9000000011', city: 'Mumbai', owner_id: raviId,
      visit: { demo: 'not_done', kind: 'visit', date: d(40), comment: 'First visit', status: 'interested', interest: 'interested', next_followup_date: tomorrow },
    });
    assert.equal(add.status, 201, JSON.stringify(add.data));
    const lead = add.data.lead;
    assert.deepEqual([lead.created_date, lead.stage_since, lead.last_contact_date], [d(40), d(40), d(40)]);
    assert.equal(lead.salesperson, 'Ravi Patil');
    // A later visit moves things on as usual.
    let r = await boss.post(`/leads/${lead.id}/interactions`, {
      demo: 'not_done',
      kind: 'call', date: d(10), comment: 'Sent price list', status: 'quotation_sent', quote_amount: 25000, interest: 'interested', next_followup_date: U.addDays(today, 3),
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual([r.data.lead.status, r.data.lead.stage_since, r.data.lead.next_followup_date], ['quotation_sent', d(10), U.addDays(today, 3)]);
    // A visit in between, typed in afterwards: kept in the history, changes nothing else.
    r = await boss.post(`/leads/${lead.id}/interactions`, {
      demo: 'not_done',
      kind: 'visit', date: d(25), comment: 'Met the manager', status: 'not_interested', lost_reason: 'Price', next_followup_date: tomorrow,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const l = r.data.lead;
    assert.deepEqual(
      [l.status, l.stage_since, l.last_contact_date, l.next_followup_date, l.quote_amount, l.lost_reason],
      ['quotation_sent', d(10), d(10), U.addDays(today, 3), 25000, null]
    );
    const mid = r.data.interactions.find((i) => i.comment === 'Met the manager');
    assert.deepEqual([mid.date, mid.status_after, mid.next_followup_date], [d(25), null, null]);
    assert.equal(r.data.interactions.length, 3);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'lead.stage'").get().n, 1, 'no stage move logged');
    // Same day as the last visit still counts as the latest.
    r = await boss.post(`/leads/${lead.id}/interactions`, { demo: 'not_done', kind: 'visit', date: d(10), comment: 'Second visit that day', status: 'closing', interest: 'interested', next_followup_date: U.addDays(today, 3) });
    assert.equal(r.data.lead.status, 'closing', JSON.stringify(r.data));

    // A mistyped year is caught.
    const old = await boss.post(`/leads/${lead.id}/interactions`, { demo: 'not_done', kind: 'visit', date: '2019-05-01', comment: 'x' });
    assert.match(old.data.error, /more than 3 years ago/);
    // A salesperson's new lead is always dated the day it is saved.
    const ravi = client(at);
    await ravi.pinLogin('9876543210', '482913');
    const own = await ravi.post('/leads', {
      business_name: 'Ravi Shop', owner_mobile: '9000000022', visit: { demo: 'not_done', kind: 'visit', date: d(5), comment: 'Visited', interest: 'maybe', next_followup_date: tomorrow },
    });
    assert.equal(own.status, 201, JSON.stringify(own.data));
    assert.deepEqual([own.data.lead.created_date, own.data.lead.last_contact_date], [today, d(5)]);
  } finally {
    f.close();
  }
});

test('city list: fixed by the admin; salespeople and leads use only listed cities', async () => {
  const f = await freshServer();
  try {
    const { boss, at, db } = f;
    // Before any list is saved, any city is accepted (as before).
    const s = await boss.post('/users', { name: 'Ravi Patil', mobile: '9876543210', city: 'Mumbai', pin: '482913' });
    assert.equal(s.status, 201, JSON.stringify(s.data));
    // An existing install starts with the cities already in use.
    createApp({ db });
    assert.deepEqual(JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'cities'").get().value), ['Mumbai']);
    assert.deepEqual((await boss.get('/meta')).data.cities, ['Mumbai']);
    // The admin adds cities; spaces and repeats are cleaned up.
    let r = await boss.put('/cities', { cities: ['Mumbai', ' pune ', 'Pune', 'Nashik'] });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data.cities, ['Mumbai', 'pune', 'Nashik']);
    assert.deepEqual((await boss.get('/meta')).data.cities, ['Mumbai', 'pune', 'Nashik']);
    const ravi = client(at);
    await ravi.pinLogin('9876543210', '482913');
    assert.equal((await ravi.put('/cities', { cities: [] })).status, 403, 'only the admin');
    // A city where someone works can't be taken off.
    assert.match((await boss.put('/cities', { cities: ['pune'] })).data.error, /Ravi Patil works in Mumbai/);
    // Unlisted cities are refused for new people, for moves and for the admin's leads.
    assert.match((await boss.post('/users', { name: 'Asha', mobile: '9876500000', city: 'Delhi', pin: '583920' })).data.error, /Delhi is not on the city list/);
    r = await boss.post('/users', { name: 'Asha', mobile: '9876500000', city: 'PUNE', pin: '583920' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.user.city, 'pune', 'spelled as on the list');
    assert.match((await boss.patch(`/users/${s.data.user.id}`, { city: 'Delhi' })).data.error, /not on the city list/);
    assert.equal((await boss.patch(`/users/${s.data.user.id}`, { city: 'Nashik' })).status, 200);
    assert.match((await boss.post('/leads', { business_name: 'X', owner_mobile: '9000000001', city: 'Delhi' })).data.error, /not on the city list/);
    const lead = await boss.post('/leads', { business_name: 'Y', owner_mobile: '9000000002', city: 'nashik' });
    assert.equal(lead.status, 201, JSON.stringify(lead.data));
    assert.equal(lead.data.lead.city, 'Nashik');
    // A salesperson never chooses: their leads go under their city.
    r = await ravi.post('/leads', { business_name: 'Z', owner_mobile: '9000000003', city: 'Delhi', area: 'Gangapur Road' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.lead.city, 'Nashik');
    // Mumbai is free now, so it can go. The change is in the activity log.
    assert.equal((await boss.put('/cities', { cities: ['pune', 'Nashik', 'Thane'] })).status, 200);
    const log = db.prepare("SELECT summary FROM audit_log WHERE action = 'cities' ORDER BY id").all().map((x) => x.summary);
    assert.deepEqual(log, ['Changed the city list: added pune, Nashik', 'Changed the city list: added Thane; removed Mumbai']);
    assert.ok(JSON.stringify((await boss.get('/audit?kind=team')).data).includes('added Thane'));
  } finally {
    f.close();
  }
});

test('demo done or not; the stage groups on the Leads tabs', async () => {
  const f = await freshServer();
  try {
    const { boss } = f;
    const add = (name, mobile, visit) => boss.post('/leads', { business_name: name, owner_name: 'Sunil', owner_mobile: mobile, city: 'Pune', visit: { demo: 'not_done', kind: 'visit', comment: 'Visited', interest: 'interested', next_followup_date: tomorrow, ...visit } });
    let r = await add('A', '9000000101', { demo: 'done', status: 'interested' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const a = r.data.lead;
    assert.equal((await boss.get(`/leads/${a.id}`)).data.interactions[0].demo, 'done');
    assert.match((await add('B', '9000000102', { demo: 'maybe' })).data.error, /Demo is either done or not done/);
    // The first visit must say; later visits and calls may skip it.
    assert.match((await add('B', '9000000102', { demo: '' })).data.error, /Choose Demo done or Demo not done/);
    r = await boss.post(`/leads/${a.id}/interactions`, { comment: 'Dropped in', met_with: 'owner', interest: 'interested', next_followup_date: tomorrow });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    // The form doesn't ask for the name: it comes from the lead.
    assert.equal(r.data.interactions[0].met_name, 'Sunil');
    assert.equal((await boss.post(`/leads/${a.id}/interactions`, { kind: 'call', comment: 'Rang them', interest: 'interested', next_followup_date: tomorrow })).status, 201);
    r = await boss.post(`/leads/${a.id}/interactions`, { demo: 'not_done', kind: 'call', comment: 'Called back', status: 'closing', interest: 'ready', next_followup_date: tomorrow });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual(r.data.interactions.map((i) => i.demo), ['not_done', null, null, 'done']);
    await add('C', '9000000103', {});
    await add('D', '9000000104', { status: 'quotation_sent', quote_amount: 12000 });
    await add('E', '9000000105', { status: 'converted', quote_amount: 30000, next_followup_time: '10:00' });
    await add('F', '9000000106', { status: 'not_interested', lost_reason: 'Price' });
    const names = async (status) => (await boss.get(`/leads?status=${status}`)).data.leads.map((l) => l.business_name).sort();
    assert.deepEqual(await names('interested'), ['C']);
    assert.deepEqual(await names('visited'), ['C'], 'an old link to Visited shows In follow-up');
    assert.deepEqual(await names('follow_up'), ['C'], 'old links to the In follow-up group');
    assert.deepEqual(await names('closing'), ['A']);
    assert.deepEqual(await names('won'), ['E']);
    assert.deepEqual(await names('dropped'), ['F']);
    assert.deepEqual(await names('quotation_sent'), ['D'], 'single stages still work');
    // The Excel file has a Demo column on the visits sheet.
    const { readSheet } = require('../src/sheet');
    const core = require('../src/sheet-core');
    const zlib = require('zlib');
    const x = (await boss.get('/export/leads.xlsx', { raw: true })).data;
    const sheet2 = zlib.inflateRawSync(core.zipEntries(x).get('xl/worksheets/sheet2.xml').data).toString();
    assert.match(sheet2, />Demo</);
    assert.match(sheet2, />Done</);
    assert.match(sheet2, />Not done</);
    assert.ok(readSheet(x, 'x.xlsx').length > 1);
    // Reports: demos given, and how leads with a demo do against leads without.
    const rep = (await boss.get('/reports')).data;
    assert.equal(rep.totals.demos, 1);
    assert.deepEqual(rep.demo_effect, { with_demo: { leads: 1, won: 0 }, without_demo: { leads: 4, won: 1 } });
    const me = rep.people.find((x) => x.name === 'Admin' || x.role === 'admin');
    assert.deepEqual([me.demos, me.demo_won], [1, 0]);
    // A demo on a lead that is later won counts as won after the demo.
    await boss.post(`/leads/${a.id}/interactions`, { kind: 'visit', demo: 'done', comment: 'Signed', status: 'converted', quote_amount: 40000, next_followup_date: tomorrow, next_followup_time: '10:00' });
    const rep2 = (await boss.get('/reports')).data;
    assert.deepEqual(rep2.demo_effect.with_demo, { leads: 1, won: 1 });
    assert.equal(rep2.people.find((x) => x.role === 'admin').demo_won, 1);
    assert.match((await boss.get('/reports/people.csv')).data, /Demos given,Leads won after their demo/);
  } finally {
    f.close();
  }
});

test('Home: Lost touch (30+ days overdue) and open leads with no next step; marking one dropped', async () => {
  const f = await freshServer();
  try {
    const { boss, db } = f;
    const d = (n) => U.addDays(today, -n);
    const add = async (name, mobile, visit) => {
      const r = await boss.post('/leads', { business_name: name, owner_mobile: mobile, city: 'Pune',
        visit: { kind: 'visit', demo: 'not_done', comment: 'Visited', status: 'interested', interest: 'interested', next_followup_date: tomorrow, ...visit } });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data.lead.id;
    };
    const due = (id, date) => db.prepare('UPDATE leads SET next_followup_date = ? WHERE id = ?').run(date, id);
    const a = await add('Cold Cafe', '9000000201', {});
    const b = await add('Late Lodge', '9000000202', {});
    const c = await add('Signed Salon', '9000000203', { status: 'converted', quote_amount: 30000, next_followup_time: '11:00' });
    // Leads from before follow-ups were required can still have none.
    const dd = await add('Drifting Diner', '9000000204', {});
    due(dd, null);
    await add('Gone Gym', '9000000205', { status: 'not_interested', lost_reason: 'Too small', next_followup_date: null });
    await add('Done Spa', '9000000206', { status: 'onboarded', quote_amount: 20000, next_followup_date: null });
    due(a, d(35));
    due(b, d(5));
    due(c, d(40)); // signed: still overdue, never "cold"
    let h = (await boss.get('/dashboard')).data;
    assert.deepEqual(h.cold.map((l) => l.business_name), ['Cold Cafe']);
    assert.deepEqual(h.overdue.map((l) => l.business_name), ['Signed Salon', 'Late Lodge']);
    assert.equal(h.cold_days, 30);
    assert.equal(h.no_next_count, 1);
    assert.deepEqual(h.no_next.map((l) => l.business_name), ['Drifting Diner']);
    // Exactly 30 days is not cold yet.
    due(a, d(30));
    assert.equal((await boss.get('/dashboard')).data.cold.length, 0);
    due(a, d(31));
    // Setting a date for a lead with none says "set", not "moved".
    let r = await boss.post(`/leads/${dd}/followup`, { next_followup_date: tomorrow, next_followup_type: 'call' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.interactions[0].comment, /^Follow-up set for /);
    assert.equal((await boss.get('/dashboard')).data.no_next_count, 0);
    // Mark dropped: Not interested, reason "No response", follow-up cleared.
    assert.ok((await boss.get('/meta')).data.lost_reasons.includes('No response'));
    r = await boss.post(`/leads/${a}/stage`, { status: 'not_interested', lost_reason: 'No response', comment: 'No response for 31 days.' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual([r.data.lead.status, r.data.lead.lost_reason, r.data.lead.next_followup_date], ['not_interested', 'No response', null]);
    h = (await boss.get('/dashboard')).data;
    assert.equal(h.cold.length, 0);
    assert.equal(h.no_next_count, 0, 'a dropped lead needs no next step');
  } finally {
    f.close();
  }
});

test('what the customer said: Hot, Warm, Cold; follow-up windows; Setup date; Lost touch order', async () => {
  const f = await freshServer();
  try {
    const { boss, db } = f;
    const t = U.today();
    const in_ = (n) => U.addDays(t, n);
    const visit = (extra) => ({ kind: 'visit', demo: 'not_done', comment: 'Met', status: 'interested', next_followup_date: in_(1), ...extra });
    const add = (name, mobile, v) => boss.post('/leads', { business_name: name, owner_mobile: mobile, city: 'Pune', visit: visit(v) });

    // The answer is required before Setup, and every open lead needs a next date.
    assert.match((await add('A', '9000000301', {})).data.error, /Choose what the customer said/);
    assert.match((await add('A', '9000000301', { interest: 'ready', next_followup_date: null })).data.error, /Pick the next follow-up date/);
    assert.match((await add('A', '9000000301', { interest: 'great' })).data.error, /Choose what the customer said/);
    // Hot: the follow-up must fall within its 7 days; Warm, within 21; Cold, any time.
    let r = await add('A', '9000000301', { interest: 'ready', next_followup_date: in_(7) });
    assert.match(r.data.error, /A Hot lead needs a follow-up by .+\. Pick a nearer date, or choose Interested\./);
    r = await add('A', '9000000301', { interest: 'ready', next_followup_date: in_(6) });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const hot = r.data.lead;
    assert.deepEqual([hot.interest, hot.interest_date], ['ready', t]);
    assert.equal(U.temperature(hot, t), 'hot');
    assert.match((await add('B', '9000000302', { interest: 'interested', next_followup_date: in_(21) })).data.error, /A Warm lead needs a follow-up by .+ or choose Maybe later/);
    const warm = (await add('B', '9000000302', { interest: 'interested', next_followup_date: in_(20) })).data.lead;
    const cold = (await add('C', '9000000303', { interest: 'maybe', next_followup_date: in_(90) })).data.lead;
    assert.equal(U.temperature(cold, t), 'cold');
    const unrated = (await boss.post('/leads', { business_name: 'D', owner_mobile: '9000000304', city: 'Pune' })).data.lead;
    db.prepare('UPDATE leads SET next_followup_date = ? WHERE id = ?').run(in_(1), unrated.id);

    // Time cools a lead: Ready to buy 8 days ago is Warm now, and its window runs to day 27.
    db.prepare('UPDATE leads SET interest_date = ? WHERE id = ?').run(in_(-8), hot.id);
    assert.equal(U.temperature({ ...hot, interest_date: in_(-8) }, t), 'warm');
    assert.equal(U.badgeEnds({ ...hot, interest_date: in_(-8) }, t), in_(19));
    db.prepare('UPDATE leads SET interest_date = ? WHERE id = ?').run(t, hot.id);

    // Leads list: filter and "Hottest first".
    const names = async (qs) => (await boss.get(`/leads?${qs}`)).data.leads.map((l) => l.business_name);
    assert.deepEqual(await names('temp=hot'), ['A']);
    assert.deepEqual(await names('temp=warm'), ['B']);
    assert.deepEqual(await names('temp=cold'), ['C']);
    assert.deepEqual(await names('temp=none'), ['D']);
    assert.deepEqual((await names('sort=hot')).slice(0, 3), ['A', 'B', 'C']);
    assert.deepEqual((await boss.get('/leads')).data.temp_counts, { hot: 1, warm: 1, cold: 1, none: 1 });

    // Rescheduling keeps to the window; past it, the answer has to step down, and history says so.
    r = await boss.post(`/leads/${hot.id}/followup`, { next_followup_date: in_(10) });
    assert.match(r.data.error, /A Hot lead needs a follow-up by .+ change what they said to Interested\./);
    assert.match((await boss.post(`/leads/${hot.id}/followup`, { next_followup_date: null })).data.error, /Pick the next follow-up date/, 'an open lead keeps a date');
    assert.match((await boss.post(`/leads/${hot.id}/followup`, { next_followup_date: in_(10), interest: 'ready' })).data.error, /step a Hot or Warm lead down/);
    r = await boss.post(`/leads/${hot.id}/followup`, { next_followup_date: in_(10), interest: 'interested', reason: 'Owner travelling' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual([r.data.lead.interest, r.data.lead.next_followup_date], ['interested', in_(10)]);
    assert.match(r.data.interactions[0].comment, /^Follow-up moved from .+ to .+\. Now Interested: Owner travelling$/);
    assert.equal(r.data.interactions[0].interest, 'interested');
    // A new answer restarts the clock.
    r = await boss.post(`/leads/${hot.id}/interactions`, visit({ kind: 'call', interest: 'ready', next_followup_date: in_(2) }));
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual([r.data.lead.interest, r.data.lead.interest_date], ['ready', t]);

    // Setup: the agreed amount, and the setup date and time.
    assert.match((await boss.post(`/leads/${warm.id}/stage`, { status: 'converted', comment: 'Signed' })).data.error, /Enter the agreed amount/);
    assert.match((await boss.post(`/leads/${warm.id}/stage`, { status: 'converted', comment: 'Signed', quote_amount: 40000 })).data.error, /Pick the setup date/);
    assert.match((await boss.post(`/leads/${warm.id}/stage`, { status: 'converted', comment: 'Signed', quote_amount: 40000, next_followup_date: in_(3) })).data.error, /Pick the setup time/);
    r = await boss.post(`/leads/${warm.id}/stage`, { status: 'converted', comment: 'Signed', quote_amount: 40000, next_followup_date: in_(3), next_followup_time: '11:00' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual([r.data.lead.status, r.data.lead.next_followup_date, r.data.lead.next_followup_time], ['converted', in_(3), '11:00']);
    assert.equal(U.temperature(r.data.lead, t), null, 'no badge at Setup');
    r = await boss.post(`/leads/${warm.id}/followup`, { next_followup_date: in_(4), next_followup_time: '12:00', reason: 'Owner busy' });
    assert.match(r.data.interactions[0].comment, /^Setup moved from .+ to .+ 12 pm: Owner busy$/);
    // Logged as a visit at Setup: no answer needed, but the setup date and time are.
    assert.match((await boss.post(`/leads/${warm.id}/interactions`, visit({ status: undefined, next_followup_time: undefined }))).data.error, /Pick the setup time/);
    // Converted: the final amount (the saved one counts); a follow-up is optional.
    r = await boss.post(`/leads/${warm.id}/interactions`, visit({ status: 'onboarded', next_followup_date: null, quote_amount: 42000 }));
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual([r.data.lead.status, r.data.lead.quote_amount, r.data.lead.next_followup_date], ['onboarded', 42000, null]);
    assert.equal(r.data.interactions[0].interest, null);

    // Home: a missed setup heads Overdue, then Hot, then Warm; Setup with no date heads No next step.
    const setup = (await add('E', '9000000305', { status: 'converted', quote_amount: 10000, next_followup_time: '10:00' })).data.lead;
    const due = (id, date) => db.prepare('UPDATE leads SET next_followup_date = ? WHERE id = ?').run(date, id);
    for (const id of [cold.id, hot.id, setup.id, unrated.id]) due(id, in_(-2));
    const warm2 = (await add('F', '9000000306', { interest: 'interested' })).data.lead;
    due(warm2.id, in_(-2));
    const h = (await boss.get('/dashboard')).data;
    assert.deepEqual(h.overdue.map((l) => l.business_name), ['E', 'A', 'F', 'C', 'D']);
    due(setup.id, null);
    due(unrated.id, null);
    assert.deepEqual((await boss.get('/dashboard')).data.no_next.map((l) => l.business_name), ['E', 'D']);

    // Import: Hot / Warm / Cold in a rating column, or in the stage column.
    const I = require('../src/import-core');
    assert.deepEqual(['Hot', 'warm', 'COLD', 'Ready to buy', 'x', ''].map(I.ratingOf), ['ready', 'interested', 'maybe', 'ready', undefined, null]);
    assert.equal(I.stageOf('Setup'), 'converted');
    assert.equal(I.stageOf('Setup done'), 'onboarded');
    const csv = 'Shop,Mobile,Stage,Rating,Last visit\nHot Shop,9822000501,Hot,,\nRated Shop,9822000502,Quotation,Warm,\nOld Hot,9822000503,In follow-up,Hot,2026-01-05\nOdd,9822000504,In follow-up,Sunny,\n';
    const up = await boss.upload('/import/upload', Buffer.from(csv), 'r.csv');
    assert.equal(up.data.mapping[3], 'rating');
    const plan = { token: up.data.token, mapping: up.data.mapping, owner_id: 1 };
    const chk = (await boss.post('/import/check', plan)).data;
    assert.ok(chk.rows.find((x) => x.business_name === 'Odd').warnings.some((p) => /Rating "Sunny"/.test(p)));
    assert.equal((await boss.post('/import/commit', plan)).status, 201);
    const got = (n) => db.prepare('SELECT interest, interest_date, status FROM leads WHERE business_name = ?').get(n);
    assert.deepEqual(got('Hot Shop'), { interest: 'ready', interest_date: t, status: 'interested' });
    assert.deepEqual(got('Rated Shop'), { interest: 'interested', interest_date: t, status: 'quotation_sent' });
    assert.deepEqual(got('Old Hot'), { interest: 'ready', interest_date: '2026-01-05', status: 'interested' }, 'counted from the last visit');
    assert.equal(got('Odd').interest, null);
  } finally {
    f.close();
  }
});

test('Still deciding: Warm for 21 days like Interested; a step down from Hot; in the export and import', async () => {
  const f = await freshServer();
  try {
    const { boss, db } = f;
    const t = U.today();
    const in_ = (n) => U.addDays(t, n);
    const visit = (extra) => ({ kind: 'visit', demo: 'not_done', comment: 'Comparing two vendors', status: 'interested', next_followup_date: in_(7), ...extra });
    const add = (name, mobile, v) => boss.post('/leads', { business_name: name, owner_mobile: mobile, city: 'Pune', visit: visit(v) });

    // Warm: the follow-up must fall within 21 days, as for Interested.
    assert.match((await add('S', '9000000401', { interest: 'deciding', next_followup_date: in_(21) })).data.error, /A Warm lead needs a follow-up by/);
    let r = await add('S', '9000000401', { interest: 'deciding' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const s = r.data.lead;
    assert.deepEqual([s.interest, s.interest_date], ['deciding', t]);
    assert.equal(U.temperature(s, t), 'warm');
    assert.equal(U.badgeEnds(s, t), in_(20));
    assert.equal(U.temperature({ ...s, interest_date: in_(-21) }, t), 'cold');
    // The SQL agrees: Warm in the list, and Cold once 21 days have passed.
    const names = async (qs) => (await boss.get(`/leads?${qs}`)).data.leads.map((l) => l.business_name);
    assert.deepEqual(await names('temp=warm'), ['S']);
    db.prepare('UPDATE leads SET interest_date = ? WHERE id = ?').run(in_(-21), s.id);
    assert.deepEqual(await names('temp=cold'), ['S']);
    db.prepare('UPDATE leads SET interest_date = ? WHERE id = ?').run(t, s.id);

    // A visit can say it; the history keeps it.
    r = await boss.post(`/leads/${s.id}/interactions`, { kind: 'call', comment: 'Still comparing', interest: 'deciding', status: 'quotation_sent', quote_amount: 40000, next_followup_date: in_(7) });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.interactions[0].interest, 'deciding');

    // Hot can step down to Still deciding when the date has to go past its week; Warm can't.
    const hot = (await add('H', '9000000402', { interest: 'ready', next_followup_date: in_(1) })).data.lead;
    r = await boss.post(`/leads/${hot.id}/followup`, { next_followup_date: in_(10), interest: 'deciding' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.interactions[0].comment, /\. Now Still deciding$/);
    assert.equal(U.temperature(r.data.lead, t), 'warm');
    assert.match((await boss.post(`/leads/${s.id}/followup`, { next_followup_date: in_(30), interest: 'deciding' })).data.error, /step a Hot or Warm lead down/);

    // Import words; the export spells it out.
    const I = require('../src/import-core');
    assert.deepEqual(['Still deciding', 'evaluating', 'Undecided'].map(I.ratingOf), ['deciding', 'deciding', 'deciding']);
    assert.match((await boss.get('/export/leads.csv')).data, /\n\d+,S,.*,Still deciding,/);
  } finally {
    f.close();
  }
});

test('reports: Hot, Warm, Cold per person; Hot won within the week; follow-ups on time; setups', async () => {
  const f = await freshServer();
  try {
    const { boss, db } = f;
    const s = await boss.post('/users', { name: 'Ravi Patil', mobile: '9876500001', city: 'Pune', pin: '482913' });
    const ravi = s.data.user.id;
    const d = (n) => U.addDays(today, -n);
    const mk = async (name, mobile) => (await boss.post('/leads', { business_name: name, owner_mobile: mobile, city: 'Pune', owner_id: ravi })).data.lead.id;
    const ins = db.prepare(`INSERT INTO interactions (lead_id, user_id, kind, date, comment, interest, status_from, status_after, next_followup_date, created_at)
      VALUES (?, ?, ?, ?, 'x', ?, ?, ?, ?, '2026-01-01T00:00:00Z')`);
    const it = (lead, kind, date, { interest = null, from = 'interested', to = null, next = null } = {}) => ins.run(lead, ravi, kind, date, interest, from, to, next);
    const set = (id, cols) => db.prepare(`UPDATE leads SET ${Object.keys(cols).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...cols, id });

    // X: on time while Hot, moved early (just replanned), late while Warm, then not done while Cold.
    const x = await mk('X', '9000000401');
    it(x, 'visit', d(20), { interest: 'ready', to: 'interested', next: d(18) });
    it(x, 'call', d(18), { interest: 'ready', to: 'interested', next: d(10) });
    it(x, 'note', d(12), { next: d(8) });
    it(x, 'visit', d(5), { interest: 'maybe', to: 'interested', next: d(3) });
    set(x, { interest: 'maybe', interest_date: d(5), next_followup_date: d(3) });
    // Y: Ready to buy; the follow-up two days later never happened (moved to Setup a day after it:
    // late); won within the week; the setup date moved after it passed (late), done late, Converted.
    const y = await mk('Y', '9000000402');
    it(y, 'visit', d(10), { interest: 'ready', to: 'interested', next: d(8) });
    it(y, 'note', d(7), { to: 'converted', next: d(5) });
    it(y, 'note', d(4), { from: 'converted', next: d(3) });
    it(y, 'visit', d(2), { from: 'converted', to: 'onboarded' });
    set(y, { status: 'onboarded', interest: 'ready', interest_date: d(10), quote_amount: 1000, next_followup_date: null });
    // Z: said Ready to buy three times, never won.
    const z = await mk('Z', '9000000403');
    for (const n of [40, 25, 1]) it(z, 'visit', d(n), { interest: 'ready', to: 'interested', next: n === 1 ? today : null });
    set(z, { interest: 'ready', interest_date: d(1), next_followup_date: today });
    // W: at Setup, setup date moved twice.
    const w = await mk('W', '9000000404');
    it(w, 'note', d(9), { to: 'converted', next: d(6) });
    it(w, 'note', d(6), { from: 'converted', next: d(1) });
    it(w, 'note', d(1), { from: 'converted', next: U.addDays(today, 2) });
    set(w, { status: 'converted', stage_since: d(9), quote_amount: 500, next_followup_date: U.addDays(today, 2) });
    // V: added straight at Setup (its first visit says so): a setup scheduled too.
    const v = await mk('V', '9000000405');
    it(v, 'visit', d(3), { from: 'converted', to: 'converted', next: U.addDays(today, 3) });
    set(v, { status: 'converted', stage_since: d(3), quote_amount: 700, next_followup_date: U.addDays(today, 3) });

    const r = (await boss.get(`/reports?from=${d(30)}&to=${today}`)).data;
    assert.deepEqual(r.temps, { hot: 1, warm: 0, cold: 1, none: 0 });
    assert.deepEqual(r.hot_won, { said: 3, won_in_week: 1 });
    assert.deepEqual(r.hot_again.map((l) => [l.business_name, l.times]), [['Z', 3]]);
    assert.deepEqual([r.followups.on_time, r.followups.late, r.followups.not_done], [1, 4, 1]);
    assert.deepEqual(r.followups.by_temp.hot, { on_time: 1, late: 1, not_done: 0 });
    assert.deepEqual(r.followups.by_temp.warm, { on_time: 0, late: 1, not_done: 0 });
    assert.deepEqual(r.followups.by_temp.cold, { on_time: 0, late: 0, not_done: 1 });
    assert.deepEqual(r.followups.by_temp.setup, { on_time: 0, late: 2, not_done: 0 });
    assert.deepEqual([r.setups.scheduled, r.setups.done, r.setups.avg_days], [3, 1, 5]);
    assert.deepEqual(r.setups.pushed.map((l) => [l.business_name, l.times]), [['W', 2]]);
    const me = r.people.find((p) => p.name === 'Ravi Patil');
    assert.deepEqual([me.temp.hot, me.hot_said, me.hot_won, me.followups.late, me.setups_done], [1, 3, 1, 4, 1]);
  } finally {
    f.close();
  }
});
