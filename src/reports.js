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
      temp: { hot: 0, warm: 0, cold: 0, none: 0 }, hot_said: 0, hot_won: 0,
      followups: { on_time: 0, late: 0, not_done: 0 }, setups_scheduled: 0, setups_done: 0,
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

    // Won: moved from an open stage to Setup or Converted ('converted', 'onboarded') in the range.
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

    // ---------- Hot, Warm, Cold ----------
    // Each salesperson's open leads before Setup, by badge today.
    const temps = { hot: 0, warm: 0, cold: 0, none: 0 };
    for (const r of db
      .prepare(
        `SELECT l.owner_id AS uid, COALESCE(${U.temperatureSql(today)}, 'none') AS t, COUNT(*) AS n FROM leads l
         WHERE l.status IN ('${U.TEMP_STAGES.join("', '")}') ${byOwner} GROUP BY 1, 2`
      )
      .all(p)) {
      const x = person(r.uid);
      x.temp[r.t] += r.n;
      temps[r.t] += r.n;
    }

    // The whole story of each lead that matters below, oldest first.
    const story = (cond) => {
      const byLead = new Map();
      for (const i of db
        .prepare(
          `SELECT i.lead_id, i.kind, i.date, i.id, i.interest, i.status_from, i.status_after, i.next_followup_date,
             l.owner_id, l.status AS lead_status, l.business_name
           FROM interactions i JOIN leads l ON l.id = i.lead_id
           WHERE i.lead_id IN (SELECT lead_id FROM interactions WHERE ${cond}) ${byOwner}
           ORDER BY i.lead_id, i.date, i.id`
        )
        .all(p)) {
        if (!byLead.has(i.lead_id)) byLead.set(i.lead_id, []);
        byLead.get(i.lead_id).push(i);
      }
      return byLead;
    };
    const isWin = (i) => WON.includes(i.status_after) && !WON.includes(U.stageKey(i.status_from));

    // "Ready to buy" said in the range: how many of those leads were won within the week (7 days).
    const hotWon = { said: 0, won_in_week: 0 };
    for (const list of story(`interest = 'ready' AND date BETWEEN @from AND @to`).values()) {
      const first = list.find((i) => i.interest === 'ready' && i.date >= from && i.date <= to);
      if (!first) continue;
      const x = person(list[0].owner_id);
      hotWon.said++;
      x.hot_said++;
      const end = U.addDays(first.date, U.HOT_DAYS - 1);
      if (list.some((i) => isWin(i) && i.date >= first.date && i.date <= end)) {
        hotWon.won_in_week++;
        x.hot_won++;
      }
    }

    // Said "Ready to buy" three times or more and still not won: worth a closer look.
    const hotAgain = db
      .prepare(
        `SELECT l.id, l.business_name, l.status, u.name AS salesperson, COUNT(*) AS times, MAX(i.date) AS last
         FROM interactions i JOIN leads l ON l.id = i.lead_id JOIN users u ON u.id = l.owner_id
         WHERE i.interest = 'ready' AND l.status NOT IN ('${WON.join("', '")}') ${byOwner}
         GROUP BY l.id HAVING COUNT(*) >= 3 ORDER BY times DESC, last DESC LIMIT 20`
      )
      .all(p);

    /*
     * Follow-ups due in the range: done on time (a visit or call on or before the day), late (after
     * it, or the date was moved once the day had passed), or not done yet. Moving a date before it
     * is due just replans it. Grouped by salesperson and by the badge the lead had on the day.
     */
    const onTime = { on_time: 0, late: 0, not_done: 0, by_temp: {} };
    const tally = (uid, badgeOnDay, what) => {
      onTime[what]++;
      const b = (onTime.by_temp[badgeOnDay] = onTime.by_temp[badgeOnDay] || { on_time: 0, late: 0, not_done: 0 });
      b[what]++;
      person(uid).followups[what]++;
    };
    for (const list of story(`next_followup_date BETWEEN @from AND @to`).values()) {
      let plan = null;
      let said = { interest: null, interest_date: null };
      let status = null;
      const close = (what) => {
        if (plan && plan.date >= from && plan.date <= to) tally(list[0].owner_id, plan.badge, what);
        plan = null;
      };
      for (const i of list) {
        status = U.stageKey(i.status_after || i.status_from || status);
        if (i.kind !== 'note') {
          if (plan) close(i.date <= plan.date ? 'on_time' : 'late');
        } else if (plan && i.next_followup_date !== plan.date) {
          // Moved or cleared: late if the day had already passed, else just replanned.
          if (i.date > plan.date) close('late');
          else plan = null;
        }
        if (i.interest) said = { interest: i.interest, interest_date: i.date };
        if (i.next_followup_date && (!plan || plan.date !== i.next_followup_date)) {
          const lead = { status, ...said };
          const badgeOnDay = status === 'converted' ? 'setup' : U.temperature(lead, i.next_followup_date) || 'none';
          plan = { date: i.next_followup_date, badge: badgeOnDay };
        }
        if (!i.next_followup_date && (i.kind !== 'note' || i.status_after)) plan = null;
      }
      if (plan && plan.date < today) close('not_done');
    }

    // ---------- Setups ----------
    // Scheduled: moved to (or added at) Setup in the range. Done: moved on to Converted in the range, and how
    // many days that took. Pushed: setups whose date was moved twice or more (those still at Setup).
    const setups = { scheduled: 0, done: 0, avg_days: null, pushed: [] };
    const doneDays = [];
    for (const list of story(`status_after IN ('converted', 'onboarded') AND date BETWEEN @from AND @to`).values()) {
      let since = null;
      for (const [k, i] of list.entries()) {
        const to_ = i.status_after;
        // A lead added straight at Setup (its first visit) counts as a setup scheduled too.
        if (to_ === 'converted' && (k === 0 || U.stageKey(i.status_from) !== 'converted')) {
          since = i.date;
          if (i.date >= from && i.date <= to) {
            setups.scheduled++;
            person(list[0].owner_id).setups_scheduled++;
          }
        }
        if (to_ === 'onboarded' && i.status_from !== 'onboarded' && i.date >= from && i.date <= to) {
          setups.done++;
          person(list[0].owner_id).setups_done++;
          if (since) doneDays.push(U.daysBetween(since, i.date));
        }
      }
    }
    if (doneDays.length) setups.avg_days = Math.round((doneDays.reduce((a, n) => a + n, 0) / doneDays.length) * 10) / 10;
    setups.pushed = db
      .prepare(
        `SELECT l.id, l.business_name, u.name AS salesperson, l.next_followup_date, COUNT(*) AS times FROM interactions i
         JOIN leads l ON l.id = i.lead_id JOIN users u ON u.id = l.owner_id
         WHERE l.status = 'converted' AND i.kind = 'note' AND i.status_after IS NULL AND i.status_from = 'converted'
           AND i.next_followup_date IS NOT NULL AND i.date >= l.stage_since ${byOwner}
         GROUP BY l.id HAVING COUNT(*) >= 2 ORDER BY times DESC, l.business_name LIMIT 20`
      )
      .all(p);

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
      temps,
      hot_won: hotWon,
      hot_again: hotAgain,
      followups: onTime,
      setups,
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
      ['Hot now', (x) => x.temp.hot],
      ['Warm now', (x) => x.temp.warm],
      ['Cold now', (x) => x.temp.cold],
      ['Not rated now', (x) => x.temp.none],
      ['Said Ready to buy', (x) => x.hot_said],
      ['Won within the week', (x) => x.hot_won],
      ['Follow-ups on time', (x) => x.followups.on_time],
      ['Follow-ups late', (x) => x.followups.late],
      ['Follow-ups not done', (x) => x.followups.not_done],
      ['Setups scheduled', (x) => x.setups_scheduled],
      ['Setups done', (x) => x.setups_done],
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
