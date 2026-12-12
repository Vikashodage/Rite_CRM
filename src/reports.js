'use strict';

/*
 * Reports for a date range.
 *
 * Visits, calls and new leads count for whoever logged them. Stage moves, wins, the funnel
 * and money count for the lead's salesperson (its owner), because that is who the result belongs to.
 */

const U = require('./util');

// The stages in order; every lead starts In follow-up ('interested', which took in the old 'visited').
const PATH = ['interested', 'quotation_sent', 'closing', 'converted', 'onboarded'];
const WON = ['converted', 'onboarded'];
const MAX_DAYS = 366;

const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

function dateRange(query, today = U.today()) {
  let from = U.isDate(query.from) ? query.from : U.monthStart(today);
  let to = U.isDate(query.to) ? query.to : today;
  if (to > today) to = today;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) >= MAX_DAYS) from = U.addDays(to, -(MAX_DAYS - 1));
  return { from, to };
}

function registerReports(api, { db, requireUser, ownerFilter }) {
  function build(req) {
    const today = U.today();
    const { from, to } = dateRange(req.query, today);
    const owner = ownerFilter(req);
    const byDoer = owner ? 'AND i.user_id = @owner' : '';
    const byOwner = owner ? 'AND l.owner_id = @owner' : '';
    const p = { from, to, owner };

    const blank = () => ({
      visits: 0, calls: 0, days_active: 0, new_leads: 0,
      moved: Object.fromEntries([...PATH.slice(1), 'not_interested'].map((s) => [s, 0])),
      won: 0, won_value: 0, open_quotes: 0, open_value: 0, demos: 0, demo_won: 0,
    });
    const people = new Map();
    const person = (id) => {
      if (!people.has(id)) people.set(id, { id, ...blank() });
      return people.get(id);
    };

    // Visits and calls, by day and by who logged them.
    const daily = new Map();
    for (const r of db
      .prepare(
        `SELECT i.user_id, i.date, SUM(i.kind = 'visit') AS visits, SUM(i.kind = 'call') AS calls
         FROM interactions i WHERE i.date BETWEEN @from AND @to AND i.kind IN ('visit', 'call') ${byDoer}
         GROUP BY i.user_id, i.date`
      )
      .all(p)) {
      const x = person(r.user_id);
      x.visits += r.visits;
      x.calls += r.calls;
      x.days_active += 1;
      const d = daily.get(r.date) || { date: r.date, visits: 0, calls: 0 };
      d.visits += r.visits;
      d.calls += r.calls;
      daily.set(r.date, d);
    }
    const days = [];
    for (let d = from; d <= to; d = U.addDays(d, 1)) days.push(daily.get(d) || { date: d, visits: 0, calls: 0 });

    for (const r of db
      .prepare(
        `SELECT l.created_by AS uid, COUNT(*) AS n FROM leads l
         WHERE l.created_date BETWEEN @from AND @to AND l.import_id IS NULL ${owner ? 'AND l.created_by = @owner' : ''}
         GROUP BY l.created_by`
      )
      .all(p)) {
      if (r.uid) person(r.uid).new_leads = r.n;
    }

    // Leads that moved into each stage in the range (each lead counted once per stage).
    for (const r of db
      .prepare(
        `SELECT l.owner_id AS uid, ${U.stageSql('i.status_after')} AS stage, COUNT(DISTINCT i.lead_id) AS n
         FROM interactions i JOIN leads l ON l.id = i.lead_id
         WHERE i.date BETWEEN @from AND @to AND i.status_after IS NOT NULL AND i.status_from IS NOT NULL
           AND ${U.stageSql('i.status_after')} != ${U.stageSql('i.status_from')} ${byOwner}
         GROUP BY 1, 2`
      )
      .all(p)) {
      if (r.stage in person(r.uid).moved) person(r.uid).moved[r.stage] = r.n;
    }

    // Won: moved from an open stage to Converted or Onboarded in the range.
    const wonList = `('${WON.join("', '")}')`;
    for (const r of db
      .prepare(
        `SELECT l.owner_id AS uid, COUNT(*) AS n, COALESCE(SUM(l.quote_amount), 0) AS value FROM leads l
         WHERE l.id IN (SELECT i.lead_id FROM interactions i WHERE i.date BETWEEN @from AND @to
           AND i.status_after IN ${wonList} AND (i.status_from IS NULL OR i.status_from NOT IN ${wonList})) ${byOwner}
         GROUP BY l.owner_id`
      )
      .all(p)) {
      Object.assign(person(r.uid), { won: r.n, won_value: r.value });
    }

    // Demos given in the range, by who gave them, and how many of those leads are won now.
    const wonListDemo = `('${WON.join("', '")}')`;
    for (const r of db
      .prepare(
        `SELECT i.user_id AS uid, COUNT(*) AS n,
           COUNT(DISTINCT CASE WHEN l.status IN ${wonListDemo} THEN i.lead_id END) AS won
         FROM interactions i JOIN leads l ON l.id = i.lead_id
         WHERE i.demo = 'done' AND i.date BETWEEN @from AND @to ${byDoer}
         GROUP BY i.user_id`
      )
      .all(p)) {
      Object.assign(person(r.uid), { demos: r.n, demo_won: r.won });
    }
    // Do demos win deals? Leads visited or called in the range whose visits say whether a demo
    // was given: with a demo (by the end of the range) against without, and how many are won now.
    const demoEffect = { with_demo: { leads: 0, won: 0 }, without_demo: { leads: 0, won: 0 } };
    for (const r of db
      .prepare(
        `SELECT MAX(i.demo = 'done') AS demoed, l.status IN ${wonListDemo} AS won
         FROM leads l JOIN interactions i ON i.lead_id = l.id
         WHERE i.demo IS NOT NULL AND i.date <= @to ${byOwner}
           AND l.id IN (SELECT lead_id FROM interactions WHERE date BETWEEN @from AND @to AND kind IN ('visit', 'call'))
         GROUP BY l.id`
      )
      .all(p)) {
      const g = r.demoed ? demoEffect.with_demo : demoEffect.without_demo;
      g.leads++;
      if (r.won) g.won++;
    }

    // Money still on the table today, whatever the range.
    const pipeline = { quotation_sent: { n: 0, value: 0 }, closing: { n: 0, value: 0 } };
    for (const r of db
      .prepare(
        `SELECT l.owner_id AS uid, l.status, COUNT(*) AS n, COALESCE(SUM(l.quote_amount), 0) AS value FROM leads l
         WHERE l.status IN ('quotation_sent', 'closing') ${byOwner} GROUP BY l.owner_id, l.status`
      )
      .all(p)) {
      pipeline[r.status].n += r.n;
      pipeline[r.status].value += r.value;
      const x = person(r.uid);
      x.open_quotes += r.n;
      x.open_value += r.value;
    }

    // Funnel: of the leads added in the range, how many got at least as far as each stage.
    const funnel = { added: 0, reached: Object.fromEntries(PATH.slice(1).map((s) => [s, 0])), not_interested: 0 };
    for (const r of db
      .prepare(
        `SELECT l.status, (SELECT GROUP_CONCAT(i.status_after) FROM interactions i
           WHERE i.lead_id = l.id AND i.status_after IS NOT NULL) AS seen
         FROM leads l WHERE l.created_date BETWEEN @from AND @to AND l.import_id IS NULL ${byOwner}`
      )
      .all(p)) {
      funnel.added++;
      const furthest = Math.max(...[r.status, ...String(r.seen || '').split(',')].map((s) => PATH.indexOf(U.stageKey(s))));
      for (let k = 1; k <= furthest; k++) funnel.reached[PATH[k]]++;
      if (r.status === 'not_interested') funnel.not_interested++;
    }

    const lostReasons = db
      .prepare(
        `SELECT COALESCE(i.lost_reason, 'No reason given') AS reason, COUNT(DISTINCT i.lead_id) AS n
         FROM interactions i JOIN leads l ON l.id = i.lead_id
         WHERE i.date BETWEEN @from AND @to AND i.status_after = 'not_interested'
           AND (i.status_from IS NULL OR i.status_from != 'not_interested') ${byOwner}
         GROUP BY COALESCE(i.lost_reason, 'No reason given') COLLATE NOCASE ORDER BY n DESC, reason`
      )
      .all(p);

    // Names, and everyone active even with nothing logged (a zero row is information too).
    const users = db.prepare('SELECT id, name, role, active FROM users').all();
    if (!owner) for (const u of users) if (u.active && u.role === 'sales') person(u.id);
    const rows = [...people.values()]
      .map((x) => {
        const u = users.find((y) => y.id === x.id) || { name: 'Unknown', role: 'sales', active: 0 };
        return { ...x, name: u.name, role: u.role, active: !!u.active };
      })
      .sort((a, b) => (a.role === 'admin') - (b.role === 'admin') || b.visits + b.calls - (a.visits + a.calls) || a.name.localeCompare(b.name));

    const sum = (k) => rows.reduce((t, x) => t + x[k], 0);
    return {
      from,
      to,
      today,
      owner: owner ? { id: owner, name: (users.find((u) => u.id === owner) || {}).name || null } : null,
      days,
      people: rows,
      totals: {
        visits: sum('visits'),
        calls: sum('calls'),
        new_leads: sum('new_leads'),
        won: sum('won'),
        won_value: sum('won_value'),
        demos: sum('demos'),
        moved: Object.fromEntries(Object.keys(blank().moved).map((s) => [s, rows.reduce((t, x) => t + x.moved[s], 0)])),
      },
      pipeline,
      funnel,
      demo_effect: demoEffect,
      lost_reasons: lostReasons,
    };
  }

  api.get('/reports', requireUser, (req, res) => res.json(build(req)));

  api.get('/reports/people.csv', requireUser, (req, res) => {
    const r = build(req);
    const cols = [
      ['Salesperson', (x) => x.name],
      ['Visits', (x) => x.visits],
      ['Calls', (x) => x.calls],
      ['Days with a visit or call', (x) => x.days_active],
      ['Visits per day worked', (x) => (x.days_active ? (x.visits / x.days_active).toFixed(1) : '')],
      ['New leads', (x) => x.new_leads],
      ['Quotations sent', (x) => x.moved.quotation_sent],
      ['Demos given', (x) => x.demos],
      ['Leads won after their demo', (x) => x.demo_won],
      ['Won', (x) => x.won],
      ['Won value (Rs)', (x) => x.won_value],
      ['Not interested', (x) => x.moved.not_interested],
      ['Open quotations now', (x) => x.open_quotes],
      ['Open quotation value now (Rs)', (x) => x.open_value],
    ];
    const cell = (v) => {
      const s = String(v ?? '');
      const safe = /^[=@+\-\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [cols.map((c) => c[0]).join(',')];
    for (const x of r.people) lines.push(cols.map((c) => cell(c[1](x))).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rite-crm-report-${r.from}-to-${r.to}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  });
}

module.exports = { registerReports, dateRange };
