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
  const noCity = await admin.post('/users', { name: 'X', username: 'nocity', password: 'xxxx-xxxx-1' });
  assert.equal(noCity.status, 400, 'a salesperson must have a city');
  const a = await admin.post('/users', { name: 'Ravi', username: 'ravi', password: 'ravi-pass-123', mobile: '98765 43210', city: 'Mumbai' });
  assert.equal(a.status, 201);
  assert.equal(a.data.user.city, 'Mumbai');
  raviId = a.data.user.id;
  const b = await admin.post('/users', { name: 'Priya', username: 'priya', password: 'priya-pass-123', city: ' pune ' });
  assert.equal(b.data.user.city, 'pune');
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
    business_type: 'Restaurant',
    outlets: 4,
    city: 'Pune', // ignored: Ravi works in Mumbai
    area: 'Powai',
    sub_area: 'Hiranandani  Gardens',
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
    visit: { comment: 'Not now', next_followup_date: today, next_followup_type: 'visit' },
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
    visit: { comment: 'x', next_followup_date: tomorrow, next_followup_time: '25:00' },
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
  assert.equal((await priya.post(`/leads/${raviLead.id}/interactions`, { comment: 'x' })).status, 404);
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
  assert.equal(dash.data.pipeline.interested, 1);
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
    next_followup_date: next,
    next_followup_type: 'visit',
    next_followup_note: 'Carry price list',
    status: 'quotation_sent',
  };
  const noPrice = await ravi.post(`/leads/${raviLead.id}/interactions`, call);
  assert.equal(noPrice.status, 400);
  assert.match(noPrice.data.error, /quotation amount/);
  const r = await ravi.post(`/leads/${raviLead.id}/interactions`, { ...call, quote_amount: '45,000' });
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
    comment: 'x',
    next_followup_date: U.addDays(today, -1),
  });
  assert.equal(past.status, 400);
  const future = await ravi.post(`/leads/${raviLead.id}/interactions`, { comment: 'x', date: tomorrow });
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
      visit: { comment: 'Visited', met_with: 'owner', ...visit },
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
  const noReason = await priya.post(`/leads/${b.data.lead.id}/interactions`, { comment: 'Went with a cheaper vendor', status: 'not_interested' });
  assert.equal(noReason.status, 400);
  assert.match(noReason.data.error, /why/);
  const lost = await priya.post(`/leads/${b.data.lead.id}/interactions`, {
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
  const won = await priya.post(`/leads/${a.data.lead.id}/interactions`, { comment: 'Signed', status: 'converted', quote_amount: 55000 });
  assert.equal(won.status, 201);
  d = (await priya.get('/dashboard')).data;
  assert.equal(d.pipeline_value.quotation_sent, 0);
  assert.equal(d.pipeline_value.converted, 55000);
  const byAmount = (await priya.get('/leads?sort=amount')).data.leads;
  assert.equal(byAmount[0].id, b.data.lead.id, 'biggest quotation first');

  // Reviving a lost lead clears the old reason.
  const back = await priya.post(`/leads/${b.data.lead.id}/interactions`, { comment: 'Vendor let them down, wants to talk again', status: 'interested', next_followup_date: tomorrow });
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
  assert.match((await admin.get('/export/leads.csv')).data, /Business number/);
  assert.match((await admin.get('/export/leads.csv')).data, /Quotation amount \(Rs\),Not interested reason/);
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
  assert.equal(renamed.status, 'visited', '"new" is now "visited"');
  assert.equal(db2.prepare('SELECT status_after FROM interactions WHERE lead_id = 8').get().status_after, 'visited');
  db2.prepare("UPDATE leads SET status = 'onboarded' WHERE id = 7").run();
  assert.throws(() => db2.prepare("UPDATE leads SET status = 'setup_done' WHERE id = 7").run(), /CHECK/);
  db2.close();
});
