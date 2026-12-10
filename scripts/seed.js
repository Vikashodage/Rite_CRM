'use strict';
/* Fills an EMPTY database with demo salespeople and leads so you can try the app.
   Usage: npm run seed            (refuses if there are already leads)
   Logins created: admin / (ADMIN_PASSWORD or "admin-demo-1"), ravi / ravi-demo-1, priya / priya-demo-1 */

const path = require('path');
const { openDb } = require('../src/db');
const { ensureAdmin } = require('../src/app');
const { hashPassword } = require('../src/auth');
const U = require('../src/util');

async function main() {
  const file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'rite-crm.db');
  const db = openDb(file);
  if (db.prepare('SELECT COUNT(*) AS n FROM leads').get().n > 0) {
    console.error('This database already has leads. Seeding is only for an empty database.');
    process.exit(1);
  }
  await ensureAdmin(db, { ...process.env, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin-demo-1' });
  const now = U.nowIso();
  const addUser = async (name, username, pw, mobile) => {
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) return existing.id;
    return db
      .prepare("INSERT INTO users (name, username, mobile, password_hash, role, active, created_at) VALUES (?, ?, ?, ?, 'sales', 1, ?)")
      .run(name, username, mobile, await hashPassword(pw), now).lastInsertRowid;
  };
  const ravi = await addUser('Ravi Patil', 'ravi', 'ravi-demo-1', '9822000001');
  const priya = await addUser('Priya Deshmukh', 'priya', 'priya-demo-1', '9822000002');

  const t = U.today();
  const d = (n) => U.addDays(t, n);
  const shops = [
    [ravi, 'Sharma Electricals', 'Electronics', 'Pune', 'Kothrud', 'Rakesh Sharma', '9822011111', 'Wants a demo of the billing software. Asked to call after the 12th.', 'interested', d(0), 'call', 'Confirm demo time', -2],
    [ravi, 'Shree Ganesh Kirana', 'Kirana / grocery', 'Pune', 'Karve Nagar', 'Mahesh Kulkarni', '9822011112', 'Owner was busy. Manager said come back on Friday morning.', 'new', d(0), 'visit', 'Meet owner before 11 am', -3],
    [ravi, 'Om Sai Medical', 'Medical / pharmacy', 'Pune', 'Warje', 'Sunil Jadhav', '9822011113', 'Using a competitor, contract ends next month. Send rates on WhatsApp.', 'interested', d(1), 'call', 'Share rate card', -1],
    [ravi, 'Hotel Annapurna', 'Restaurant / hotel', 'Pune', 'Deccan', 'Vijay Shetty', '9822011114', 'Interested in 3 counters. Needs approval from partner.', 'interested', d(1), 'visit', 'Bring printed quote', -4],
    [ravi, 'Patil Hardware', 'Hardware', 'Pune', 'Kothrud', 'Anil Patil', '9822011115', 'Asked for a callback in the evening.', 'new', d(-2), 'call', null, -6],
    [ravi, 'Gupta Garments', 'Clothing / textiles', 'Pune', 'Laxmi Road', 'Rajesh Gupta', '9822011116', 'Signed up for the annual plan.', 'converted', null, null, null, -8],
    [ravi, 'New Bharat Traders', 'Wholesaler', 'Pune', 'Market Yard', 'Imran Shaikh', '9822011117', 'Wants pricing for 5 branches.', 'interested', d(3), 'visit', 'Meet accounts head', -1],
    [ravi, 'Look Smart Salon', 'Salon / beauty', 'Pune', 'Aundh', 'Neha Joshi', '9822011118', 'Not interested right now, already has software.', 'not_interested', null, null, null, -5],
    [priya, 'Mahalaxmi Sweets', 'Retail shop', 'Mumbai', 'Dadar', 'Prakash More', '9833011111', 'Will decide after Diwali rush. Call next week.', 'new', d(0), 'call', null, -7],
    [priya, 'City Mobile Gallery', 'Electronics', 'Mumbai', 'Andheri West', 'Farhan Khan', '9833011112', 'Needs inventory module, asked for a demo at the shop.', 'interested', d(1), 'visit', 'Laptop demo', -2],
    [priya, 'Swami Distributors', 'Distributor', 'Mumbai', 'Bhiwandi', 'Kiran Shah', '9833011113', 'Spoke to manager, owner travelling.', 'new', d(-1), 'visit', 'Owner back on Monday', -9],
    [priya, 'Fresh Mart', 'Kirana / grocery', 'Mumbai', 'Borivali', 'Deepak Rao', '9833011114', 'Interested, comparing two quotes.', 'interested', d(4), 'call', null, -3],
  ];
  const insLead = db.prepare(`INSERT INTO leads (owner_id, business_name, business_type, status, city, area, owner_name, owner_mobile,
    manager_name, manager_mobile, next_followup_date, next_followup_type, next_followup_note, last_contact_date, created_by, created_date, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insInt = db.prepare(`INSERT INTO interactions (lead_id, user_id, kind, date, met_with, met_name, comment, status_after,
    next_followup_date, next_followup_type, next_followup_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  db.transaction(() => {
    for (const [owner, name, type, city, area, person, mobile, comment, status, next, nextType, note, ago] of shops) {
      const date = d(ago);
      const id = insLead.run(owner, name, type, status, city, area, person, mobile, null, null, next, nextType, note, date, owner, date, now, now).lastInsertRowid;
      insInt.run(id, owner, 'visit', date, 'owner', person, comment, status, next, nextType, note, now);
    }
    // A few visits today so the activity numbers aren't all zero.
    const extra = [
      [ravi, 'Kothari Paints', 'Hardware', 'Pune', 'Bibwewadi', 'Sanjay Kothari', '9822011119', 'Asked to visit again with a sample report.', 'interested', d(2), 'visit', 'Carry sample report'],
      [priya, 'Royal Bakery', 'Retail shop', 'Mumbai', 'Bandra', 'Joseph D’Souza', '9833011115', 'Liked the demo video. Wants a call tomorrow.', 'interested', d(1), 'call', null],
    ];
    for (const [owner, name, type, city, area, person, mobile, comment, status, next, nextType, note] of extra) {
      const id = insLead.run(owner, name, type, status, city, area, person, mobile, null, null, next, nextType, note, t, owner, t, now, now).lastInsertRowid;
      insInt.run(id, owner, 'visit', t, 'owner', person, comment, status, next, nextType, note, now);
    }
  })();
  console.log(`Demo data added to ${file}.`);
  console.log('Logins: admin / ' + (process.env.ADMIN_PASSWORD || 'admin-demo-1') + ' (if newly created), ravi / ravi-demo-1, priya / priya-demo-1');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
