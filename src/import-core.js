/*
 * Importing leads from a sheet: which column is which, reading dates, amounts, stages and
 * phone cells, and checking each row. Shared by the server (src/import.js) and the preview
 * page, so it uses nothing from Node; the caller passes in the team, the existing leads and
 * its own lead checks.
 */
(function (root) {
  'use strict';

  const MAX_ROWS = 5000;
  const bad = (message) => Object.assign(new Error(message), { status: 400 });
  const str = (v, max) => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s ? s.slice(0, max) : null;
  };
  function serialToDate(n) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10);
  }

  const FIELDS = [
    ['business_name', 'Business name'],
    ['business_type', 'Type of business'],
    ['outlets', 'Number of outlets'],
    ['city', 'City'],
    ['area', 'Area'],
    ['sub_area', 'Sub-area or street'],
    ['address', 'Address'],
    ['owner_name', 'Owner name'],
    ['owner_mobile', 'Owner mobile'],
    ['manager_name', 'Manager name'],
    ['manager_mobile', 'Manager mobile'],
    ['staff_name', 'Staff name'],
    ['staff_mobile', 'Staff mobile'],
    ['business_mobile', 'Business number'],
    ['status', 'Stage'],
    ['rating', 'Hot / Warm / Cold'],
    ['quote_amount', 'Quotation amount'],
    ['lost_reason', 'Not-interested reason'],
    ['next_followup_date', 'Next visit date'],
    ['last_contact_date', 'Last visit date'],
    ['comment', 'Comments'],
    ['salesperson', 'Salesperson'],
  ];
  const FIELD_KEYS = FIELDS.map((f) => f[0]);
  const PHONE_FIELDS = ['owner_mobile', 'manager_mobile', 'staff_mobile', 'business_mobile'];

  // Header words people use, matched after lower-casing and dropping punctuation.
  const GUESS = {
    business_name: ['business name', 'business', 'shop name', 'shop', 'outlet name', 'store name', 'store', 'restaurant name',
      'restaurant', 'hotel name', 'hotel', 'firm name', 'firm', 'company name', 'company', 'party name', 'party', 'client name',
      'client', 'customer name', 'customer', 'account name', 'lead name', 'name of business', 'name of shop', 'name of outlet',
      'name of the outlet', 'name of the shop', 'establishment', 'establishment name', 'brand', 'brand name'],
    business_type: ['type of business', 'business type', 'type', 'category', 'segment', 'industry', 'outlet type', 'shop type'],
    outlets: ['outlets', 'no of outlets', 'number of outlets', 'branches', 'no of branches', 'outlet count', 'total outlets'],
    city: ['city', 'town', 'district'],
    area: ['area', 'locality', 'location', 'zone', 'region', 'area name'],
    sub_area: ['sub area', 'subarea', 'sub locality', 'sublocality', 'street', 'road', 'lane', 'sector', 'landmark'],
    address: ['address', 'full address', 'shop address', 'addr', 'shop no', 'building'],
    owner_name: ['owner name', 'owner', 'owners name', 'proprietor', 'proprietor name', 'contact person', 'contact name',
      'contact person name', 'person name', 'decision maker', 'partner name'],
    owner_mobile: ['owner mobile', 'owner number', 'owner phone', 'owner contact', 'owner mobile no', 'owner mobile number',
      'owner contact number', 'owner no', 'proprietor mobile', 'proprietor number', 'contact person number',
      'contact person mobile', 'contact person no'],
    manager_name: ['manager name', 'manager', 'managers name'],
    manager_mobile: ['manager mobile', 'manager number', 'manager phone', 'manager contact', 'manager mobile no', 'manager no',
      'manager contact number'],
    staff_name: ['staff name', 'staff', 'employee name', 'cashier', 'cashier name'],
    staff_mobile: ['staff mobile', 'staff number', 'staff phone', 'staff contact', 'staff no', 'cashier number'],
    business_mobile: ['business number', 'business mobile', 'business phone', 'business contact', 'shop number', 'shop phone',
      'shop mobile', 'shop contact', 'outlet number', 'outlet phone', 'landline', 'landline number', 'office number',
      'restaurant number', 'hotel number', 'telephone', 'tel', 'tel no', 'store number'],
    status: ['stage', 'status', 'lead status', 'pipeline stage', 'lead stage', 'current status', 'current stage'],
    rating: ['rating', 'hot warm cold', 'hotwarmcold', 'temperature', 'temp', 'lead rating', 'lead temperature', 'lead type',
      'priority', 'interest level', 'customer said', 'lead quality', 'hot cold'],
    quote_amount: ['quotation amount', 'quotation', 'quote amount', 'quote', 'quoted amount', 'quotation value', 'deal value',
      'deal amount', 'deal size', 'amount', 'value', 'price', 'quoted price', 'quotation rs', 'amount rs'],
    lost_reason: ['not interested reason', 'reason', 'lost reason', 'reason for no', 'why not interested', 'rejection reason',
      'reason for not interested', 'reason not interested'],
    next_followup_date: ['next visit', 'next visit date', 'next follow up', 'next follow up date', 'next followup',
      'next followup date', 'follow up date', 'followup date', 'follow up', 'followup', 'next call', 'next call date',
      'next date', 'revisit date', 'revisit', 'next meeting', 'next meeting date', 'callback date', 'call back date',
      'next action date', 'follow up on'],
    last_contact_date: ['last visit', 'last visit date', 'last visited', 'last visited on', 'visit date', 'date of visit',
      'last contact', 'last contact date', 'last call date', 'last met', 'visited on', 'visited date', 'met on'],
    comment: ['comments', 'comment', 'remarks', 'remark', 'notes', 'note', 'feedback', 'discussion', 'what they said',
      'details', 'description', 'visit notes', 'visit remarks', 'meeting notes', 'response', 'customer response'],
    salesperson: ['salesperson', 'sales person', 'salesman', 'sales executive', 'executive', 'executive name', 'assigned to',
      'assigned', 'handled by', 'sales rep', 'rep', 'agent', 'bde', 'field executive', 'marketing executive', 'employee',
      'visited by', 'lead owner', 'account owner', 'sales owner'],
  };
  // Only used when nothing better was found.
  const FALLBACK = { business_name: ['name'], last_contact_date: ['date'] };
  const GENERIC_PHONE = ['mobile', 'mobile no', 'mobile number', 'phone', 'phone no', 'phone number', 'contact', 'contact no',
    'contact number', 'number', 'cell', 'cell no', 'whatsapp', 'whatsapp no', 'whatsapp number', 'mob', 'mob no', 'ph',
    'ph no', 'contact details', 'mobile phone'];

  const norm = (s) =>
    String(s ?? '')
      .toLowerCase()
      .replace(/['’.]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  /** Which column holds which field: { columnIndex: fieldKey }. */
  function guessMapping(header) {
    const cols = header.map(norm);
    const map = {};
    const used = new Set();
    const take = (i, f) => {
      if (map[i] === undefined && !used.has(f)) {
        map[i] = f;
        used.add(f);
      }
    };
    // Exact header words first, then headers that contain one ("Owner Mobile No. (WhatsApp)").
    cols.forEach((c, i) => {
      for (const f of FIELD_KEYS) if (c && GUESS[f].includes(c)) return take(i, f);
    });
    cols.forEach((c, i) => {
      if (!c || map[i] !== undefined) return;
      let best = null;
      for (const f of FIELD_KEYS) {
        if (used.has(f)) continue;
        for (const w of GUESS[f]) {
          if (w.length >= 4 && (` ${c} `).includes(` ${w} `) && (!best || w.length > best[1].length)) best = [f, w];
        }
      }
      if (best) take(i, best[0]);
    });
    // A plain "Mobile" or "Phone" column: the owner's number first, then the business number.
    cols.forEach((c, i) => {
      if (map[i] !== undefined || !GENERIC_PHONE.includes(c)) return;
      const f = ['owner_mobile', 'business_mobile', 'manager_mobile', 'staff_mobile'].find((x) => !used.has(x));
      if (f) take(i, f);
    });
    cols.forEach((c, i) => {
      for (const [f, words] of Object.entries(FALLBACK)) if (words.includes(c)) take(i, f);
    });
    return map;
  }

  // The header is the row among the first ten that looks most like one (a title row may sit above it).
  function findHeader(rows) {
    let best = { i: rows.findIndex((r) => r.some((v) => v !== '')), score: 0 };
    for (let i = 0; i < Math.min(10, rows.length); i++) {
      const score = Object.keys(guessMapping(rows[i].map(String))).length;
      if (score > best.score) best = { i, score };
    }
    return best.i < 0 ? 0 : best.i;
  }

  // ---------- values ----------

  const STAGE_WORDS = [
    ['not_interested', ['not interested', 'notinterested', 'not intrested', 'not interest', 'lost', 'rejected', 'declined',
      'dead', 'closed lost', 'drop', 'dropped', 'no interest', 'ni']],
    ['onboarded', ['onboarded', 'onboard', 'on boarded', 'live', 'installed', 'setup done', 'set up done', 'running', 'active']],
    // 'converted' is shown as Setup: the deal is agreed and the software is still to be set up.
    ['converted', ['setup', 'set up', 'setup pending', 'set up pending', 'to set up', 'setup due', 'converted', 'won',
      'closed won', 'sale', 'sold', 'deal done', 'order received', 'payment received', 'confirmed', 'deal closed']],
    ['closing', ['closing', 'negotiation', 'negotiating', 'final stage', 'final discussion', 'about to close']],
    ['quotation_sent', ['quotation sent', 'quotation', 'quote sent', 'quoted', 'proposal sent', 'proposal', 'quote',
      'quotation given', 'quote given']],
    // In follow-up (stored as 'interested'; it took in the old "Visited" stage).
    ['interested', ['in follow up', 'in followup', 'interested', 'demo given', 'demo done', 'demo', 'positive', 'follow up',
      'following up', 'followup', 'in progress', 'prospect', 'hot', 'warm', 'call back', 'callback', 'visited', 'new',
      'first visit', 'met', 'visit done', 'lead', 'open', 'fresh', 'enquiry', 'inquiry', 'cold', 'pending']],
  ];
  function stageOf(v) {
    const s = norm(v);
    if (!s) return 'interested';
    for (const [st, words] of STAGE_WORDS) if (st === s.replace(/ /g, '_') || words.includes(s)) return st;
    if (/\bnot\b.*\binter/.test(s)) return 'not_interested';
    return null;
  }

  // Hot / Warm / Cold in a sheet stands for what the customer said: Ready to buy / Interested / Maybe later.
  const RATING_WORDS = [
    ['ready', ['hot', 'very hot', 'ready', 'ready to buy', 'high', 'a']],
    ['interested', ['warm', 'interested', 'medium', 'mid', 'b']],
    ['deciding', ['deciding', 'still deciding', 'evaluating', 'thinking', 'thinking it over', 'undecided']],
    ['maybe', ['cold', 'maybe', 'maybe later', 'later', 'low', 'c']],
  ];
  function ratingOf(v) {
    const s = norm(v);
    if (!s) return null;
    for (const [r, words] of RATING_WORDS) if (words.includes(s)) return r;
    return undefined;
  }

  const MULT = { k: 1e3, thousand: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7 };
  function amountOf(v) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : NaN;
    const s = String(v).toLowerCase().replace(/rs\.?|inr|\/-|[₹,\s]/g, '');
    const m = s.match(/^(\d+(?:\.\d+)?)(k|thousand|l|lac|lacs|lakh|lakhs|cr|crore|crores)?$/);
    return m ? Math.round(Number(m[1]) * (MULT[m[2]] || 1)) : NaN;
  }

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  /** Dates as people type them in India: 05/12/2026, 5-12-26, 5 Dec 2026, Dec 5, 2026-12-05. Day comes first. */
  function dateOf(v, today, monthFirst = false) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') return v > 20000 && v < 80000 ? serialToDate(v) : undefined;
    const s = String(v).trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/[ t]\d{1,2}:\d{2}.*$/, '');
    let y;
    let m;
    let d;
    let x;
    if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
    else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) [d, m, y] = monthFirst ? [+x[2], +x[1], +x[3]] : [+x[1], +x[2], +x[3]];
    else if ((x = s.match(/^(\d{1,2})[\s\-/.,]*([a-z]{3,9})[\s\-/.,]*(\d{2}|\d{4})?$/))) {
      [d, m, y] = [+x[1], MONTHS.indexOf(x[2].slice(0, 3)) + 1, x[3] ? +x[3] : +today.slice(0, 4)];
    } else if ((x = s.match(/^([a-z]{3,9})[\s\-/.,]*(\d{1,2})[\s\-/.,]*(\d{2}|\d{4})?$/))) {
      [m, d, y] = [MONTHS.indexOf(x[1].slice(0, 3)) + 1, +x[2], x[3] ? +x[3] : +today.slice(0, 4)];
    } else return undefined;
    if (y < 100) y += 2000;
    if (!m || m > 12 || !d || d > 31 || y < 2000 || y > 2100) return undefined;
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) === iso ? iso : undefined;
  }

  /** True when a column's dates are written month first (12/31/2026), as US-set Excel does. */
  function monthFirstColumn(values) {
    let dayFirst = false;
    let monthFirst = false;
    for (const v of values) {
      const x = typeof v === 'string' && v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
      if (!x) continue;
      if (+x[1] > 12) dayFirst = true;
      if (+x[2] > 12) monthFirst = true;
    }
    return monthFirst && !dayFirst;
  }

  /** Every phone number in a cell such as "98220 11111 / 022-2567 8900". */
  function phonesOf(v) {
    if (v === '' || v == null) return [];
    const raw = typeof v === 'number' ? String(Math.round(v)) : String(v);
    return raw
      .split(/[/,;|&\n]|\bor\b|\band\b/i)
      .map((p) => p.trim())
      .filter((p) => /\d/.test(p));
  }

  /** Finds the header row and the lead rows in a sheet's cells. */
  function prepare(all) {
    const h = findHeader(all);
    const header = (all[h] || []).map((v) => String(v));
    const rows = all
      .slice(h + 1)
      .map((cells, i) => ({ cells, n: h + 2 + i }))
      .filter((r) => r.cells.some((v) => v !== '' && v != null));
    if (!header.length || !rows.length) throw bad('No rows found. The first sheet needs a header row and at least one lead.');
    if (rows.length > MAX_ROWS) throw bad(`That's ${rows.length} rows. Import up to ${MAX_ROWS} at a time: split the sheet and upload each part.`);
    const width = Math.max(header.length, ...rows.map((r) => r.cells.length));
    while (header.length < width) header.push('');
    return {
      header,
      rows,
      header_row: h + 1,
      sample: rows.slice(0, 3).map((r) => header.map((_, i) => (r.cells[i] === undefined ? '' : String(r.cells[i])))),
      mapping: guessMapping(header),
    };
  }

  function planImport({ header, rows, body = {}, today, team, leads, statusLabels, phone, checkLead, snap = () => {} }) {
    const map = {};
    for (const [col, f] of Object.entries(body.mapping || {})) {
      const i = Number(col);
      if (Number.isInteger(i) && i >= 0 && i < header.length && FIELD_KEYS.includes(f)) {
        if (Object.values(map).includes(f)) throw bad(`Two columns are set to "${FIELDS.find((x) => x[0] === f)[1]}". Choose one.`);
        map[i] = f;
      }
    }
    const fields = Object.values(map);
    if (!fields.includes('business_name')) throw bad('Choose which column has the business name.');
    if (!PHONE_FIELDS.some((f) => fields.includes(f))) throw bad('Choose at least one column with a phone number.');

    const active = team.filter((x) => x.active);
    let fallback = null;
    if (body.owner_id) {
      fallback = active.find((x) => x.id === Number(body.owner_id));
      if (!fallback) throw bad('Choose an active team member.');
    }
    if (!fallback && !fields.includes('salesperson')) throw bad('Choose who the leads go to.');

    const col = Object.fromEntries(Object.entries(map).map(([i, f]) => [f, Number(i)]));
    const cell = (r, f) => (col[f] === undefined ? '' : r[col[f]] ?? '');

    // Distinct stage words and salesperson names, so the admin can say what each one means.
    const byKey = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).map(([k, v]) => [norm(k), v]));
    const stageMap = byKey(body.stage_map);
    const ownerMap = byKey(body.owner_map);
    const monthFirst = Object.fromEntries(
      ['next_followup_date', 'last_contact_date'].map((f) => [f, col[f] !== undefined && monthFirstColumn(rows.map((r) => r.cells[col[f]]))])
    );
    const stageWords = new Map();
    const people = new Map();
    const byName = (v) => {
      const n = norm(v);
      const key = phone.key(phone.normalize(v));
      const exact = active.filter((x) => norm(x.name) === n || (key && phone.key(x.mobile) === key));
      if (exact.length === 1) return exact[0];
      const first = active.filter((x) => norm(x.name).split(' ')[0] === n);
      return first.length === 1 ? first[0] : null;
    };

    // Existing leads by phone, and by name + area, to catch duplicates.
    const known = new Map();
    const knownName = new Map();
    for (const l of leads) {
      for (const f of PHONE_FIELDS) if (l[f]) known.set(phone.key(l[f]), l);
      if (l.area) knownName.set(`${norm(l.business_name)}|${norm(l.area)}`, l);
    }
    const seen = new Map();
    const seenName = new Map();

    const out = [];
    rows.forEach(({ cells: r, n }) => {
      const row = { n, errors: [], warnings: [] };
      const lead = {};
      for (const f of ['business_name', 'business_type', 'city', 'area', 'sub_area', 'address', 'owner_name', 'manager_name',
        'staff_name', 'lost_reason']) {
        const v = cell(r, f);
        if (v !== '') lead[f] = typeof v === 'number' ? String(v) : v;
      }
      const outlets = cell(r, 'outlets');
      if (outlets !== '') {
        const k = Number(outlets);
        if (Number.isInteger(k) && k >= 1 && k <= 9999) lead.outlets = k;
        else row.warnings.push(`Outlets "${outlets}" isn't a whole number, left empty`);
      }

      // Phones: keep the first good number in each column; extra ones go into the note.
      const extra = [];
      for (const f of PHONE_FIELDS) {
        const good = [];
        for (const p of phonesOf(cell(r, f))) {
          const np = phone.normalize(p);
          if (np && phone.valid(np)) good.push(np);
          else row.warnings.push(`"${p}" isn't a phone number, left out`);
        }
        if (good[0]) lead[f] = good[0];
        extra.push(...good.slice(1));
      }

      const sw = String(cell(r, 'status')).trim();
      let status = stageOf(sw);
      if (sw && !stageWords.has(norm(sw))) stageWords.set(norm(sw), { value: sw, n: 0, stage: status });
      if (sw) stageWords.get(norm(sw)).n++;
      const picked = stageMap[norm(sw)] === 'visited' ? 'interested' : stageMap[norm(sw)];
      if (sw && statusLabels[picked]) status = picked;
      if (!status) row.errors.push(`Stage "${sw}" not recognised: choose what it means below`);
      lead.status = status || 'interested';

      // A rating column, or Hot / Warm / Cold written in the stage column.
      const rw = String(cell(r, 'rating')).trim();
      let interest = ratingOf(rw);
      if (interest === undefined) {
        row.warnings.push(`Rating "${rw}" isn't Hot, Warm or Cold, left empty`);
        interest = null;
      }
      if (!interest && ['hot', 'warm', 'cold'].includes(norm(sw))) interest = ratingOf(sw);
      row.interest = ['interested', 'quotation_sent', 'closing'].includes(lead.status) ? interest : null;

      const amt = amountOf(cell(r, 'quote_amount'));
      if (Number.isNaN(amt) || amt === 0 || amt > 100000000) {
        if (amt !== 0) row.warnings.push(`Quotation "${cell(r, 'quote_amount')}" isn't an amount, left empty`);
      } else if (amt) lead.quote_amount = amt;
      if (lead.status !== 'not_interested') delete lead.lost_reason;

      const next = dateOf(cell(r, 'next_followup_date'), today, monthFirst.next_followup_date);
      if (next === undefined) row.warnings.push(`Next visit "${cell(r, 'next_followup_date')}" isn't a date, left empty`);
      const last = dateOf(cell(r, 'last_contact_date'), today, monthFirst.last_contact_date);
      if (last === undefined) row.warnings.push(`Last visit "${cell(r, 'last_contact_date')}" isn't a date, left empty`);
      row.next_followup_date = next && !(body.clear_past && next < today) && !['onboarded', 'not_interested'].includes(lead.status) ? next : null;
      row.next_past = !!(next && next < today);
      row.last_contact_date = last && last <= today ? last : null;
      if (last && last > today) row.warnings.push('Last visit date is in the future, left empty');

      // Who it goes to.
      const sp = String(cell(r, 'salesperson')).trim();
      let owner = null;
      if (sp) {
        if (!people.has(norm(sp))) {
          const auto = byName(sp);
          people.set(norm(sp), { value: sp, n: 0, user_id: auto ? auto.id : null });
        }
        people.get(norm(sp)).n++;
        const chosen = ownerMap[norm(sp)] ? active.find((x) => x.id === Number(ownerMap[norm(sp)])) : null;
        owner = chosen || active.find((x) => x.id === people.get(norm(sp)).user_id) || null;
        if (!owner && fallback) row.warnings.push(`"${sp}" isn't on the team, given to ${fallback.name}`);
      }
      owner = owner || fallback;
      if (!owner) row.errors.push(sp ? `No team member matches "${sp}": choose who below` : 'No salesperson given');
      row.owner_id = owner ? owner.id : null;
      row.salesperson = owner ? owner.name : null;

      // The same checks as adding a lead by hand.
      try {
        Object.assign(lead, checkLead(lead));
      } catch (e) {
        row.errors.push(e.message.replace(/\.$/, ''));
      }
      if (!PHONE_FIELDS.some((f) => lead[f])) row.errors.push('No phone number');
      if (lead.status === 'quotation_sent' && !lead.quote_amount) row.warnings.push('Quotation sent, but no amount');
      if (!lead.city && owner && owner.city) lead.city = owner.city;
      if (lead.city || lead.area) snap(lead);

      const comment = [str(cell(r, 'comment'), 2000), extra.length ? `Other number${extra.length > 1 ? 's' : ''}: ${extra.join(', ')}` : '']
        .filter(Boolean)
        .join('\n');
      row.comment = comment || null;

      // Duplicates: a phone number or the same name in the same area.
      if (!row.errors.length) {
        for (const f of PHONE_FIELDS) {
          const k = lead[f] && phone.key(lead[f]);
          if (!k) continue;
          if (known.has(k)) {
            const d = known.get(k);
            row.duplicate = `Already a lead: ${d.business_name}${d.area ? `, ${d.area}` : ''} (${d.salesperson})`;
            row.duplicate_id = d.id;
            break;
          }
          if (seen.has(k)) {
            row.duplicate = `Same number as row ${seen.get(k)}`;
            break;
          }
        }
        const nk = lead.area ? `${norm(lead.business_name)}|${norm(lead.area)}` : null;
        if (!row.duplicate && nk && knownName.has(nk)) {
          const d = knownName.get(nk);
          row.duplicate = `Already a lead: ${d.business_name}, ${d.area} (${d.salesperson})`;
          row.duplicate_id = d.id;
        }
        if (!row.duplicate && nk && seenName.has(nk)) row.duplicate = `Same name and area as row ${seenName.get(nk)}`;
        if (!row.duplicate) {
          for (const f of PHONE_FIELDS) if (lead[f]) seen.set(phone.key(lead[f]), row.n);
          if (nk) seenName.set(nk, row.n);
        }
      }
      row.lead = lead;
      row.state = row.errors.length ? 'error' : row.duplicate ? 'duplicate' : 'ready';
      out.push(row);
    });

    return {
      rows: out,
      stage_values: [...stageWords.values()].slice(0, 60),
      salesperson_values: [...people.values()].slice(0, 60),
    };
  }

  const summary = (p) => ({
    total: p.rows.length,
    ready: p.rows.filter((r) => r.state === 'ready').length,
    duplicates: p.rows.filter((r) => r.state === 'duplicate').length,
    errors: p.rows.filter((r) => r.state === 'error').length,
    warnings: p.rows.filter((r) => r.warnings.length).length,
    past_followups: p.rows.filter((r) => r.state === 'ready' && r.next_past).length,
  });
  const view = (r) => ({
    n: r.n,
    state: r.state,
    business_name: r.lead.business_name || '',
    place: [r.lead.area, r.lead.city].filter(Boolean).join(', '),
    phone: PHONE_FIELDS.map((f) => r.lead[f]).find(Boolean) || '',
    stage: r.lead.status,
    salesperson: r.salesperson,
    next_followup_date: r.next_followup_date,
    problems: r.errors,
    warnings: r.warnings,
    duplicate: r.duplicate || null,
    duplicate_id: r.duplicate_id || null,
  });


  const api = { FIELDS, PHONE_FIELDS, MAX_ROWS, bad, norm, guessMapping, findHeader, stageOf, ratingOf, amountOf, dateOf, monthFirstColumn,
    phonesOf, prepare, planImport, summary, view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RiteImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
