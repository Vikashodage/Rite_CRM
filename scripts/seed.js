'use strict';
/* Fills an EMPTY database with demo salespeople and leads so you can try the app.
   Usage: npm run seed            (refuses if there are already leads)
   Logins created: admin / (ADMIN_PASSWORD or "admin-demo-1"); salespeople log in with mobile
   number and PIN: Ravi 98220 00001 / 482913 (Mumbai), Priya 98220 00002 / 731846 (Pune).
   The sample data lives in demo/sample-data.js. */

const path = require('path');
const { openDb } = require('../src/db');
const { ensureAdmin } = require('../src/app');
const { hashPin, loadPinKey } = require('../src/auth');
const U = require('../src/util');
const SAMPLE = require('../demo/sample-data');

async function main() {
  const file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'rite-crm.db');
  const db = openDb(file);
  if (db.prepare('SELECT COUNT(*) AS n FROM leads').get().n > 0) {
    console.error('This database already has leads. Seeding is only for an empty database.');
    process.exit(1);
  }
  await ensureAdmin(
    db,
    { ...process.env, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin-demo-1' },
    { allowDemo: !process.env.ADMIN_PASSWORD }
  );
  const pinKey = loadPinKey(file).key;
  const now = U.nowIso();
  const ids = {};
  for (const u of SAMPLE.users) {
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(u.username);
    ids[u.username] = existing
      ? existing.id
      : db
          .prepare(
            "INSERT INTO users (name, username, mobile, city, password_hash, pin_hash, role, active, created_at) VALUES (?, ?, ?, ?, 'pin-only', ?, 'sales', 1, ?)"
          )
          .run(u.name, u.username, u.mobile, u.city, await hashPin(u.pin, pinKey), now).lastInsertRowid;
  }
  const cityOf = Object.fromEntries(SAMPLE.users.map((u) => [u.username, u.city]));

  const t = U.today();
  const insLead = db.prepare(`INSERT INTO leads (owner_id, business_name, business_type, outlets, status, city, area, sub_area,
    address, owner_name, owner_mobile, manager_name, manager_mobile, staff_name, staff_mobile, business_mobile,
    quote_amount, lost_reason, interest, interest_date, stage_since, next_followup_date, next_followup_time, next_followup_type, next_followup_note, last_contact_date,
    created_by, created_date, created_at, updated_at)
    VALUES (@owner_id, @business_name, @business_type, @outlets, @status, @city, @area, @sub_area,
    @address, @owner_name, @owner_mobile, @manager_name, @manager_mobile, @staff_name, @staff_mobile, @business_mobile,
    @quote_amount, @lost_reason, @interest, @interest_date, @stage_since, @next_followup_date, @next_followup_time, @next_followup_type, @next_followup_note, @last_contact_date,
    @owner_id, @created_date, @now, @now)`);
  const insInt = db.prepare(`INSERT INTO interactions (lead_id, user_id, kind, date, met_with, met_name, demo, comment, status_after, status_from,
    next_followup_date, next_followup_time, next_followup_type, next_followup_note, quote_amount, lost_reason, interest, created_at)
    VALUES (@lead_id, @user_id, @kind, @date, @met_with, @met_name, @demo, @comment, @status_after, @status_from,
    @next_followup_date, @next_followup_time, @next_followup_type, @next_followup_note, @quote_amount, @lost_reason, @interest, @now)`);

  const fu = (v) => ({
    next_followup_date: v.next ? U.addDays(t, v.next.in) : null,
    next_followup_time: (v.next && v.next.time) || null,
    next_followup_type: v.next ? v.next.type : null,
    next_followup_note: (v.next && v.next.note) || null,
  });

  db.transaction(() => {
    for (const s of SAMPLE.leads) {
      const owner = ids[s.by];
      const first = s.visits[0];
      const last = s.visits[s.visits.length - 1];
      const met = s.visits.filter((v) => v.kind !== 'note');
      const lastMet = met[met.length - 1];
      const said = s.visits.filter((v) => v.answer).pop();
      // Walk the visits to find each one's previous stage and when the current stage began.
      let cur = first.status;
      let since = first.ago;
      const from = s.visits.map((v) => {
        const f = cur;
        if (v.status && v.status !== cur) {
          cur = v.status;
          since = v.ago;
        }
        return f;
      });
      const leadId = insLead.run({
        owner_id: owner,
        business_name: s.name,
        business_type: s.type,
        outlets: s.outlets || null,
        status: cur,
        city: cityOf[s.by],
        area: s.area,
        sub_area: s.sub_area,
        address: s.address || null,
        owner_name: s.owner ? s.owner[0] : null,
        owner_mobile: s.owner ? s.owner[1] : null,
        manager_name: s.manager ? s.manager[0] : null,
        manager_mobile: s.manager ? s.manager[1] : null,
        staff_name: s.staff ? s.staff[0] : null,
        staff_mobile: s.staff ? s.staff[1] : null,
        business_mobile: s.business || null,
        quote_amount: s.visits.reduce((a, v) => v.amount || a, null),
        lost_reason: cur === 'not_interested' ? lastMet.reason || null : null,
        interest: said ? said.answer : null,
        interest_date: said ? U.addDays(t, said.ago) : null,
        stage_since: U.addDays(t, since),
        ...fu(last),
        last_contact_date: U.addDays(t, lastMet.ago),
        created_date: U.addDays(t, first.ago),
        now,
      }).lastInsertRowid;
      s.visits.forEach((v, i) => {
        insInt.run({
          lead_id: leadId,
          user_id: owner,
          kind: v.kind,
          date: U.addDays(t, v.ago),
          met_with: v.met,
          met_name: s[v.met] ? s[v.met][0] : null,
          demo: v.demo || (v.kind === 'visit' ? 'not_done' : null),
          comment: v.said,
          status_after: v.status || null,
          status_from: from[i],
          quote_amount: v.amount || null,
          lost_reason: v.reason || null,
          interest: v.answer || null,
          ...fu(v),
          now,
        });
      });
    }
  })();
  console.log(`Demo data added to ${file}.`);
  console.log('Admin login: admin / ' + (process.env.ADMIN_PASSWORD || 'admin-demo-1') + ' (if newly created)');
  for (const u of SAMPLE.users) console.log(`${u.name} (${u.city}): mobile ${u.mobile}, PIN ${u.pin}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
