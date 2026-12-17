'use strict';
/* Rite CRM front end. Plain JS, no build step. Every value shown on screen goes
   through the html`` template below, which escapes it. */
(() => {
  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');

  const state = {
    user: null,
    config: null,
    meta: null,
    navToken: 0,
    navCount: 0,
    badge: 0,
    openFolds: new Set(), // Home folds left open, kept while the app is open
  };

  // ------------------------------------------------------------------
  // Safe HTML templating
  // ------------------------------------------------------------------
  class Raw {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
  }
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const toHtml = (v) =>
    v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(toHtml).join('') : esc(v);
  function html(strings, ...vals) {
    let out = strings[0];
    for (let i = 0; i < vals.length; i++) out += toHtml(vals[i]) + strings[i + 1];
    return new Raw(out);
  }

  // ------------------------------------------------------------------
  // Icons (inline SVG, stroke = currentColor)
  // ------------------------------------------------------------------
  const svg = (d, cls = 'icon') =>
    new Raw(
      `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
    );
  const I = {
    phone: (c) => svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>', c),
    chat: (c) => svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.5A8.4 8.4 0 1 1 21 11.5z"/>', c),
    // The WhatsApp mark (Simple Icons, CC0), filled, so people recognise the button.
    wa: (c = 'icon') => new Raw(`<svg class="${c}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>`),
    home: (c) => svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v12h14V9"/>', c),
    list: (c) => svg('<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>', c),
    plus: (c) => svg('<path d="M12 5v14M5 12h14"/>', c),
    cal: (c) => svg('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>', c),
    user: (c) => svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>', c),
    back: (c) => svg('<path d="M15 18l-6-6 6-6"/>', c),
    pin: (c) => svg('<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>', c),
    team: (c) => svg('<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M22 20c0-3-2-4.8-5-5.3"/>', c),
  };

  // ------------------------------------------------------------------
  // API
  // ------------------------------------------------------------------
  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }

  // One request to the server. Throws ApiError; status 0 means it never reached the server
  // (no signal, or no answer within `timeout` ms). Answers that the service worker served from
  // this phone's copy carry X-Rite-Saved-At.
  async function send(method, path, body, { headers = {}, timeout } = {}) {
    const opts = { method, headers: { 'X-Requested-With': 'rite-crm', ...headers }, credentials: 'same-origin' };
    if (body instanceof Blob) {
      // A file goes up as it is, with its name in a header.
      opts.headers['Content-Type'] = 'application/octet-stream';
      opts.headers['X-File-Name'] = encodeURIComponent(body.name || 'sheet');
      opts.body = body;
    } else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let timer;
    if (timeout && window.AbortController) {
      const ac = new AbortController();
      opts.signal = ac.signal;
      timer = setTimeout(() => ac.abort(), timeout);
    }
    let res;
    try {
      res = await fetch('/api' + path, opts);
    } catch {
      setOffline(true);
      throw new ApiError('No signal.', 0);
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    const savedAt = res.headers.get('X-Rite-Saved-At');
    if (savedAt) {
      setOffline(true);
      if (!net.staleAt || savedAt < net.staleAt) net.staleAt = savedAt;
      if (data && typeof data === 'object') Object.defineProperty(data, '__savedAt', { value: savedAt });
    } else {
      setOffline(false);
      // Signal is back: send what is waiting.
      if (!net.syncing && pendingCount()) setTimeout(syncOutbox, 0);
    }
    return { res, data };
  }

  function answer(path, res, data) {
    if (res.status === 401 && path !== '/login' && path !== '/me/password') {
      state.user = null;
      renderLogin();
      throw new ApiError('Please log in again.', 401);
    }
    if (!res.ok) throw new ApiError((data && data.error) || `Request failed (${res.status}).`, res.status);
    return data;
  }

  /** opts.queue = { label, lead_id }: if there is no signal, keep the save on this phone and send it later. */
  async function api(method, path, body, opts = {}) {
    if (opts.queue) return saveOrQueue(method, path, body, opts.queue);
    let r;
    try {
      r = await send(method, path, body);
    } catch (err) {
      throw new ApiError(
        method === 'GET'
          ? 'No signal, and this page has not been opened on this phone before. Try again when you have signal.'
          : 'No signal. Nothing was saved. Try again when you have signal.',
        0
      );
    }
    return answer(path, r.res, r.data);
  }

  // ------------------------------------------------------------------
  // Offline saving: the outbox
  // ------------------------------------------------------------------
  // New leads, visits and calls, stage moves and follow-up changes made without signal wait
  // here (in this phone's storage, per person) and are sent in order when signal returns.
  // Each carries a one-time key, so a save the server already got is never added twice, and
  // the day it was made, so a visit logged offline yesterday counts as yesterday's.
  const net = { offline: navigator.onLine === false, staleAt: null, syncing: false };

  function newKey() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const outboxKey = () => (state.user ? `rite.outbox.${state.user.id}` : null);
  function outbox() {
    const k = outboxKey();
    if (!k) return [];
    try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; }
  }
  function writeOutbox(list) {
    const k = outboxKey();
    if (list.length) localStorage.setItem(k, JSON.stringify(list));
    else localStorage.removeItem(k);
    renderNetbar();
  }
  const pendingCount = () => outbox().filter((i) => !i.failed).length;
  const itemHeaders = (i) => ({ 'Idempotency-Key': i.key, 'X-Saved-On': i.saved_on });

  async function saveOrQueue(method, path, body, info) {
    const item = {
      key: newKey(), method, path, body, saved_on: today(), at: new Date().toISOString(),
      label: info.label, detail: (info.detail || '').slice(0, 140), lead_id: info.lead_id || null,
      lead_name: info.lead_name || null, tries: 0,
    };
    // Saves wait behind earlier ones, so they reach the server in the order they were made.
    if (!pendingCount()) {
      try {
        const r = await send(method, path, body, { headers: itemHeaders(item), timeout: 15000 });
        // 502-504: the server is restarting or unreachable behind its proxy; keep the save.
        if (![502, 503, 504].includes(r.res.status)) return answer(path, r.res, r.data);
      } catch (err) {
        if (err.status !== 0) throw err;
      }
    }
    try {
      writeOutbox([...outbox(), item]);
    } catch {
      throw new ApiError('No signal, and this phone has no room to keep the save. Nothing was saved.', 0);
    }
    if (!net.offline) setTimeout(syncOutbox, 0);
    return { queued: true };
  }

  async function syncOutbox() {
    if (net.syncing || !state.user || !pendingCount()) return;
    net.syncing = true;
    renderNetbar();
    let sent = 0;
    let failed = 0;
    let loggedOut = false;
    try {
      for (const item of outbox().filter((i) => !i.failed)) {
        // Discarded while an earlier one was sending.
        if (!outbox().some((i) => i.key === item.key)) continue;
        let r;
        try {
          r = await send(item.method, item.path, item.body, { headers: itemHeaders(item), timeout: 20000 });
        } catch { break; } // still no signal
        const s = r.res.status;
        const update = (fn) => writeOutbox(outbox().map((i) => (i.key === item.key ? fn(i) : i)));
        if (s === 401) { loggedOut = true; break; }
        // Still being saved from an earlier try, too many requests, or the server is restarting.
        if (s === 409 || s === 429 || s >= 502) break;
        if (r.res.ok) {
          writeOutbox(outbox().filter((i) => i.key !== item.key));
          sent++;
        } else if (s >= 500 && item.tries < 4) {
          update((i) => ({ ...i, tries: i.tries + 1 }));
          break;
        } else {
          update((i) => ({ ...i, failed: true, error: (r.data && r.data.error) || `The server said no (${s}).` }));
          failed++;
        }
      }
    } finally {
      net.syncing = false;
      renderNetbar();
    }
    if (loggedOut) {
      state.user = null;
      renderLogin();
      return;
    }
    if (failed) toast(`${plural(failed, 'save')} could not be sent.${parseHash().path === '/outbox' ? '' : ' See why in the bar at the top.'}`);
    else if (sent) toast(`Sent ${plural(sent, 'save')} made without signal.`);
    // Show the result on the page, unless the person is typing into a form.
    if ((sent || failed) && listPage()) refreshView();
  }
  const listPage = () => /^\/(leads(\/\d+)?|plan|outbox)?$/.test(parseHash().path);

  function setOffline(off) {
    if (net.offline === off) return;
    net.offline = off;
    renderNetbar();
    // Signal is back and the page shows an old copy: load it fresh (after any waiting saves go).
    if (!off && net.staleAt && listPage() && !pendingCount()) setTimeout(refreshView, 0);
  }
  window.addEventListener('online', () => { setOffline(false); syncOutbox(); });
  window.addEventListener('offline', () => setOffline(true));
  setInterval(() => { if (!net.offline) syncOutbox(); }, 30000);

  const clock = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const savedWhen = (iso) => {
    const d = localDay(new Date(iso));
    return d === localDay() ? clock(iso) : `${fmtShort(d)}, ${clock(iso)}`;
  };
  function netbarHtml() {
    // The outbox page lists the saves itself.
    const list = parseHash().path === '/outbox' ? [] : outbox();
    const failed = list.filter((i) => i.failed).length;
    const waiting = list.length - failed;
    const lines = [];
    if (net.offline || net.staleAt) {
      lines.push(html`<p><strong>${net.offline ? 'No signal.' : 'Old copy.'}</strong> ${net.staleAt
        ? `Showing what this phone saved at ${savedWhen(net.staleAt)}.`
        : 'New visits, calls and leads are kept on this phone and sent when signal returns.'}</p>`);
    }
    if (waiting) {
      lines.push(html`<p>${net.syncing ? `Sending ${plural(waiting, 'save')}…` : `${plural(waiting, 'save')} waiting to send.`} <a href="#/outbox">See ${waiting === 1 ? 'it' : 'them'}</a></p>`);
    }
    if (failed) lines.push(html`<p>${plural(failed, 'save')} could not be sent. <a href="#/outbox">See why</a></p>`);
    return lines.length
      ? html`<div id="netbar" class="netbar ${net.offline ? 'is-offline' : failed ? 'is-failed' : ''}" role="status">${lines}</div>`
      : html`<div id="netbar" hidden></div>`;
  }
  function renderNetbar() {
    const el = document.getElementById('netbar');
    if (el) el.outerHTML = toHtml(netbarHtml());
  }

  // ------------------------------------------------------------------
  // Formatting helpers
  // ------------------------------------------------------------------
  const pad2 = (n) => String(n).padStart(2, '0');
  const localDay = (t = new Date()) => `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
  // The server's date. If the app was opened from this phone's copy, or left open overnight,
  // move it on by the days the phone's own calendar has moved since that date was loaded.
  const today = () => {
    if (!state.config) return localDay();
    const moved = daysBetween(state.configDay || localDay(), localDay());
    return moved > 0 ? addDays(state.config.today, moved) : state.config.today;
  };
  function addDays(d, n) {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
  }
  function daysBetween(a, b) {
    const pa = a.split('-').map(Number);
    const pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
  }
  const asDate = (d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd));
  };
  const fmt = (d, opts) => asDate(d).toLocaleDateString('en-IN', { timeZone: 'UTC', ...opts });
  const fmtShort = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtLong = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
  function relDay(d) {
    const n = daysBetween(today(), d);
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return 'yesterday';
    if (n < 0) return `${-n} days late`;
    return `in ${n} days`;
  }
  function agoDay(d) {
    const n = daysBetween(d, today());
    return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
  }
  function dayLabel(d) {
    const n = daysBetween(today(), d);
    if (n === 0) return `Today, ${fmtShort(d)}`;
    if (n === 1) return `Tomorrow, ${fmtShort(d)}`;
    return fmtShort(d);
  }
  function dueClass(d) {
    if (!d) return 'is-none';
    const n = daysBetween(today(), d);
    return n < 0 ? 'is-late' : n === 0 ? 'is-today' : 'is-soon';
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

  // Pipeline stages in order. The keys stay as stored; 'converted' is shown as "Setup" (deal agreed,
  // software still to set up, on a set date) and 'onboarded' as "Converted" (set up and in use).
  // 'interested' is shown as "In follow-up": it took in the old "Visited" stage.
  const STAGES = ['interested', 'quotation_sent', 'closing', 'converted', 'onboarded', 'not_interested'];
  // The main path, shown as a progress bar on each lead. "Not interested" sits outside it.
  const FLOW = STAGES.slice(0, 5);
  // A new lead can't start as Converted: that comes after Setup.
  const LABEL = {
    kind: { visit: 'Visit', call: 'Call', note: 'Note' },
    met: { owner: 'Owner', manager: 'Manager', staff: 'Staff', other: 'Someone else' },
    status: {
      visited: 'Visited',
      interested: 'In follow-up',
      quotation_sent: 'Quotation sent',
      closing: 'Closing',
      converted: 'Setup',
      onboarded: 'Converted',
      not_interested: 'Not interested',
    },
  };
  // What the customer said on a visit or call. It sets how hot the lead is (same rules as the server).
  const SAID = [['ready', 'Ready to buy'], ['interested', 'Interested'], ['deciding', 'Still deciding'], ['maybe', 'Maybe later'], ['no', 'Not interested']];
  const SAID_LABEL = Object.fromEntries(SAID);
  const TEMP_LABEL = { hot: 'Hot', warm: 'Warm', cold: 'Cold' };
  // Ready to buy: Hot for 7 days, then Warm for 21. Interested and Still deciding: Warm for 21. Then
  // Cold. Maybe later: Cold.
  const HOT_DAYS = 7;
  const WARM_DAYS = 21;
  // Only these stages have a badge; Setup, Converted and Not interested don't.
  const TEMP_STAGES = ['interested', 'quotation_sent', 'closing'];
  // The answers that start Warm, without a Hot week first.
  const WARM_ANSWERS = ['interested', 'deciding'];
  // The follow-up each answer suggests: Tomorrow, In 3 days, In a week, In a month.
  const SUGGEST = { ready: '1', interested: '3', deciding: '7', maybe: '30' };
  function temperature(l, t = today()) {
    if (!l || !l.interest || !l.interest_date || !TEMP_STAGES.includes(l.status)) return null;
    const age = daysBetween(l.interest_date, t);
    if (l.interest === 'ready') return age < HOT_DAYS ? 'hot' : age < HOT_DAYS + WARM_DAYS ? 'warm' : 'cold';
    if (WARM_ANSWERS.includes(l.interest)) return age < WARM_DAYS ? 'warm' : 'cold';
    return 'cold';
  }
  // The last day of the badge the lead has now; a follow-up must fall on or before it. null for Cold.
  function badgeEnds(l, t = today()) {
    const temp = temperature(l, t);
    if (temp === 'hot') return addDays(l.interest_date, HOT_DAYS - 1);
    if (temp === 'warm') return addDays(l.interest_date, (l.interest === 'ready' ? HOT_DAYS : 0) + WARM_DAYS - 1);
    return null;
  }
  // The small Hot / Warm / Cold tag on rows and the lead page.
  function tempTag(l) {
    const temp = temperature(l);
    if (!temp) return '';
    const last = temp === 'hot' && badgeEnds(l) === today();
    return html`<span class="temp t-${temp}" title="${`${SAID_LABEL[l.interest]}, said ${fmtShort(l.interest_date)}`}">${TEMP_LABEL[temp]}${last ? ': last day' : ''}</span>`;
  }
  // "A Hot lead needs a follow-up by Sun, 7 Dec. ..." when the date is past the badge's window.
  function windowProblem(date, l, { reschedule } = {}) {
    const end = badgeEnds(l);
    if (!end || !date || date <= end) return null;
    const hot = temperature(l) === 'hot';
    const other = hot ? 'Interested' : 'Maybe later';
    return `A ${hot ? 'Hot' : 'Warm'} lead needs a follow-up by ${fmtShort(end)}. Pick a nearer date, or ${reschedule ? `change what they said to ${other}` : `choose ${other}`}.`;
  }
  const MET_OPTIONS = [['owner', 'Owner'], ['manager', 'Manager'], ['staff', 'Staff']];
  // "What to do next" chips for the stage the lead is at after saving. "Give demo" goes once a demo is done.
  const NEXT_STEPS = {
    interested: ['Give demo', 'Meet the owner', 'Send quotation', 'Revisit'],
    quotation_sent: ['Follow up on quotation', 'Revise quotation', 'Meet the owner', 'Give demo', 'Close the deal'],
    closing: ['Close the deal', 'Revise quotation', 'Meet the owner', 'Collect advance'],
    converted: ['Setup', 'Collect payment', 'Train the staff'],
    onboarded: ['Collect payment', "Check how it's going", 'Ask for a referral'],
    not_interested: ['Try again later'],
  };
  const ALL_STEPS = [...new Set(Object.values(NEXT_STEPS).flat())];
  const stepsFor = (status, demoDone) => (NEXT_STEPS[status] || NEXT_STEPS.interested).filter((x) => !(demoDone && x === 'Give demo'));
  const stepChips = (list) => list.map((x) => html`<button type="button" class="chip" data-step="${x}">${x}</button>`);
  // A demo once given is not asked about again.
  const demoGiven = (interactions) => (interactions || []).find((i) => i.demo === 'done') || null;
  const DEMO_OPTIONS = [['done', 'Demo done'], ['not_done', 'Demo not done']];
  const DEMO_LABEL = { done: 'Demo done', not_done: 'Demo not done' };
  // Follow-up times are whole hours, through the working day.
  const FOLLOWUP_HOURS = Array.from({ length: 13 }, (_, i) => `${pad2(i + 9)}:00`);
  // The pipeline as Home and the Leads tabs show it: Won and Dropped gather the finished stages.
  const GROUPS = [
    ['interested', 'In follow-up', ['interested'], ''],
    ['quotation_sent', 'Quotation sent', ['quotation_sent'], ''],
    ['closing', 'Closing', ['closing'], ''],
    ['won', 'Won', ['converted', 'onboarded'], 'Setup, converted'],
    ['dropped', 'Dropped', ['not_interested'], 'Not interested'],
  ];
  // Old links and old phones may still name the stages that were merged.
  const stageKey = (v) => ({ visited: 'interested', follow_up: 'interested' })[v] || v;
  const groupStages = (key) => (GROUPS.find((g) => g[0] === key) || [])[2] || null;
  // A city is picked from the admin's list.
  function citySelect(current) {
    const list = [...((state.meta && state.meta.cities) || [])];
    const same = (c) => current && c.toLowerCase() === String(current).toLowerCase();
    if (current && !list.some(same)) list.push(current);
    return html`<select class="input" name="city">
      <option value="">${list.length ? 'Choose a city' : 'No cities yet: add them on Team'}</option>
      ${list.map((c) => html`<option value="${c}" ${new Raw(same(c) ? 'selected' : '')}>${c}</option>`)}
    </select>`;
  }
  // Stages where no further follow-up is expected.
  const DONE = ['onboarded', 'not_interested'];
  // Stages where the quotation amount matters (and is shown).
  const PRICED = ['quotation_sent', 'closing', 'converted', 'onboarded'];
  // Old records can be typed in with their real dates, up to 3 years back (same as the server).
  const EARLIEST_DAYS = 3 * 366;
  // A lead sitting this long in an open stage is flagged as stuck.
  const STUCK_DAYS = 14;
  function stageAge(l) {
    if (!l.stage_since) return null;
    const n = Math.max(0, daysBetween(l.stage_since, today()));
    return { n, text: n === 0 ? 'since today' : `for ${plural(n, 'day')}`, stuck: !DONE.includes(l.status) && n >= STUCK_DAYS };
  }
  function badge(l, { age = true } = {}) {
    const a = age ? stageAge(l) : null;
    return html`<span class="pill s-${l.status}">${LABEL.status[l.status]}</span>${a ? html`<span class="age ${a.stuck ? 'is-stuck' : ''}" title="Days in this stage">${a.text}</span>` : ''}`;
  }
  const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');
  const oneDp = (x) => String(Math.round(x * 10) / 10);
  // Short form for tight spaces: ₹45k, ₹4.5 L, ₹1.2 Cr.
  function rupeesShort(n) {
    if (n >= 1e7) return `₹${oneDp(n / 1e7)} Cr`;
    if (n >= 1e5) return `₹${oneDp(n / 1e5)} L`;
    if (n >= 1e3) return `₹${oneDp(n / 1e3)}k`;
    return `₹${n}`;
  }
  // Read back what was typed so an extra zero is easy to spot: 450000 -> "4.5 lakh".
  function amountWords(n) {
    if (n >= 1e7) return `${oneDp(n / 1e7)} crore`;
    if (n >= 1e5) return `${oneDp(n / 1e5)} lakh`;
    if (n >= 1e3) return `${oneDp(n / 1e3)} thousand`;
    return `${n} rupees`;
  }
  const parseAmount = (v) => {
    const t = String(v || '').replace(/[₹,\s]/g, '');
    return /^\d+$/.test(t) && Number(t) > 0 ? Number(t) : null;
  };

  function fmtTime(t, compact) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const s = `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}`;
    return compact ? s + (h < 12 ? 'am' : 'pm') : `${s} ${h < 12 ? 'am' : 'pm'}`;
  }
  const outletsText = (l) => (l.outlets > 1 ? `${l.outlets} outlets` : l.outlets === 1 ? '1 outlet' : '');

  // What the next date is for: a setup at the Setup stage, else a visit or a call.
  const nextKind = (type, status) => (status === 'converted' ? 'Setup' : LABEL.kind[type] || 'Follow up');
  function stamp(date, type, big, time, status) {
    if (!date) {
      return html`<span class="stamp is-none ${big ? 'big' : ''}" aria-label="No follow-up"><span class="d">–</span><span class="m">none</span></span>`;
    }
    const d = asDate(date);
    const day = d.getUTCDate();
    const mon = d.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' });
    const k = type || status === 'converted' ? nextKind(type, status) : '';
    return html`<span class="stamp ${dueClass(date)} ${big ? 'big' : ''} ${status === 'converted' ? 'is-setup' : ''}" aria-label="${k || 'Follow up'} ${fmtShort(date)}">
      <span class="d">${day}</span><span class="m">${mon}</span>${k ? html`<span class="k">${k}</span>` : ''}${time ? html`<span class="t">${fmtTime(time, true)}</span>` : ''}
    </span>`;
  }

  // Phones
  const cc = () => (state.config && state.config.country_code) || '91';
  function dialable(p) {
    if (!p) return null;
    if (p.startsWith('+')) return p;
    const digits = p.replace(/\D/g, '');
    return digits.length === 10 ? `+${cc()}${digits}` : digits;
  }
  const telHref = (p) => 'tel:' + dialable(p);
  const waHref = (p) => 'https://wa.me/' + dialable(p).replace(/\D/g, '');
  // The 10-digit national number, if this is a number in our own country.
  function national(p) {
    if (/^\d{10}$/.test(p)) return p;
    const m = p.match(/^\+(\d{1,3}?)(\d{10})$/);
    return m && m[1] === cc() ? m[2] : null;
  }
  // Indian mobiles start with 6-9; anything else is a landline (022 Mumbai, 020 Pune...).
  const isLandline = (p) => cc() === '91' && !!p && /^[0-5]/.test(national(p) || '9');
  function fmtPhone(p) {
    if (!p) return '';
    const n = national(p);
    if (!n) return p;
    if (cc() !== '91') return `${n.slice(0, 5)} ${n.slice(5)}`;
    if (isLandline(p)) {
      // Big-city codes have 2 digits: 022 2857 1234. Others vary, so leave them ungrouped.
      return /^(11|20|22|33|40|44|79|80)/.test(n) ? `0${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}` : `0${n}`;
    }
    return /^\d{10}$/.test(p) ? `${n.slice(0, 5)} ${n.slice(5)}` : `+${cc()} ${n.slice(0, 5)} ${n.slice(5)}`;
  }
  function primaryContact(l) {
    if (l.owner_mobile) return { phone: l.owner_mobile, name: l.owner_name || 'owner' };
    if (l.manager_mobile) return { phone: l.manager_mobile, name: l.manager_name || 'manager' };
    if (l.staff_mobile) return { phone: l.staff_mobile, name: l.staff_name || 'staff' };
    if (l.business_mobile) return { phone: l.business_mobile, name: 'the business' };
    return null;
  }
  // Lists: road and area (the city only matters to the admin, who sees every city).
  const place = (l) => [l.sub_area, l.area, isAdmin() ? l.city : null].filter(Boolean).join(', ');
  const fullPlace = (l) => [l.sub_area, l.area, l.city].filter(Boolean).join(', ');
  function mapsHref(l) {
    if (l.latitude != null && l.longitude != null) {
      return `https://www.google.com/maps/search/?api=1&query=${l.latitude},${l.longitude}`;
    }
    const q = [l.business_name, l.address, l.sub_area, l.area, l.city].filter(Boolean).join(', ');
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  }

  const isAdmin = () => state.user && state.user.role === 'admin';

  // ------------------------------------------------------------------
  // UI plumbing
  // ------------------------------------------------------------------
  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2600);
  }

  const qs = (sel, root = $app) => root.querySelector(sel);
  const qsa = (sel, root = $app) => [...root.querySelectorAll(sel)];
  function on(sel, evt, fn, root = $app) {
    qsa(sel, root).forEach((el) => el.addEventListener(evt, fn));
  }

  function parseHash() {
    const h = location.hash.replace(/^#/, '') || '/';
    const [p, query = ''] = h.split('?');
    return { path: p || '/', params: new URLSearchParams(query) };
  }
  function go(path, { replace } = {}) {
    if (replace) location.replace('#' + path);
    else location.hash = path;
  }
  function goBack(fallback) {
    if (state.navCount > 1) history.back();
    else go(fallback, { replace: true });
  }

  function navLink(href, icon, label, current, extra = '') {
    return html`<a href="#${href}" ${new Raw(current ? 'aria-current="page"' : '')}>${icon}<span>${label}</span>${new Raw(extra)}</a>`;
  }

  function shell({ title, back, action, body, tab }) {
    const badge = state.badge > 0 ? `<span class="badge" aria-label="${state.badge} due">${state.badge}</span>` : '';
    $app.className = '';
    $app.innerHTML = toHtml(html`
      <div class="shell">
        <header class="topbar">
          ${back
            ? html`<button class="back" type="button" data-back="${back}" aria-label="Back">${I.back()}</button><h1>${title}</h1>`
            : html`<a class="brand" href="#/"><img src="/icons/icon.svg" alt="" width="30" height="30"><span>Rite CRM</span></a><h1 class="page-title">${title}</h1>`}
          ${action || ''}
        </header>
        <nav class="nav" aria-label="Main">
          ${navLink('/', I.home(), 'Home', tab === 'home', badge)}
          ${navLink('/leads', I.list(), 'Leads', tab === 'leads')}
          <a href="#/leads/new" class="nav-add" ${new Raw(tab === 'add' ? 'aria-current="page"' : '')}><span class="add-disc">${I.plus()}</span><span>Add</span></a>
          ${navLink('/plan', I.cal(), 'Plan', tab === 'plan')}
          ${isAdmin() ? navLink('/team', I.team(), 'Team', tab === 'team') : navLink('/me', I.user(), 'Me', tab === 'me')}
        </nav>
        <main class="content" id="main">${netbarHtml()}${body}</main>
      </div>`);
    on('[data-back]', 'click', (e) => goBack(e.currentTarget.dataset.back));
    window.scrollTo(0, 0);
  }

  function loading(title, tab) {
    shell({ title, tab, body: html`<p class="empty">Loading…</p>` });
  }

  function errorView(title, err, tab) {
    shell({ title, tab, body: html`<div class="error-box">${err.message}</div><div class="pad"><a class="btn secondary" href="#/">Go to home</a></div>` });
  }

  function setBadge(n) {
    state.badge = n;
    document.title = n > 0 ? `(${n}) Rite CRM` : 'Rite CRM';
    const a = qs('.nav a[href="#/"]');
    if (!a) return;
    let b = a.querySelector('.badge');
    if (n > 0) {
      if (!b) {
        b = document.createElement('span');
        b.className = 'badge';
        a.appendChild(b);
      }
      b.textContent = n;
      b.setAttribute('aria-label', `${n} due`);
    } else if (b) b.remove();
  }

  // Admin "showing whose data" picker, remembered on this device.
  const ownerFilter = () => (isAdmin() ? localStorage.getItem('rite.owner') || '' : '');
  function ownerPicker() {
    if (!isAdmin() || !state.meta || !state.meta.users) return '';
    const cur = ownerFilter();
    return html`<label class="owner-pick"><span class="sr-only">Showing</span>
      <select class="input" id="owner-pick" title="Whose leads to show">
        <option value="">Whole team</option>
        ${state.meta.users.filter((u) => u.active).map((u) => html`<option value="${u.id}" ${new Raw(String(u.id) === cur ? 'selected' : '')}>${u.name}${u.id === state.user.id ? ' (you)' : ''}</option>`)}
      </select></label>`;
  }
  function bindOwnerPicker(rerender) {
    on('#owner-pick', 'change', (e) => {
      localStorage.setItem('rite.owner', e.target.value);
      rerender();
    });
  }
  const ownerQuery = () => (ownerFilter() ? `owner=${encodeURIComponent(ownerFilter())}` : '');
  // What a download covers, matching the "Showing" picker on the lists.
  function exportScopeText() {
    const id = ownerFilter();
    const u = id && state.meta && state.meta.users && state.meta.users.find((x) => String(x.id) === id);
    return u ? `Only ${u.name}'s leads, because the lists are set to show ${u.name}. Pick "Whole team" there to download everyone's.` : "Every salesperson's leads.";
  }

  // A lead row in any list.
  function leadRow(l, { showStamp = true, update = false, reschedule = false, drop = false } = {}) {
    const pc = primaryContact(l);
    const sub = l.next_followup_note || l.last_comment || '';
    const price = l.quote_amount && PRICED.includes(l.status) ? rupeesShort(l.quote_amount) : null;
    // Three lines: the shop (with Hot, Warm or Cold, so it never drops off a narrow phone), what's
    // next, then stage and place. Days in stage are on the lead page,
    // except for a lead stuck too long, which says so here too.
    const meta = [place(l), isAdmin() && !ownerFilter() ? l.salesperson : null].filter(Boolean).join(' – ');
    const age = stageAge(l);
    const stuck = l.status === 'converted' && !l.next_followup_date
      ? html`<span class="age is-stuck">No setup date</span>`
      : age && age.stuck ? html`<span class="age is-stuck" title="Days in this stage">${age.text}</span>` : '';
    return html`<li class="ledger-row ${showStamp ? dueClass(l.next_followup_date) : 'no-stamp'}">
      ${showStamp ? stamp(l.next_followup_date, l.next_followup_type, false, l.next_followup_time, l.status) : ''}
      <a class="ledger-main" href="${update ? `#/leads/${l.id}/log?kind=${l.next_followup_type === 'call' ? 'call' : 'visit'}` : reschedule ? `#/leads/${l.id}?reschedule=1` : `#/leads/${l.id}`}">
        <span class="ledger-title"><span class="name">${l.business_name}</span>${tempTag(l)}</span>
        ${sub ? html`<span class="ledger-sub">${sub}</span>` : ''}
        <span class="ledger-meta">${badge(l, { age: false })}${price ? html`<span class="price">${price}</span>` : ''}${stuck}<span class="where">${meta || l.business_type || ''}</span></span>
      </a>
      <span class="row-btns">
        ${pc && !isLandline(pc.phone) ? html`<a class="call-btn wa" href="${waHref(pc.phone)}" target="_blank" rel="noopener" aria-label="WhatsApp ${pc.name}">${I.wa('icon wa-mark')}</a>` : ''}
        ${pc ? html`<a class="call-btn" href="${telHref(pc.phone)}" aria-label="Call ${pc.name}">${I.phone('icon sm')}</a>` : ''}
      </span>
      ${drop && l.next_followup_date ? html`<div class="cold-actions">
        <span class="small muted">Follow-up due ${plural(daysBetween(l.next_followup_date, today()), 'day')} ago</span>
        <button class="btn small secondary" type="button" data-drop="${l.id}">Mark dropped</button>
      </div>` : ''}
    </li>`;
  }

  function ledger(list, opts) {
    return html`<ul class="ledger">${list.map((l) => leadRow(l, opts))}</ul>`;
  }

  // ------------------------------------------------------------------
  // Form helpers
  // ------------------------------------------------------------------
  function formData(form) {
    const out = {};
    for (const [k, v] of new FormData(form).entries()) out[k] = typeof v === 'string' ? v.trim() : v;
    return out;
  }

  function seg(name, options, checked, { required } = {}) {
    return html`<div class="seg" role="radiogroup">
      ${options.map(([value, label]) => html`<label><input type="radio" name="${name}" value="${value}" ${new Raw(String(checked) === String(value) ? 'checked' : '')} ${new Raw(required ? 'required' : '')}><span>${label}</span></label>`)}
    </div>`;
  }

  function field(label, input, { hint, required } = {}) {
    return html`<label class="field"><span class="label">${label}${required ? html` <span class="req" aria-hidden="true">*</span>` : ''}</span>${input}${hint ? html`<span class="hint">${hint}</span>` : ''}</label>`;
  }

  function showError(form, err) {
    let box = qs('.error-box', form);
    if (!box) {
      box = document.createElement('div');
      box.className = 'error-box';
      box.setAttribute('role', 'alert');
      // On the login card, keep the heading first.
      const intro = form.classList.contains('login-card') && qs('p', form);
      if (intro) intro.after(box);
      else form.prepend(box);
    }
    box.textContent = err.message || String(err);
    box.scrollIntoView({ block: 'center' });
  }

  // Keep unsaved form input on the phone if the app is closed mid-entry.
  function draftKeep(form, key) {
    const k = 'rite.draft.' + key;
    const saved = localStorage.getItem(k);
    if (saved) {
      try {
        const data = JSON.parse(saved);
        for (const [name, value] of Object.entries(data)) {
          const els = form.querySelectorAll(`[name="${CSS.escape(name)}"]`);
          els.forEach((el) => {
            if (el.type === 'radio') el.checked = el.value === value;
            else el.value = value;
          });
        }
        const note = document.createElement('div');
        note.className = 'warn-box';
        note.innerHTML = 'Restored what you typed last time. <button type="button" class="linkish">Clear it</button>';
        note.querySelector('button').addEventListener('click', () => {
          localStorage.removeItem(k);
          form.reset();
          note.remove();
          form.dispatchEvent(new Event('change'));
        });
        form.prepend(note);
        form.dispatchEvent(new Event('change'));
      } catch { localStorage.removeItem(k); }
    }
    let t;
    form.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => localStorage.setItem(k, JSON.stringify(formData(form))), 400);
    });
    return () => { clearTimeout(t); localStorage.removeItem(k); };
  }

  // Location capture
  function geoBlock(lat, lng) {
    const has = lat != null && lng != null && lat !== '' && lng !== '';
    return html`<div class="geo">
      <input type="hidden" name="latitude" value="${has ? lat : ''}">
      <input type="hidden" name="longitude" value="${has ? lng : ''}">
      <button type="button" class="btn secondary small" data-geo>${I.pin('icon sm')} ${has ? 'Update location' : 'Add my current location'}</button>
      <span class="small muted" data-geo-status>${has ? 'Location saved.' : 'Saves the map pin for this shop.'}</span>
    </div>`;
  }
  function bindGeo(form) {
    const btn = qs('[data-geo]', form);
    if (!btn) return;
    const status = qs('[data-geo-status]', form);
    btn.addEventListener('click', () => {
      if (!navigator.geolocation) {
        status.textContent = "This phone doesn't share location with the browser.";
        return;
      }
      status.textContent = 'Finding you…';
      btn.disabled = true;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          form.elements.latitude.value = pos.coords.latitude.toFixed(6);
          form.elements.longitude.value = pos.coords.longitude.toFixed(6);
          status.textContent = `Location saved (within ${Math.round(pos.coords.accuracy)} m).`;
          btn.disabled = false;
          form.dispatchEvent(new Event('input'));
        },
        (err) => {
          status.textContent =
            err.code === 1
              ? 'Location is blocked. Allow it for this site in your browser settings.'
              : "Couldn't get your location. Try again outdoors.";
          btn.disabled = false;
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
      );
    });
  }

  // Next follow-up picker shared by "new lead", "log visit" and "change date".
  function movesLine(m, when = 'this week') {
    if (!m) return '';
    const parts = STAGES.filter((st) => m[st]).map((st) => `${m[st]} to ${LABEL.status[st]}`);
    return parts.length ? `Moved ${when}: ${parts.join(', ')}.` : `No leads moved stage ${when}${when === 'this week' ? ' yet' : ''}.`;
  }

  // Extra details a stage needs: the price once a quotation is out, the agreed amount at Setup, the
  // final amount once Converted, the reason when they say no.
  const AMOUNT_FOR = {
    quotation_sent: ['Quotation amount (₹)', 'Total for all outlets, in rupees.'],
    closing: ['Deal amount (₹)', 'Change it if the price changed.'],
    converted: ['Agreed amount (₹)', 'The price they agreed to.'],
    onboarded: ['Final amount (₹)', 'Change it if the final price was different.'],
  };
  const AMOUNT_REQUIRED = ['quotation_sent', 'converted', 'onboarded'];
  function stageExtras(l = {}) {
    const reasons = state.meta.lost_reasons || [];
    const r = l.status === 'not_interested' ? l.lost_reason || '' : '';
    const pick = !r ? '' : reasons.includes(r) ? r : 'Other';
    return html`<div data-for-stage="${PRICED.join(' ')}" hidden>
        <label class="field"><span class="label"><span data-amount-label>Quotation amount (₹)</span> <span class="req" aria-hidden="true" data-amount-req>*</span></span>
          <input class="input input-mid" type="text" inputmode="numeric" name="quote_amount" maxlength="14" autocomplete="off" placeholder="e.g. 45000" value="${l.quote_amount || ''}">
          <span class="hint" data-amount-hint></span></label>
      </div>
      <div data-for-stage="not_interested" hidden>
        <div class="field"><span class="label">Why not? <span class="req" aria-hidden="true">*</span></span>
          ${seg('lost_pick', [...reasons.map((x) => [x, x]), ['Other', 'Other']], pick)}</div>
        <div data-lost-other hidden>${field('Reason', html`<input class="input" name="lost_other" maxlength="200" autocomplete="off" placeholder="e.g. Shop is closing down" value="${pick === 'Other' ? r : ''}">`, { required: true })}</div>
      </div>`;
  }
  function bindStageExtras(form, savedAmount) {
    const el = form.elements;
    if (!el.quote_amount) return;
    const label = qs('[data-amount-label]', form);
    const req = qs('[data-amount-req]', form);
    const hint = qs('[data-amount-hint]', form);
    const update = () => {
      const st = el.status ? el.status.value : '';
      qsa('[data-for-stage]', form).forEach((b) => { b.hidden = !b.dataset.forStage.split(' ').includes(st); });
      const [words, help] = AMOUNT_FOR[st] || AMOUNT_FOR.closing;
      label.textContent = words;
      req.hidden = !AMOUNT_REQUIRED.includes(st);
      const n = parseAmount(el.quote_amount.value);
      const raw = el.quote_amount.value.trim();
      hint.textContent = n
        ? `${rupees(n)}: ${amountWords(n)}.${st !== 'quotation_sent' && savedAmount && n !== savedAmount ? ` Was ${rupees(savedAmount)}.` : ''}`
        : raw ? 'Whole rupees only, like 45000.' : help;
      qs('[data-lost-other]', form).hidden = !(el.lost_pick && el.lost_pick.value === 'Other');
    };
    form.addEventListener('change', update);
    el.quote_amount.addEventListener('input', update);
    on('input[name="lost_pick"]', 'change', (e) => { if (e.target.value === 'Other') el.lost_other.focus(); });
    update();
  }
  /** The amount and reason to send for the chosen stage. */
  function readStageExtras(d) {
    const out = {};
    if (PRICED.includes(d.status) && d.quote_amount) out.quote_amount = parseAmount(d.quote_amount);
    if (d.status === 'not_interested') out.lost_reason = d.lost_pick === 'Other' ? d.lost_other : d.lost_pick || null;
    return out;
  }
  /** What's missing for the chosen stage, or null. */
  function stageProblem(d) {
    if (PRICED.includes(d.status) && d.quote_amount && !parseAmount(d.quote_amount)) return 'the amount in whole rupees, like 45000';
    if (AMOUNT_REQUIRED.includes(d.status) && !d.quote_amount) return `the ${AMOUNT_FOR[d.status][0].replace(' (₹)', '').toLowerCase()}`;
    if (d.status === 'not_interested' && !(d.lost_pick === 'Other' ? d.lost_other : d.lost_pick)) return 'why they are not interested';
    return null;
  }

  // A follow-up without a time asked for gets this one; they can change it or pick Any time.
  const DEFAULT_FU_TIME = '11:00';
  function followupBlock(values = {}) {
    const t = today();
    const timeNow = values.next_followup_time === undefined ? DEFAULT_FU_TIME : values.next_followup_time || '';
    const quick = [
      ['0', 'Later today'],
      ['1', 'Tomorrow'],
      ['2', 'In 2 days'],
      ['3', 'In 3 days'],
      ['7', 'In a week'],
      ['15', 'In 15 days'],
      ['30', 'In a month'],
      ['pick', 'Pick a date'],
      ['none', 'No follow-up'],
    ];
    return html`<fieldset class="fieldset" data-followup>
      <legend data-fu-legend>Next follow-up</legend>
      <div class="field">${seg('fu_quick', quick, values.fu_quick || '')}</div>
      <p class="small fu-window" data-fu-window hidden></p>
      <div data-fu-date hidden>${field('Date', html`<input class="input" type="date" name="next_followup_date" min="${t}" value="${values.next_followup_date || ''}">`)}</div>
      <div data-fu-rest>
        <div class="row-2 fu-when">
          <label class="field"><span class="label">Time <span class="req" aria-hidden="true" data-fu-time-req hidden>*</span></span><select class="input" name="next_followup_time" data-default="${timeNow}">
            <option value="" data-any-time>Any time</option>
            ${[...new Set([...FOLLOWUP_HOURS, ...(timeNow ? [timeNow] : [])])].sort().map((v) => html`<option value="${v}" ${new Raw(v === timeNow ? 'selected' : '')}>${fmtTime(v)}</option>`)}
          </select></label>
          <div class="field" data-fu-type><span class="label">Visit or call</span>${seg('next_followup_type', [['visit', 'Visit'], ['call', 'Call']], values.next_followup_type || 'visit')}</div>
        </div>
        <div class="field">
          <span class="label">What to do next</span>
          <div class="step-chips" data-step-chips>${stepChips(stepsFor('interested'))}</div>
          <input class="input" name="next_followup_note" maxlength="300" aria-label="What to do next" placeholder="Or type it, e.g. bring the rate card" value="${values.next_followup_note || ''}">
        </div>
      </div>
      <p class="small muted fu-summary" data-fu-summary></p>
    </fieldset>`;
  }
  /*
   * `context()` says what the date is for: { status, lead, demoDone } where lead has the stage and
   * what the customer said (interest, interest_date) as they would be after saving. At Setup the
   * section asks for the setup date and time; at Converted or Not interested it is optional;
   * otherwise the Hot / Warm window applies. The "What to do next" chips follow the stage.
   */
  function bindFollowup(form, { context = () => ({}), onWindow } = {}) {
    const box = qs('[data-followup]', form);
    if (!box) return;
    const legend = qs('[data-fu-legend]', box);
    const windowLine = qs('[data-fu-window]', box);
    const timeReq = qs('[data-fu-time-req]', box);
    const anyTime = qs('[data-any-time]', box);
    const typeWrap = qs('[data-fu-type]', box);
    const noneChip = qs('input[name="fu_quick"][value="none"]', box).closest('label');
    const date = form.elements.next_followup_date;
    const time = form.elements.next_followup_time;
    const note = form.elements.next_followup_note;
    const summary = qs('[data-fu-summary]', box);
    const dateWrap = qs('[data-fu-date]', box);
    const rest = qs('[data-fu-rest]', box);
    const chips = qsa('input[name="fu_quick"]', box);
    const stepBox = qs('[data-step-chips]', box);
    let stepList = null;
    // The chips for the stage. A chip tapped earlier that no longer fits (the stage moved on, or the
    // demo is now done) is cleared; anything typed stays.
    const syncSteps = (c) => {
      const list = stepsFor(c.status, c.demoDone);
      if (stepList && list.join('|') === stepList.join('|')) return;
      if (stepList && ALL_STEPS.includes(note.value) && !list.includes(note.value)) note.value = '';
      stepList = list;
      stepBox.innerHTML = toHtml(stepChips(list));
    };
    const QUICK = chips.map((r) => r.value).filter((v) => /^\d+$/.test(v));
    let timeChosen = false;
    time.addEventListener('change', () => { timeChosen = true; });
    // A date that none of the quick choices gives (a restored draft, say) shows as "Pick a date".
    const pickFromDate = () => {
      if (!date.value) return;
      const n = String(daysBetween(today(), date.value));
      const want = QUICK.includes(n) ? n : 'pick';
      if (!form.elements.fu_quick.value) chips.forEach((r) => (r.checked = r.value === want));
    };
    const update = () => {
      const c = context() || {};
      syncSteps(c);
      const setup = c.status === 'converted';
      const optional = DONE.includes(c.status);
      legend.textContent = setup ? 'Setup date and time' : optional ? 'Next follow-up (optional)' : 'Next follow-up';
      noneChip.hidden = !optional;
      if (!optional && form.elements.fu_quick.value === 'none') qs('input[name="fu_quick"][value="none"]', box).checked = false;
      typeWrap.hidden = setup;
      if (setup) qs('input[name="next_followup_type"][value="visit"]', box).checked = true;
      timeReq.hidden = !setup;
      anyTime.textContent = setup ? 'Pick a time' : 'Any time';
      const choice = form.elements.fu_quick.value;
      const none = choice === 'none';
      dateWrap.hidden = choice !== 'pick';
      rest.hidden = none;
      date.disabled = none;
      time.disabled = none;
      if (none) { date.value = ''; time.value = ''; }
      // Later today: only the hours still ahead.
      const hourNow = new Date().getHours();
      [...time.options].forEach((o) => { o.disabled = !!o.value && date.value === today() && Number(o.value.slice(0, 2)) <= hourNow; });
      // The default time comes back on another day unless they chose a time themselves.
      if (!none && !timeChosen && !time.value && time.dataset.default && date.value && date.value !== today()) time.value = time.dataset.default;
      if (time.selectedOptions[0] && time.selectedOptions[0].disabled) time.value = '';
      const type = form.elements.next_followup_type.value;
      // The Hot / Warm window: say it, and say at once when the date is past it.
      const end = c.lead && !setup && !optional ? badgeEnds(c.lead) : null;
      const temp = end ? temperature(c.lead) : null;
      windowLine.hidden = !end;
      windowLine.textContent = end ? `${TEMP_LABEL[temp]} lead: follow up by ${fmtShort(end)}.` : '';
      const late = !none && end ? windowProblem(date.value, c.lead, { reschedule: c.reschedule }) : null;
      summary.classList.toggle('is-problem', !!late);
      if (onWindow) onWindow(late ? temp : null);
      if (none) summary.textContent = 'No follow-up will be scheduled.';
      else if (!date.value) summary.textContent = '';
      else if (late) summary.textContent = late;
      else if (date.value === today() && ![...time.options].some((o) => o.value && !o.disabled)) {
        summary.textContent = 'No hours are left today. Choose Tomorrow.';
      } else {
        const isToday = date.value === today();
        const what = setup ? 'Setup' : LABEL.kind[type];
        const when = `${what} ${relDay(date.value)}${time.value ? ` at ${fmtTime(time.value)}` : ''}${isToday ? '' : `, ${fmtLong(date.value)}`}.`;
        summary.textContent = isToday
          ? `${when} It shows under Today on Home. The app doesn't ring, so check it.`
          : `${when} It shows on Home the day before and on the day.`;
      }
      qsa('[data-step]', box).forEach((c) => c.setAttribute('aria-pressed', String(note.value === c.dataset.step)));
    };
    chips.forEach((r) =>
      r.addEventListener('change', () => {
        if (/^\d+$/.test(r.value)) date.value = addDays(today(), Number(r.value));
        update();
        if (r.value === '0') time.focus();
        if (r.value === 'pick') {
          date.focus();
          try { if (date.showPicker) date.showPicker(); } catch { /* not allowed here */ }
        }
      })
    );
    // One tap fills the box; a second tap on the same chip empties it.
    stepBox.addEventListener('click', (e) => {
      const c = e.target.closest('[data-step]');
      if (!c) return;
      const v = note.value.trim();
      const step = c.dataset.step;
      note.value = v === step ? '' : !v || ALL_STEPS.includes(v) ? step : `${v}, ${step.toLowerCase()}`;
      note.dispatchEvent(new Event('input', { bubbles: true }));
      update();
    });
    note.addEventListener('input', update);
    time.addEventListener('change', update);
    date.addEventListener('change', update);
    form.addEventListener('change', () => { pickFromDate(); update(); });
    pickFromDate();
    update();
    box.refresh = update;
  }
  function readFollowup(d) {
    if (d.fu_quick === 'none') return { next_followup_date: null };
    return {
      next_followup_date: d.next_followup_date || null,
      next_followup_time: d.next_followup_time || null,
      next_followup_type: d.next_followup_type || 'visit',
      next_followup_note: d.next_followup_note || null,
    };
  }
  // ---------- What the customer said ----------
  // One tap on each visit or call before Setup. "Not interested" closes the lead (and asks why), so
  // it is not among the stage chips: the stage row holds a hidden Not interested choice for it.
  function saidBlock(current) {
    return html`<div class="field" data-said-row><span class="label">They are <span class="req" aria-hidden="true">*</span></span>
      ${seg('said', SAID, current || '')}</div>`;
  }
  function stageSeg(stages, checked) {
    return html`<div class="field" data-stage-row><span class="label">Stage</span><div class="seg" role="radiogroup">
      ${stages.map((st) => html`<label ${new Raw(st === 'not_interested' ? 'hidden' : '')}><input type="radio" name="status" value="${st}" ${new Raw(st === checked ? 'checked' : '')}><span>${LABEL.status[st]}</span></label>`)}
    </div></div>`;
  }
  // A new lead starts In follow-up ("What to do next" says what they asked for); tapping Not
  // interested closes it. Other stages are moved to from the lead page.
  function newLeadStage() {
    return html`<div data-stage-row data-stage-fixed hidden>
      <input type="radio" name="status" value="interested" checked><input type="radio" name="status" value="not_interested">
    </div>`;
  }
  /** Ties the answer to the stage and suggests a follow-up. Returns the lead as saving would leave it. */
  function bindSaid(form, { dateName = 'date' } = {}) {
    const el = form.elements;
    const row = qs('[data-said-row]', form);
    const stageRow = qs('[data-stage-row]', form);
    let before = el.status.value && el.status.value !== 'not_interested' ? el.status.value : 'interested';
    let suggested = null;
    const check = (name, v) => {
      const r = qs(`input[name="${name}"][value="${v}"]`, form);
      if (r) r.checked = true;
      return r;
    };
    const sync = () => {
      const st = el.status.value;
      row.hidden = st === 'converted' || st === 'onboarded';
      if (!('stageFixed' in stageRow.dataset)) stageRow.hidden = el.said.value === 'no';
    };
    qsa('input[name="said"]', form).forEach((r) =>
      r.addEventListener('change', () => {
        if (r.value === 'no') {
          if (el.status.value !== 'not_interested') before = el.status.value || 'interested';
          check('status', 'not_interested');
        } else {
          if (el.status.value === 'not_interested') check('status', before);
          // Suggest a follow-up for the answer, unless they already chose one themselves.
          const fu = el.fu_quick ? el.fu_quick.value : '';
          if (SUGGEST[r.value] && (!fu || fu === suggested)) {
            suggested = SUGGEST[r.value];
            const chip = check('fu_quick', suggested);
            if (chip) chip.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
        sync();
        form.dispatchEvent(new Event('change'));
      })
    );
    form.addEventListener('change', sync);
    sync();
    return () => {
      const st = el.status.value;
      const said = el.said.value;
      const interest = TEMP_STAGES.includes(st) && said && said !== 'no' ? said : null;
      return { status: st, interest, interest_date: (el[dateName] && el[dateName].value) || today() };
    };
  }

  // A visit must say whether a demo was given; a call may skip it. The star follows the choice.
  function bindDemoReq(form) {
    const mark = qs('[data-demo-req]', form);
    if (!mark || !form.elements.kind) return;
    const sync = () => { mark.hidden = form.elements.kind.value !== 'visit'; };
    qsa('input[name="kind"]', form).forEach((r) => r.addEventListener('change', sync));
    sync();
  }
  const demoMissing = (d) => d.kind === 'visit' && !d.demo;

  /** Returns what's missing in the follow-up section, or null. Every open lead needs a date. */
  function followupProblem(d, status) {
    if (DONE.includes(status) && (d.fu_quick === 'none' || !d.next_followup_date)) return null;
    if (status === 'converted') {
      if (!d.next_followup_date) return 'the setup date';
      if (!d.next_followup_time) return 'the setup time';
    }
    if (!d.next_followup_date) return 'the next follow-up date';
    if (d.next_followup_date === today() && !d.next_followup_time) {
      return new Date().getHours() >= Number(FOLLOWUP_HOURS[FOLLOWUP_HOURS.length - 1].slice(0, 2))
        ? 'a follow-up day after today (no hours are left today, choose Tomorrow)'
        : 'a time for the follow-up later today';
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Login
  // ------------------------------------------------------------------
  // Salespeople log in with mobile number + PIN; the admin with username + password.
  function renderLogin(mode) {
    const asAdmin = mode === 'admin';
    $app.className = '';
    $app.innerHTML = toHtml(html`
      <div class="login">
        <form class="login-card" id="login" novalidate>
          <h1>Rite CRM</h1>
          <p>${asAdmin ? 'Admin login.' : 'Log in with your mobile number and PIN.'}</p>
          ${asAdmin
            ? html`${field('Username', html`<input class="input" name="username" autocomplete="username" autocapitalize="none" required>`)}
              ${field('Password', html`<input class="input" type="password" name="password" autocomplete="current-password" required>`)}`
            : html`${field('Mobile number', html`<input class="input" type="tel" name="mobile" autocomplete="username" maxlength="20" placeholder="98765 43210" required>`)}
              ${field('PIN', html`<input class="input pin-input" type="password" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password" required>`, { hint: 'Forgot your PIN? Ask your admin to reset it.' })}`}
          <button class="btn block" type="submit">Log in</button>
          <button class="linkish login-switch" type="button" id="switch-login">${asAdmin ? 'Salesperson? Log in with mobile number and PIN' : 'Admin? Log in with username and password'}</button>
        </form>
      </div>`);
    const form = qs('#login');
    form.elements[asAdmin ? 'username' : 'mobile'].focus();
    on('#switch-login', 'click', () => renderLogin(asAdmin ? '' : 'admin'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = formData(form);
      if (asAdmin && (!d.username || !d.password)) return showError(form, new Error('Enter your username and password.'));
      if (!asAdmin && (!d.mobile || !/^\d{6}$/.test(d.pin || ''))) return showError(form, new Error('Enter your mobile number and your 6-digit PIN.'));
      const btn = qs('button[type="submit"]', form);
      btn.disabled = true;
      try {
        const r = await api('POST', '/login', d);
        if (asAdmin && r.user && r.user.role === 'admin' && !r.user.has_pin) {
          state.justLoggedIn = true;
          try { history.replaceState(null, '', '#/quick-login'); } catch { /* ignore */ }
        }
        await boot();
      } catch (err) {
        showError(form, err);
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Dashboard
  // ------------------------------------------------------------------
  // With signal, load the leads due soon in the background, so they open on this phone without it.
  let keptAt = 0;
  function keepForOffline(leads) {
    let sw = null;
    try { sw = navigator.serviceWorker; } catch { /* a sandboxed frame throws on reading it */ }
    if (!sw || !sw.controller || Date.now() - keptAt < 20 * 60e3) return;
    keptAt = Date.now();
    const ids = [...new Set(leads.map((l) => l.id))].slice(0, 40);
    const next = () => {
      if (!ids.length || net.offline) return;
      fetch(`/api/leads/${ids.shift()}`, { credentials: 'same-origin', headers: { 'X-Requested-With': 'rite-crm' } })
        .catch(() => {})
        .then(next);
    };
    for (let n = 0; n < 3; n++) next();
  }

  async function viewDashboard() {
    const token = state.navToken;
    loading('Home', 'home');
    const d = await api('GET', '/dashboard?' + ownerQuery());
    if (token !== state.navToken) return;
    if (!ownerFilter()) setBadge(d.overdue.length + d.due_today.length);
    if (!d.__savedAt) keepForOffline([...d.overdue, ...(d.cold || []), ...d.due_today, ...d.due_tomorrow]);
    const cold = d.cold || [];
    const noNext = d.no_next || [];
    const noNextN = d.no_next_count || 0;

    const who = (() => {
      if (!isAdmin()) return 'you';
      const id = ownerFilter();
      if (!id) return 'the team';
      const u = state.meta.users.find((x) => String(x.id) === id);
      return u ? u.name : 'they';
    })();
    const subject = who === 'you' ? 'You have' : `${who[0].toUpperCase()}${who.slice(1)} has`;

    const nToday = d.due_today.length;
    const nTom = d.due_tomorrow.length;
    const nLate = d.overdue.length;
    const a = d.activity.today;
    const summary = html`
      ${subject} <strong>${plural(nToday, 'follow-up')} today</strong> and <strong>${nTom} tomorrow</strong>.
      ${nLate ? html`<span class="late">${nLate === 1 ? '1 follow-up is' : `${nLate} follow-ups are`} overdue.</span>` : ''}`;
    // What was logged today, small. The week and per-person numbers are in Reports and on Team.
    const counter = (n, one, many) => html`<a href="#/reports"><span class="n">${n}</span><span class="l">${n === 1 ? one : many}</span></a>`;
    const counts = html`<div class="today-counts" aria-label="Logged today">
      ${counter(a.visits, 'visit', 'visits')}${counter(a.calls, 'call', 'calls')}${counter(a.new_leads, 'new shop', 'new shops')}
      <span class="when">today</span>
    </div>`;
    // Lists that need a clean-up, not today's work: folded to one line each.
    const fold = (cls, label, n, inner) => html`<details class="fold ${cls}" data-fold="${label}" ${new Raw(state.openFolds.has(label) ? 'open' : '')}>
      <summary class="section-head"><span>${label}</span><span class="count">${n}</span></summary>${inner}</details>`;

    shell({
      title: 'Home',
      action: ownerPicker(),
      tab: 'home',
      body: html`
        ${d.backup_warning ? html`<a class="warn-bar" href="#/backups">${d.backup_warning} <span class="go">Fix this</span></a>` : ''}
        <p class="lede"><span class="date">${fmtLong(d.today)}</span>${summary}</p>
        ${counts}
        ${nLate ? html`<h2 class="section-head is-late"><span>Overdue</span><span class="count">${nLate}</span></h2>${ledger(d.overdue, { update: true })}` : ''}
        <h2 class="section-head is-today"><span>Today</span><span class="count">${nToday}</span></h2>
        ${nToday ? ledger(d.due_today) : html`<p class="empty">Nothing due today. <a href="#/leads/new">Add a new lead</a></p>`}
        <h2 class="section-head"><span>Tomorrow, ${fmtShort(d.tomorrow)}</span><span class="count">${nTom}</span></h2>
        ${nTom ? ledger(d.due_tomorrow) : html`<p class="empty">Nothing planned for tomorrow yet.</p>`}
        ${cold.length ? fold('is-cold', 'Lost touch', cold.length, html`<p class="pad small muted">Follow-up missed by more than ${d.cold_days || 30} days.</p>${ledger(cold, { update: true, drop: true })}`) : ''}
        ${noNextN ? fold('', 'No next step', noNextN, html`${ledger(noNext, { showStamp: false, reschedule: true })}
          ${noNextN > noNext.length ? html`<p class="pad small"><a href="#/leads?status=open&due=none">See all ${noNextN}</a></p>` : ''}`) : ''}`,
    });
    bindOwnerPicker(viewDashboard);
    // Marking one dropped redraws Home: keep the folds as they were.
    qsa('details[data-fold]').forEach((x) => x.addEventListener('toggle', () => {
      if (x.open) state.openFolds.add(x.dataset.fold);
      else state.openFolds.delete(x.dataset.fold);
    }));
    on('[data-drop]', 'click', async (e) => {
      const btn = e.currentTarget;
      const l = cold.find((x) => String(x.id) === btn.dataset.drop);
      if (!l) return;
      const days = daysBetween(l.next_followup_date, today());
      if (!confirm(`Mark ${l.business_name} as dropped (Not interested: No response)? You can move it back from the lead page.`)) return;
      btn.disabled = true;
      const comment = `No response. The follow-up was due ${fmtLong(l.next_followup_date)}, ${plural(days, 'day')} ago.`;
      try {
        const r = await api('POST', `/leads/${l.id}/stage`, { status: 'not_interested', lost_reason: 'No response', comment }, {
          queue: { label: 'Move to Not interested', detail: comment, lead_id: l.id, lead_name: l.business_name },
        });
        toast(r.queued ? 'Saved on this phone. It will be sent when you have signal.' : `${l.business_name} marked dropped`);
        viewDashboard();
      } catch (err) {
        btn.disabled = false;
        toast(err.message);
      }
    });
  }

  // The pipeline cards (count and money per stage), this week's moves and why leads said no.
  function pipeView(d) {
    const money = (stages) => stages.filter((st) => PRICED.includes(st)).reduce((a, st) => a + ((d.pipeline_value || {})[st] || 0), 0);
    return html`<p class="pad small muted">${movesLine(d.moves_week)}</p>
      <ul class="pipe groups">${GROUPS.map(([key, label, stages, sub]) => {
        const n = stages.reduce((a, st) => a + (d.pipeline[st] || 0), 0);
        const v = key === 'dropped' ? 0 : money(stages);
        return html`<li><a class="pipe-step s-${key}" href="#/leads?status=${key}"><span class="n">${n}</span><span class="l">${label}</span>${sub ? html`<span class="sub">${sub}</span>` : ''}${v ? html`<span class="v">${rupeesShort(v)}</span>` : ''}</a></li>`;
      })}</ul>
      ${d.lost_reasons && d.lost_reasons.length ? html`<h3 class="sub-head">Why they said no</h3>
        <ul class="reasons">${d.lost_reasons.map((r) => html`<li><span>${r.reason}</span><span class="count">${r.n}</span></li>`)}</ul>` : ''}`;
  }

  // ------------------------------------------------------------------
  // Leads list
  // ------------------------------------------------------------------
  async function viewLeads(params) {
    const token = state.navToken;
    const f = {
      q: params.get('q') || '',
      status: stageKey(params.get('status') || ''),
      city: params.get('city') || '',
      area: params.get('area') || '',
      due: params.get('due') || '',
      temp: params.get('temp') || '',
      sort: params.get('sort') || 'recent',
    };
    const limit = 50;
    let offset = 0;
    let seq = 0;
    const query = () => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
      if (ownerFilter()) p.set('owner', ownerFilter());
      return p;
    };

    const opt = (v, label, cur) => html`<option value="${v}" ${new Raw(v === cur ? 'selected' : '')}>${label}</option>`;
    // Follow-up dates are planned on Plan; a link from Home may still ask for them here.
    const DUE_LABEL = { overdue: 'Overdue', today: 'Due today', tomorrow: 'Due tomorrow', week: 'Due in the next 7 days', none: 'No follow-up' };
    const SORTS = [['recent', 'Recent'], ['hot', 'Hottest first'], ['followup', 'By follow-up date'], ['outlets', 'Most outlets'], ['amount', 'Highest quotation'], ['stuck', 'Longest in stage'], ['name', 'A–Z'], ['created', 'Newest']];
    const SORT_LABEL = Object.fromEntries(SORTS);
    const stageChoices = [['', 'All'], ...GROUPS.map((g) => [g[0], g[1]]), ...(STAGES.includes(f.status) && !groupStages(f.status) ? [[f.status, LABEL.status[f.status]]] : f.status === 'open' ? [['open', 'Open']] : [])];
    const stageName = (v) => (stageChoices.find((x) => x[0] === v) || [v, LABEL.status[v] || v])[1];

    shell({
      title: 'Leads',
      action: ownerPicker(),
      tab: 'leads',
      body: html`
        <details class="fold pipe-fold" id="pipe-fold" ${new Raw(localStorage.getItem('rite.pipe') === 'open' ? 'open' : '')}>
          <summary class="section-head"><span>Pipeline</span><span class="small muted" data-pipe-sum></span></summary>
          <div data-pipe-body><p class="empty">Loading…</p></div>
        </details>
        <form id="filters" role="search" novalidate>
          <div class="toolbar lead-find">
            <div class="search-wrap">
              <label class="search"><span class="sr-only">Search</span><input class="input" type="search" name="q" value="${f.q}" placeholder="Search shop, person or number" autocomplete="off" aria-autocomplete="list" aria-controls="suggest" aria-expanded="false"></label>
              <div class="suggest" id="suggest" hidden></div>
            </div>
            <button type="button" class="btn secondary filter-btn" data-filter-toggle aria-expanded="false" aria-controls="filter-panel">Filter <span class="filter-n" data-filter-n></span></button>
          </div>
          <div class="filter-panel" id="filter-panel" hidden>
            <div class="field"><span class="label">Stage</span>
              <div class="stage-tabs is-wrap" role="group" aria-label="Stage">
                ${stageChoices.map(([v, label]) => html`<button type="button" class="stage-tab s-${v || 'all'}" data-stage="${v}" aria-pressed="${f.status === v}"><span class="l">${label}</span><span class="n" data-count="${v}"></span></button>`)}
              </div>
            </div>
            <div class="field"><span class="label">Hot, Warm or Cold</span>
              <div class="chip-wrap"><button type="button" class="chip t-none" data-temp="none" aria-pressed="${f.temp === 'none'}">Not rated yet<span class="n" data-temp-count="none"></span></button></div>
            </div>
            <div class="row-2">
              ${isAdmin() ? html`<label class="field"><span class="label">City</span><select class="input" name="city">
                ${opt('', 'All cities', f.city)}${(state.meta.cities || []).map((c) => opt(c, c, f.city))}
              </select></label>` : ''}
              <label class="field"><span class="label">Area</span><select class="input" name="area">
                ${opt('', 'All areas', f.area)}${[...new Set((state.meta.areas || []).map((a) => a.area))].sort().map((a) => opt(a, a, f.area))}
              </select></label>
            </div>
            <label class="field"><span class="label">Sort by</span><select class="input" name="sort">
              ${SORTS.map(([v, l]) => opt(v, l, f.sort))}
            </select></label>
            <div class="panel-actions">
              <button type="button" class="linkish" data-clear>Clear all</button>
              <button type="button" class="btn" data-filter-done>Show leads</button>
            </div>
          </div>
        </form>
        <div class="chips temp-chips" role="group" aria-label="Hot, Warm or Cold">
          ${[['', 'All'], ['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold']].map(([v, l]) => html`<button type="button" class="chip ${v ? `t-${v}` : ''}" data-temp="${v}" aria-pressed="${f.temp === v}">${l}<span class="n" data-temp-count="${v}"></span></button>`)}
        </div>
        <div class="active-filters" data-active hidden></div>
        <div id="leads-results" aria-live="polite"><p class="empty">Loading…</p></div>`,
    });

    // The pipeline in money and moves, loaded only when opened (it is Home's data).
    const pipeFold = qs('#pipe-fold');
    let pipeLoaded = false;
    const loadPipe = async () => {
      localStorage.setItem('rite.pipe', pipeFold.open ? 'open' : '');
      if (!pipeFold.open || pipeLoaded) return;
      pipeLoaded = true;
      try {
        const d = await api('GET', '/dashboard?' + ownerQuery());
        if (token !== state.navToken) return;
        qs('[data-pipe-body]').innerHTML = toHtml(pipeView(d));
      } catch (err) {
        pipeLoaded = false;
        qs('[data-pipe-body]').innerHTML = toHtml(html`<p class="empty">${err.message}</p>`);
      }
    };
    pipeFold.addEventListener('toggle', loadPipe);
    loadPipe();

    // What is set inside Filter, shown as chips under the badges so nothing is hidden by surprise.
    const activeList = () => [
      f.status && ['status', stageName(f.status)],
      f.temp === 'none' && ['temp', 'Not rated yet'],
      f.city && ['city', f.city],
      f.area && ['area', f.area],
      f.due && ['due', DUE_LABEL[f.due] || f.due],
      f.sort && f.sort !== 'recent' && ['sort', `Sorted: ${SORT_LABEL[f.sort] || f.sort}`],
    ].filter(Boolean);
    const showActive = () => {
      const list = activeList();
      const box = qs('[data-active]');
      box.hidden = !list.length;
      box.innerHTML = toHtml(html`${list.map(([k, label]) => html`<button type="button" class="chip is-set" data-unset="${k}" aria-label="Remove ${label}">${label}<span class="x" aria-hidden="true">×</span></button>`)}${list.length > 1 ? html`<button type="button" class="linkish" data-clear>Clear all</button>` : ''}`);
      qs('[data-filter-n]').textContent = list.length ? String(list.length) : '';
    };

    async function refresh() {
      const my = ++seq;
      offset = 0;
      const data = await api('GET', `/leads?${query()}&limit=${limit}`);
      if (my !== seq || token !== state.navToken) return;
      const box = qs('#leads-results');
      const counts = data.stage_counts || {};
      const all = Object.values(counts).reduce((a, n) => a + n, 0);
      const countOf = (k) => (k === 'open' ? STAGES.filter((st) => !DONE.includes(st)) : groupStages(k) || [k]).reduce((a, st) => a + (counts[st] || 0), 0);
      qsa('[data-count]').forEach((el) => { el.textContent = el.dataset.count ? countOf(el.dataset.count) : all; });
      const tc = data.temp_counts || {};
      qsa('[data-temp-count]').forEach((el) => { el.textContent = el.dataset.tempCount ? String(tc[el.dataset.tempCount] || 0) : ''; });
      qs('[data-filter-done]').textContent = `Show ${plural(data.total, 'lead')}`;
      const filtered = f.q || f.status || f.city || f.area || f.due || f.temp;
      box.innerHTML = toHtml(html`
        <p class="pad small muted">${plural(data.total, 'lead')}${f.q ? ` matching “${f.q}”` : ''}</p>
        ${data.leads.length ? ledger(data.leads) : html`<p class="empty">${filtered ? 'No leads match these filters.' : 'No leads yet.'} <a href="#/leads/new">Add a lead</a></p>`}
        <div class="more-btn">${data.total > limit ? html`<button class="btn secondary" type="button" id="more">Show more</button>` : ''}</div>`);
      on('#more', 'click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        offset += limit;
        try {
          const more = await api('GET', `/leads?${query()}&limit=${limit}&offset=${offset}`);
          qs('#leads-results .ledger').insertAdjacentHTML('beforeend', toHtml(more.leads.map((l) => leadRow(l))));
          if (offset + limit >= more.total) btn.remove();
          else btn.disabled = false;
        } catch (err) { toast(err.message); btn.disabled = false; }
      });
    }

    // Filters update the address (so Back keeps them) without re-drawing the page.
    const form = qs('#filters');
    const syncControls = () => {
      qsa('[data-stage]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.stage === f.status)));
      qsa('[data-temp]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.temp === f.temp)));
      ['city', 'area'].forEach((n) => { if (form.elements[n]) form.elements[n].value = f[n]; });
      form.elements.sort.value = f.sort || 'recent';
      showActive();
    };
    const apply = () => {
      const p = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === 'sort' && v === 'recent')));
      try { history.replaceState(null, '', '#/leads' + (p.toString() ? '?' + p : '')); } catch { /* some embedded frames block this; filters still apply */ }
      syncControls();
      refresh().catch((err) => toast(err.message));
    };

    // Search: matching leads drop down as you type; Enter (or "See all") filters the list.
    const qIn = form.elements.q;
    const sug = qs('#suggest');
    let sugT;
    let sugSeq = 0;
    const hideSug = () => { sug.hidden = true; qIn.setAttribute('aria-expanded', 'false'); };
    const search = (v) => { clearTimeout(sugT); sugSeq++; hideSug(); f.q = v; apply(); };
    qIn.addEventListener('input', () => {
      clearTimeout(sugT);
      const v = qIn.value.trim();
      if (v.length < 2) {
        sugSeq++;
        hideSug();
        if (!v && f.q) search('');
        return;
      }
      sugT = setTimeout(async () => {
        const my = ++sugSeq;
        const p = new URLSearchParams({ q: v, limit: '30', sort: 'name' });
        if (ownerFilter()) p.set('owner', ownerFilter());
        try {
          const r = await api('GET', `/leads?${p}`);
          if (my !== sugSeq || token !== state.navToken) return;
          // Shops whose name starts with what was typed come first, then names that contain it.
          const lv = v.toLowerCase();
          const fit = (l) => { const n = l.business_name.toLowerCase(); return n.startsWith(lv) ? 0 : n.split(/\s+/).some((w) => w.startsWith(lv)) ? 1 : n.includes(lv) ? 2 : 3; };
          r.leads = r.leads.map((l, i) => ({ l, i, k: fit(l) })).sort((a, b) => a.k - b.k || a.i - b.i).slice(0, 6).map((x) => x.l);
          sug.innerHTML = toHtml(r.leads.length
            ? html`${r.leads.map((l) => html`<a class="suggest-row" href="#/leads/${l.id}">
                  <span class="s-name"><span class="name">${l.business_name}</span>${tempTag(l)}</span>
                  <span class="s-meta">${[LABEL.status[l.status], place(l)].filter(Boolean).join(', ')}</span></a>`)}
                <button type="button" class="suggest-all" data-suggest-all>${r.total > r.leads.length ? `See all ${r.total} in the list` : 'Show these in the list'}</button>`
            : html`<p class="suggest-none">No lead matches “${v}”.</p>`);
          sug.hidden = false;
          qIn.setAttribute('aria-expanded', 'true');
          on('[data-suggest-all]', 'click', () => { search(v); qIn.blur(); });
        } catch { hideSug(); }
      }, 200);
    });
    // Tapping a suggestion blurs the box first: wait for the tap before closing.
    qIn.addEventListener('blur', () => setTimeout(hideSug, 250));
    qIn.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideSug(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      search(qIn.value.trim());
      qIn.blur();
    });

    // One Filter button holds stage, rating, city, area and sort.
    const panel = qs('#filter-panel');
    const toggleBtn = qs('[data-filter-toggle]');
    const setPanel = (open) => { panel.hidden = !open; toggleBtn.setAttribute('aria-expanded', String(open)); };
    toggleBtn.addEventListener('click', () => setPanel(panel.hidden));
    on('[data-filter-done]', 'click', () => { setPanel(false); toggleBtn.focus(); });
    ['city', 'area', 'sort'].forEach((n) => form.elements[n] && form.elements[n].addEventListener('change', (e) => { f[n] = e.target.value; apply(); }));
    on('[data-stage]', 'click', (e) => { f.status = e.currentTarget.dataset.stage; apply(); });
    on('[data-temp]', 'click', (e) => {
      const v = e.currentTarget.dataset.temp;
      // "Not rated yet" turns off when tapped again.
      f.temp = v === 'none' && f.temp === 'none' ? '' : v;
      apply();
    });
    const clearAll = () => { Object.assign(f, { status: '', temp: f.temp === 'none' ? '' : f.temp, city: '', area: '', due: '', sort: 'recent' }); apply(); };
    qs('#leads-results').parentElement.addEventListener('click', (e) => {
      const x = e.target.closest('[data-unset]');
      if (x) { f[x.dataset.unset] = x.dataset.unset === 'sort' ? 'recent' : ''; apply(); return; }
      if (e.target.closest('[data-clear]')) clearAll();
    });
    showActive();
    bindOwnerPicker(() => refresh().catch((err) => toast(err.message)));
    await refresh();
  }

  // ------------------------------------------------------------------
  // Lead detail
  // ------------------------------------------------------------------
  // "Warm: said Ready to buy on Mon, 1 Dec. Was Hot until Sun, 7 Dec."
  function tempLine(l) {
    if (!TEMP_STAGES.includes(l.status)) return '';
    const temp = temperature(l);
    if (!temp) return html`<p class="temp-line muted">Not rated yet. The next visit or call will ask what they are.</p>`;
    const said = `said ${SAID_LABEL[l.interest]} ${l.interest_date === today() ? 'today' : `on ${fmtShort(l.interest_date)}`}`;
    const hotEnd = addDays(l.interest_date, HOT_DAYS - 1);
    const warmEnd = addDays(l.interest_date, (l.interest === 'ready' ? HOT_DAYS : 0) + WARM_DAYS - 1);
    let text;
    if (temp === 'hot') text = hotEnd === today() ? `Today is the last Hot day: ${said}. Warm from tomorrow until ${fmtShort(warmEnd)}.` : `Hot until ${fmtShort(hotEnd)}: ${said}.`;
    else if (temp === 'warm') text = `Warm until ${fmtShort(warmEnd)}: ${said}.${l.interest === 'ready' ? ` Was Hot until ${fmtShort(hotEnd)}.` : ''}`;
    else text = `Cold: ${said}.${l.interest === 'maybe' ? '' : ` Was Warm until ${fmtShort(warmEnd)}.`}`;
    return html`<p class="temp-line">${tempTag(l)} ${text}</p>`;
  }

  async function viewLead(params, id) {
    const token = state.navToken;
    loading('Lead', 'leads');
    const data = await api('GET', `/leads/${id}`);
    const { lead: l, interactions } = data;
    if (token !== state.navToken) return;
    const queued = outbox().filter((i) => i.lead_id === l.id);
    const waiting = queued.filter((i) => !i.failed);
    const refused = queued.filter((i) => i.failed);

    const contacts = [
      ['Owner', l.owner_name, l.owner_mobile],
      ['Manager', l.manager_name, l.manager_mobile],
      ['Staff', l.staff_name, l.staff_mobile],
      ['Business number', null, l.business_mobile],
    ].filter(([, n, p]) => n || p);

    const setup = l.status === 'converted';
    const next = l.next_followup_date
      ? html`${stamp(l.next_followup_date, l.next_followup_type, true, l.next_followup_time, l.status)}
          <div class="what"><strong>${nextKind(l.next_followup_type, l.status)} ${relDay(l.next_followup_date)}${l.next_followup_time ? ` at ${fmtTime(l.next_followup_time)}` : ''}</strong>
          <span class="muted">${fmtLong(l.next_followup_date)}</span>
          ${l.next_followup_note ? html`<div>${l.next_followup_note}</div>` : ''}</div>`
      : setup
        ? html`${stamp(null, null, true)}<div class="what"><strong>No setup date</strong><span class="muted">Pick the day and time of the setup.</span></div>`
        : html`${stamp(null, null, true)}<div class="what"><strong>No follow-up planned</strong><span class="muted">${DONE.includes(l.status) ? 'None needed. Set one if there is more to do.' : 'Pick the next date, or log a visit or call.'}</span></div>`;

    // Old history has no "from" stage; show those as a plain "marked" badge.
    const moved = (i) => i.status_after && i.status_after !== i.status_from;
    const age = stageAge(l);
    const nextStage = FLOW.includes(l.status) ? FLOW[FLOW.indexOf(l.status) + 1] : null;
    const pos = FLOW.indexOf(l.status);
    const stageBox = html`<div class="stage-box">
        ${l.status === 'not_interested'
          ? html`<p class="lost-line">${badge(l)} ${l.lost_reason ? html`<span>${l.lost_reason}</span>` : ''}</p>`
          : html`<ol class="stepper" aria-label="Stage">${FLOW.map((st, i) => html`<li class="s-${st} ${i < pos ? 'done' : i === pos ? 'current' : ''}" ${new Raw(i === pos ? 'aria-current="step"' : '')}><span class="dot"></span><span class="l">${LABEL.status[st]}</span></li>`)}</ol>
            <p class="stage-line">${badge(l, { age: false })}${age ? html` <span class="${age.stuck ? 'age is-stuck' : 'muted'}">${age.text}</span>` : ''}${l.quote_amount && PRICED.includes(l.status) ? html` <span class="amount">${rupees(l.quote_amount)}</span>` : ''}</p>
            ${tempLine(l)}`}
        <div class="btn-row">
          ${nextStage ? html`<button class="btn tonal s-${nextStage}" type="button" data-to-stage="${nextStage}">Move to ${LABEL.status[nextStage]}</button>` : ''}
          <button class="btn secondary" type="button" data-to-stage="">${nextStage ? 'Other stage' : 'Change stage'}</button>
        </div>
        <div id="move-wrap"></div>
      </div>`;

    const timeline = interactions.length
      ? html`<ol class="timeline">${interactions.map((i) => html`<li class="k-${i.kind}">
          <div class="t-head">${i.kind === 'note' && moved(i) ? `Moved to ${LABEL.status[i.status_after]}` : LABEL.kind[i.kind]}${i.met_with ? ` with ${i.met_name || LABEL.met[i.met_with].toLowerCase()}${i.met_name ? ` (${LABEL.met[i.met_with].toLowerCase()})` : ''}` : ''}</div>
          ${moved(i) ? html`<div class="t-move">${i.status_from ? html`${badge({ status: i.status_from }, { age: false })}<span class="arrow" aria-label="to">→</span>` : ''}${badge({ status: i.status_after }, { age: false })}${i.lost_reason ? html`<span class="small">${i.lost_reason}</span>` : ''}</div>` : ''}
          <div class="t-meta">${fmtShort(i.date)}${isAdmin() || i.user_id !== state.user.id ? `, by ${i.user_name}` : ''}${i.demo ? ` – ${DEMO_LABEL[i.demo]}` : ''}${i.quote_amount ? ` – ${rupees(i.quote_amount)}` : ''}${i.latitude != null ? ' – location saved' : ''}</div>
          ${i.interest && i.kind !== 'note' ? html`<div class="t-said">They are: <strong>${SAID_LABEL[i.interest]}</strong></div>` : ''}
          ${i.comment ? html`<p class="t-body">${i.comment}</p>` : ''}
          ${i.kind !== 'note' && i.next_followup_date ? html`<div class="t-next">Next: ${nextKind(i.next_followup_type, i.status_after).toLowerCase()} on ${fmtShort(i.next_followup_date)}${i.next_followup_time ? ` at ${fmtTime(i.next_followup_time)}` : ''}${i.next_followup_note ? ` – ${i.next_followup_note}` : ''}</div>` : ''}
        </li>`)}</ol>`
      : html`<p class="empty">No visits or calls logged yet.</p>`;

    const adminPanel = isAdmin()
      ? html`<details class="panel"><summary>Admin: assign or delete</summary><div class="inner">
          <form id="assign" class="field">
            <span class="label">Salesperson</span>
            <div class="row-2"><select class="input" name="owner_id">${state.meta.users.filter((u) => u.active || u.id === l.owner_id).map((u) => html`<option value="${u.id}" ${new Raw(u.id === l.owner_id ? 'selected' : '')}>${u.name}</option>`)}</select>
            <button class="btn secondary" type="submit">Assign</button></div>
          </form>
          <div class="field"><button class="btn danger" type="button" id="delete-lead">Delete this lead</button>
          <span class="hint">It moves to Team → Deleted leads with its visit history, and you can restore it from there.</span></div>
        </div></details>`
      : '';

    shell({
      title: l.business_name,
      back: '/leads',
      tab: 'leads',
      action: html`<a class="topbar-action" href="#/leads/${l.id}/edit">Edit</a>`,
      body: html`
        <div class="lead-head">
          <h2>${l.business_name}</h2>
          <p class="where">${[l.business_type, outletsText(l)].filter(Boolean).join(', ')}</p>
          <p class="where">${fullPlace(l)}</p>
          ${isAdmin() ? html`<p class="small muted">Handled by ${l.salesperson}</p>` : ''}
        </div>
        ${waiting.length ? html`<a class="warn-bar" href="#/outbox">Waiting to send: ${waiting.map((i) => i.label).join(', ')}. ${waiting.length === 1 ? 'It shows' : 'They show'} here once sent. <span class="go">See</span></a>` : ''}
        ${refused.length ? html`<a class="warn-bar is-failed" href="#/outbox">Not sent: ${refused.map((i) => i.label).join(', ')}. <span class="go">See why</span></a>` : ''}
        ${stageBox}
        <div class="next-box">${next}</div>
        <div id="reschedule-wrap"></div>
        ${contacts.length ? html`<ul class="contacts">${contacts.map(([role, name, phone]) => html`<li class="contact">
            <div class="who"><strong>${name || role}</strong><span>${name ? role : ''}${name && phone ? ', ' : ''}${fmtPhone(phone)}</span></div>
            ${phone && !isLandline(phone) ? html`<a class="call-btn wa" href="${waHref(phone)}" target="_blank" rel="noopener" aria-label="WhatsApp ${name || role}">${I.wa('icon wa-mark')}</a>` : ''}
            ${phone ? html`<a class="call-btn" href="${telHref(phone)}" aria-label="Call ${name || role}">${I.phone('icon sm')}</a>` : ''}
          </li>`)}</ul>` : ''}
        <div class="detail-actions">
          <a class="btn" href="#/leads/${l.id}/log">Log visit or call</a>
          ${l.next_followup_date ? html`<button class="btn secondary" type="button" id="reschedule">${setup ? 'Change setup date' : 'Change date'}</button>` : html`<button class="btn secondary" type="button" id="reschedule">${setup ? 'Set setup date' : 'Set follow-up'}</button>`}
          <a class="btn secondary" href="${mapsHref(l)}" target="_blank" rel="noopener">${I.pin('icon sm')} Directions</a>
        </div>
        <dl class="kv">
          ${l.address ? html`<div><dt>Shop / building</dt><dd>${l.address}</dd></div>` : ''}
          <div><dt>Added</dt><dd>${fmtShort(l.created_date)}</dd></div>
          ${l.last_contact_date ? html`<div><dt>Last contact</dt><dd>${fmtShort(l.last_contact_date)} (${agoDay(l.last_contact_date)})</dd></div>` : ''}
        </dl>
        <h2 class="section-head"><span>History</span><span class="count">${interactions.length}</span></h2>
        ${timeline}
        ${data.changes && data.changes.length ? html`<details class="panel"><summary>Changes to this lead (${data.changes.length})</summary><div class="inner">${changeList(data.changes, { lead: false })}</div></details>` : ''}
        ${adminPanel}`,
    });

    on('[data-to-stage]', 'click', (e) => {
      const wrap = qs('#move-wrap');
      const pick = e.currentTarget.dataset.toStage;
      const choices = STAGES.filter((st) => st !== l.status);
      // A date is asked for at Setup (the setup date), when the lead has none and stays open, and,
      // optionally, at Converted. Other moves keep the follow-up as it is.
      const asksDate = (st) => st === 'converted' || st === 'onboarded' || (!DONE.includes(st) && !l.next_followup_date);
      wrap.innerHTML = toHtml(html`<form class="form move-form" id="move-form" novalidate>
        <div class="field"><span class="label">Move to</span>${seg('status', choices.map((st) => [st, LABEL.status[st]]), pick)}</div>
        ${stageExtras({ ...l, status: pick || l.status })}
        ${field('Why is it moving?', html`<textarea class="input" name="comment" maxlength="2000" rows="2" placeholder="e.g. Owner agreed on price, wants to start next month"></textarea>`, { required: true })}
        <div data-move-fu hidden>${followupBlock({ next_followup_type: 'visit' })}</div>
        <p class="hint" data-move-keep hidden>The next follow-up stays as it is. Use "Change date" to move it.</p>
        <div class="btn-row field"><button class="btn" type="submit">Save</button><button class="btn secondary" type="button" id="move-cancel">Cancel</button></div>
      </form>`);
      const form = qs('#move-form');
      bindStageExtras(form, l.quote_amount || null);
      const moveLead = () => ({ ...l, status: form.elements.status.value });
      bindFollowup(form, { context: () => ({ status: form.elements.status.value, lead: moveLead(), demoDone: !!demoGiven(interactions) }) });
      const syncMove = () => {
        const st = form.elements.status.value;
        qs('[data-move-fu]', form).hidden = !st || !asksDate(st);
        qs('[data-move-keep]', form).hidden = !st || asksDate(st) || DONE.includes(st);
      };
      form.addEventListener('change', syncMove);
      syncMove();
      // Keep the amount box filled in when the lead already has a price.
      if (l.quote_amount && !form.elements.quote_amount.value) form.elements.quote_amount.value = l.quote_amount;
      form.dispatchEvent(new Event('change'));
      form.elements.comment.focus();
      form.scrollIntoView({ block: 'nearest' });
      on('#move-cancel', 'click', () => (wrap.innerHTML = ''));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const d = formData(form);
        const missing = [];
        if (!d.status) missing.push('the stage to move to');
        const issue = d.status ? stageProblem(d) : null;
        if (issue) missing.push(issue);
        if (!d.comment) missing.push('a short note on why');
        const withDate = d.status && asksDate(d.status);
        const fuIssue = withDate ? followupProblem(d, d.status) : null;
        if (fuIssue) missing.push(fuIssue);
        if (missing.length) return showError(form, new Error(`Please add ${missing.join(', ')}.`));
        const late = withDate ? windowProblem(d.next_followup_date, moveLead()) : null;
        if (late) return showError(form, new Error(late));
        const x = readStageExtras(d);
        // The saved amount counts; send it again only when it changed or a new stage needs it said.
        if (x.quote_amount === l.quote_amount && !AMOUNT_REQUIRED.includes(d.status)) delete x.quote_amount;
        const fu = withDate ? readFollowup(d) : {};
        try {
          const r = await api('POST', `/leads/${l.id}/stage`, { status: d.status, comment: d.comment, ...x, ...fu }, {
            queue: { label: `Move to ${LABEL.status[d.status]}`, detail: d.comment, lead_id: l.id, lead_name: l.business_name },
          });
          toast(r.queued ? 'Saved on this phone. It will be sent when you have signal.' : `Moved to ${LABEL.status[d.status]}`);
          viewLead(params, id);
        } catch (err) { showError(form, err); }
      });
    });

    // Opened from "Not done yet? Change the date": open the date picker once.
    if (params && params.get('reschedule')) {
      params.delete('reschedule');
      history.replaceState(null, '', `#/leads/${id}`);
      setTimeout(() => { const b = qs('#reschedule'); if (b) { b.click(); b.scrollIntoView({ block: 'center' }); } }, 0);
    }
    on('#reschedule', 'click', () => {
      const wrap = qs('#reschedule-wrap');
      if (wrap.firstChild) { wrap.innerHTML = ''; return; }
      // Past a Hot or Warm lead's window, the date can still be saved if what they said steps down.
      const temp = temperature(l);
      const downs = temp === 'hot' ? [['interested', 'Interested'], ['deciding', 'Still deciding'], ['maybe', 'Maybe later']] : temp === 'warm' ? [['maybe', 'Maybe later']] : [];
      wrap.innerHTML = toHtml(html`<form class="form" id="resched-form">
        ${followupBlock({ next_followup_type: l.next_followup_type, next_followup_note: l.next_followup_note, next_followup_time: l.next_followup_time || undefined })}
        ${downs.length ? html`<div class="fieldset step-down" data-step-down hidden>
          <div class="field"><span class="label">Asked to come later? They are now</span>${seg('interest', downs, '')}</div>
          <p class="small muted">That changes the badge from today, and it is kept in the history.</p>
        </div>` : ''}
        <div class="fieldset">${field('Reason (optional)', html`<input class="input" name="reason" maxlength="300" placeholder="e.g. Shop was closed">`)}
        <div class="btn-row field"><button class="btn" type="submit">Save new date</button><button class="btn secondary" type="button" id="resched-cancel">Cancel</button></div></div>
      </form>`);
      const form = qs('#resched-form');
      const stepDown = qs('[data-step-down]', form);
      // The lead as it would be: what they said steps down only when chosen.
      const nowLead = () => {
        const down = stepDown && !stepDown.hidden && form.elements.interest.value;
        return down ? { ...l, interest: down, interest_date: today() } : l;
      };
      const end = badgeEnds(l);
      bindFollowup(form, {
        context: () => ({ status: l.status, lead: nowLead(), reschedule: true, demoDone: !!demoGiven(interactions) }),
        // Shown while the date is past the window the lead has now.
        onWindow: () => { if (stepDown) stepDown.hidden = !(end && form.elements.next_followup_date.value > end); },
      });
      qs('input[name="fu_quick"]', form).focus();
      on('#resched-cancel', 'click', () => (wrap.innerHTML = ''));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        const problem = followupProblem(d, l.status);
        if (problem) return showError(form, new Error(`Please add ${problem}.`));
        const now = nowLead();
        const late = windowProblem(d.next_followup_date, now, { reschedule: true });
        if (late) return showError(form, new Error(late));
        const down = now !== l ? now.interest : null;
        const what = setup ? 'Setup' : 'Follow-up';
        try {
          const fu = readFollowup(d);
          const r = await api('POST', `/leads/${l.id}/followup`, { ...fu, reason: d.reason, ...(down ? { interest: down } : {}) }, {
            queue: {
              label: fu.next_followup_date ? `${what} ${l.next_followup_date ? 'moved to' : 'set for'} ${fmtShort(fu.next_followup_date)}` : `${what} cancelled`,
              detail: d.reason, lead_id: l.id, lead_name: l.business_name,
            },
          });
          toast(r.queued ? 'Saved on this phone. It will be sent when you have signal.' : d.fu_quick === 'none' ? `${what} cancelled` : l.next_followup_date ? `${what} date changed` : `${what} date set`);
          viewLead(params, id);
        } catch (err) { showError(form, err); }
      });
    });

    on('#assign', 'submit', async (e) => {
      e.preventDefault();
      try {
        await api('PATCH', `/leads/${l.id}`, { owner_id: Number(e.target.elements.owner_id.value) });
        toast('Lead assigned');
        viewLead(params, id);
      } catch (err) { toast(err.message); }
    });
    on('#delete-lead', 'click', async () => {
      if (!confirm(`Delete "${l.business_name}"? You can restore it from Team → Deleted leads.`)) return;
      try {
        await api('DELETE', `/leads/${l.id}`);
        toast('Deleted. Restore it from Team → Deleted leads.');
        go('/leads', { replace: true });
      } catch (err) { toast(err.message); }
    });
  }

  // ------------------------------------------------------------------
  // New / edit lead
  // ------------------------------------------------------------------
  async function viewLeadForm(params, id) {
    const token = state.navToken;
    const editing = !!id;
    let l = {};
    if (editing) {
      loading('Edit lead', 'leads');
      l = (await api('GET', `/leads/${id}`)).lead;
      if (token !== state.navToken) return;
    }
    const m = state.meta;
    const mine = m.me || {};
    const sel = (on) => new Raw(on ? 'selected' : '');
    // A salesperson's city is set by the admin when they join; they never type it.
    const cityLocked = !isAdmin() && !!state.user.city;
    const startCity = editing ? l.city || '' : cityLocked ? state.user.city : isAdmin() ? '' : mine.last_city || '';
    // People work one area at a time, so the main area carries over from their last lead.
    const sameCity = !startCity || !mine.last_city || mine.last_city.toLowerCase() === startCity.toLowerCase();
    const carried = !editing && sameCity ? mine.last_area || '' : '';
    const typeChoice = !l.business_type ? '' : m.business_types.includes(l.business_type) ? l.business_type : 'Other';

    const person = (role, key) => html`<div class="person" data-role-row="${key}">
      ${field(`${role} name`, html`<input class="input" name="${key}_name" maxlength="100" autocomplete="off" value="${l[key + '_name'] || ''}">`)}
      ${field(`${role} mobile`, html`<input class="input" type="tel" inputmode="tel" name="${key}_mobile" maxlength="20" autocomplete="off" value="${l[key + '_mobile'] || ''}">`)}
    </div>`;
    const businessPhone = field('Business number', html`<input class="input" type="tel" inputmode="tel" name="business_mobile" maxlength="20" autocomplete="off" placeholder="Shop or office phone" value="${l.business_mobile || ''}">`);

    const assign = isAdmin() && !editing
      ? html`<fieldset class="fieldset"><legend>Salesperson</legend>
          ${field('Assign to', html`<select class="input" name="owner_id">${m.users.filter((u) => u.active).map((u) => html`<option value="${u.id}" data-city="${u.city || ''}" ${sel(u.id === state.user.id)}>${u.name}${u.id === state.user.id ? ' (you)' : ''}${u.city ? ` – ${u.city}` : ''}</option>`)}</select>`)}
        </fieldset>`
      : '';

    const nameAndType = html`
      ${field('Business name', html`<input class="input" name="business_name" maxlength="150" required autocomplete="off" value="${l.business_name || ''}">`, { required: true })}
      <div class="field"><span class="label">Type of business <span class="req" aria-hidden="true">*</span></span>
        ${seg('type_choice', [...m.business_types.map((t) => [t, t]), ['Other', 'Other']], typeChoice)}</div>
      <div data-other>${field('What kind of business?', html`<input class="input" name="type_other" list="dl-other-types" maxlength="80" autocomplete="off" placeholder="e.g. Bakery, Bar, Cloud kitchen" value="${typeChoice === 'Other' ? l.business_type : ''}">`, { required: true })}</div>`;
    const outlets = field('Number of outlets', html`<input class="input input-short" type="number" name="outlets" min="1" max="9999" step="1" inputmode="numeric" placeholder="1" value="${l.outlets || ''}">`, { hint: 'How many branches they have.' });
    const cityField = cityLocked
      ? (editing ? html`<p class="field city-line"><span class="label">City</span>${state.user.city} <span class="small muted">(set by your admin)</span></p>` : '')
      : field('City', citySelect(startCity), { required: true, hint: (m.cities || []).length ? '' : 'Add your cities on Team, under Cities.' });
    const areaInput = html`<input class="input" name="area" list="dl-areas" maxlength="120" required autocomplete="off" placeholder="e.g. Powai" value="${editing ? l.area || '' : carried}">`;
    const roadInput = html`<input class="input" name="sub_area" list="dl-subareas" maxlength="150" required autocomplete="off" placeholder="e.g. LBS Road" value="${l.sub_area || ''}">`;
    const address = field('Shop no., building or landmark', html`<input class="input" name="address" maxlength="300" autocomplete="off" value="${l.address || ''}">`);

    let sections;
    if (editing) {
      sections = html`
        <fieldset class="fieldset">
          <legend>Business</legend>
          ${nameAndType}
          ${outlets}
          <input type="hidden" name="status" value="${l.status}">${stageExtras(l)}
          <p class="hint">To change the stage, use "Move to…" on the lead page, so the reason is kept in history.</p>
        </fieldset>
        <fieldset class="fieldset">
          <legend>Area</legend>
          ${cityField}
          ${field('Main area', areaInput, { required: true })}
          ${field('Sub-area or road', roadInput, { required: true })}
          ${address}
          ${geoBlock(l.latitude, l.longitude)}
        </fieldset>
        <fieldset class="fieldset">
          <legend>Contact numbers</legend>
          <span class="hint muted small">Keep at least one number.</span>
          ${person('Owner', 'owner')}
          ${person('Manager', 'manager')}
          ${person('Staff', 'staff')}
          ${businessPhone}
          <div id="dupes"></div>
        </fieldset>`;
    } else {
      sections = html`
        <fieldset class="fieldset">
          <legend>Business</legend>
          ${nameAndType}
          ${cityField}
          <div class="row-2">
            ${field('Main area', areaInput, { required: true })}
            ${field('Road or sub-area', roadInput, { required: true })}
          </div>
          ${carried ? html`<span class="hint muted small">Area is the same as your last lead.</span>` : ''}
        </fieldset>
        <fieldset class="fieldset">
          <legend>Person you met <span class="req" aria-hidden="true">*</span></legend>
          <div class="field">${seg('met_with', MET_OPTIONS, '')}</div>
          <div class="row-2">
            ${field('Name', html`<input class="input" name="met_name" maxlength="100" autocomplete="off">`)}
            ${field('Mobile', html`<input class="input" type="tel" inputmode="tel" name="met_mobile" maxlength="20" autocomplete="off">`)}
          </div>
          <details class="more" id="more-numbers">
            <summary>Add another number</summary>
            ${person('Owner', 'owner')}
            ${person('Manager', 'manager')}
            ${person('Staff', 'staff')}
            ${businessPhone}
          </details>
          <div id="dupes"></div>
        </fieldset>
        <fieldset class="fieldset">
          <legend>This visit</legend>
          ${isAdmin() ? field('Date of this visit', html`<input class="input" type="date" name="visit_date" min="${addDays(today(), -EARLIEST_DAYS)}" max="${today()}" value="${today()}">`, { hint: 'Typing in an old record? Pick the day of the visit.' }) : ''}
          <div class="field"><span class="label">Demo <span class="req" data-demo-req aria-hidden="true">*</span></span>${seg('demo', DEMO_OPTIONS, '')}</div>
          ${field('What did they say?', html`<textarea class="input" name="comment" maxlength="2000" required placeholder="e.g. Wants a demo next week. Using another software now."></textarea>`, { required: true })}
          ${saidBlock()}
          ${newLeadStage()}
          ${stageExtras()}
        </fieldset>
        ${followupBlock()}
        <details class="fieldset more more-details" id="more-details">
          <summary>More details <span class="muted small">outlets, shop no., map pin, phone call</span></summary>
          ${outlets}
          ${address}
          <div class="field">${geoBlock(l.latitude, l.longitude)}</div>
          <div class="field"><span class="label">How did you meet them?</span>${seg('kind', [['visit', 'Visited the shop'], ['call', 'Phone call']], 'visit')}</div>
        </details>`;
    }

    shell({
      title: editing ? 'Edit lead' : 'New lead',
      back: editing ? `/leads/${id}` : '/',
      tab: editing ? 'leads' : 'add',
      body: html`
        <form class="form" id="lead-form" novalidate>
          <datalist id="dl-areas"></datalist>
          <datalist id="dl-subareas"></datalist>
          <datalist id="dl-other-types">${(m.other_types || []).map((t) => html`<option value="${t}">`)}</datalist>
          ${assign}${sections}
          <div class="form-actions">
            <button class="btn" type="submit">${editing ? 'Save changes' : 'Save lead'}</button>
          </div>
        </form>`,
    });

    const form = qs('#lead-form');
    const el = form.elements;
    const cityNow = () => (cityLocked ? state.user.city : (el.city.value || '').trim());
    const lc = (s) => (s || '').toLowerCase();
    const fillList = (dl, values) => {
      qs(dl).innerHTML = toHtml([...new Set(values)].map((v) => html`<option value="${v}">`));
    };
    const syncAreas = () => fillList('#dl-areas', m.areas.filter((a) => !cityNow() || lc(a.city) === lc(cityNow())).map((a) => a.area));
    const syncSubAreas = () =>
      fillList('#dl-subareas', m.sub_areas.filter((a) => lc(a.area) === lc(el.area.value.trim()) && (!cityNow() || lc(a.city) === lc(cityNow()))).map((a) => a.sub_area));
    const syncOther = () => {
      const other = el.type_choice.value === 'Other';
      qs('[data-other]').hidden = !other;
    };
    syncAreas();
    syncSubAreas();
    syncOther();
    if (!cityLocked) el.city.addEventListener('change', syncAreas);
    el.area.addEventListener('input', syncSubAreas);
    form.addEventListener('change', () => { syncOther(); syncSubAreas(); });
    on('input[name="type_choice"]', 'change', (e) => { if (e.target.value === 'Other') el.type_other.focus(); });

    // Admin: the city follows the salesperson the lead is assigned to.
    if (el.owner_id) {
      const ownerCity = () => el.owner_id.selectedOptions[0].dataset.city || '';
      let prev = ownerCity();
      if (!el.city.value) el.city.value = prev;
      el.owner_id.addEventListener('change', () => {
        if (!el.city.value || el.city.value === prev) el.city.value = ownerCity();
        prev = ownerCity();
        syncAreas();
      });
    }

    bindGeo(form);
    const after = editing ? null : bindSaid(form, { dateName: 'visit_date' });
    if (!editing) bindFollowup(form, { context: () => ({ status: el.status.value, lead: after(), demoDone: el.demo.value === 'done' }) });
    bindStageExtras(form, l.quote_amount || null);
    // New lead: the person met gets the top name and number; other numbers stay folded away.
    const ROLES = MET_OPTIONS.map(([k]) => k);
    const syncPeople = () => {
      if (editing) return;
      const met = el.met_with.value;
      ROLES.forEach((r) => {
        const row = qs(`[data-role-row="${r}"]`, form);
        const hide = r === met;
        // Typed under "Add another number" before choosing whom you met: bring it up.
        if (hide && !row.hidden) {
          if (!el.met_name.value && el[`${r}_name`].value) { el.met_name.value = el[`${r}_name`].value; el[`${r}_name`].value = ''; }
          if (!el.met_mobile.value && el[`${r}_mobile`].value) { el.met_mobile.value = el[`${r}_mobile`].value; el[`${r}_mobile`].value = ''; }
        }
        row.hidden = hide;
      });
    };
    form.addEventListener('change', syncPeople);
    syncPeople();
    const clearDraft = editing ? () => {} : draftKeep(form, 'new-lead');
    bindDemoReq(form);
    if (!editing) {
      // Restored or typed values in a fold: show them.
      const filled = (names) => names.some((n) => el[n] && el[n].value && !el[n].closest('[hidden]'));
      if (filled(['owner_name', 'owner_mobile', 'manager_name', 'manager_mobile', 'staff_name', 'staff_mobile', 'business_mobile'])) qs('#more-numbers').open = true;
      if (filled(['outlets', 'address', 'latitude']) || el.kind.value === 'call') qs('#more-details').open = true;
    }

    // Warn about numbers that are already in the system.
    const PHONES = [...(editing ? [] : ['met_mobile']), 'owner_mobile', 'manager_mobile', 'staff_mobile', 'business_mobile'];
    const checkDupes = async () => {
      const phones = PHONES.map((k) => el[k].value.trim()).filter((p) => p.replace(/\D/g, '').length >= 7);
      const box = qs('#dupes');
      if (!phones.length) { box.innerHTML = ''; return; }
      try {
        const r = await api('GET', `/leads/duplicates?phones=${encodeURIComponent(phones.join(','))}${editing ? `&exclude=${id}` : ''}`);
        const parts = [];
        if (r.mine.length) {
          parts.push(html`<div class="warn-box">This number is already saved for ${r.mine.map((x, i) => html`${i ? ', ' : ''}<a href="#/leads/${x.id}">${x.business_name}${x.area ? ` (${x.area})` : ''}</a>`)}. Open it instead of adding the business again?</div>`);
        }
        if (r.others) parts.push(html`<div class="warn-box">Another team member already has this number. Check with your admin before adding it again.</div>`);
        box.innerHTML = toHtml(parts);
      } catch { /* the warning is optional */ }
    };
    PHONES.forEach((k) => el[k].addEventListener('blur', checkDupes));
    if (editing) checkDupes();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = formData(form);
      const missing = [];
      if (!d.business_name) missing.push('business name');
      if (!d.type_choice) missing.push('type of business');
      else if (d.type_choice === 'Other' && !d.type_other) missing.push('what kind of business it is');
      if (!cityLocked && !d.city) missing.push('city');
      if (!d.area) missing.push('main area');
      if (!d.sub_area) missing.push('sub-area or road');
      if (!editing && !d.met_with) missing.push('who you met (Owner, Manager or Staff)');
      if (!editing && demoMissing(d)) missing.push('whether you gave a demo');
      if (!PHONES.some((k) => d[k])) missing.push('at least one phone number');
      const stageIssue = stageProblem(d);
      if (stageIssue) missing.push(stageIssue);
      if (!editing) {
        if (!d.comment) missing.push('what they said');
        if (TEMP_STAGES.includes(d.status) && !d.said) missing.push('whether they are Ready to buy, Interested, Still deciding, Maybe later or Not interested');
        const problem = followupProblem(d, d.status);
        if (problem) missing.push(problem);
      }
      if (missing.length) return showError(form, new Error(`Please add ${missing.join(', ')}.`));
      const late = editing ? null : windowProblem(d.next_followup_date, after());
      if (late) return showError(form, new Error(late));

      // The person met fills their own role's name and number.
      if (!editing && d.met_with) {
        d[`${d.met_with}_name`] = d.met_name || d[`${d.met_with}_name`] || '';
        d[`${d.met_with}_mobile`] = d.met_mobile || d[`${d.met_with}_mobile`] || '';
      }
      const lead = {
        business_name: d.business_name,
        business_type: d.type_choice === 'Other' ? d.type_other : d.type_choice,
        outlets: d.outlets ? Number(d.outlets) : null,
        area: d.area,
        sub_area: d.sub_area,
        address: d.address,
        latitude: d.latitude || null,
        longitude: d.longitude || null,
        owner_name: d.owner_name, owner_mobile: d.owner_mobile,
        manager_name: d.manager_name, manager_mobile: d.manager_mobile,
        staff_name: d.staff_name, staff_mobile: d.staff_mobile,
        business_mobile: d.business_mobile,
        status: d.status,
      };
      if (!cityLocked) lead.city = d.city;
      if (editing) Object.assign(lead, readStageExtras(d));
      const btn = qs('button[type="submit"]', form);
      btn.disabled = true;
      try {
        if (editing) {
          await api('PATCH', `/leads/${id}`, lead);
          state.meta = await api('GET', '/meta');
          toast('Changes saved');
          go(`/leads/${id}`, { replace: true });
        } else {
          if (d.owner_id) lead.owner_id = Number(d.owner_id);
          lead.visit = {
            kind: d.kind,
            demo: d.demo || null,
            ...(isAdmin() && d.visit_date ? { date: d.visit_date } : {}),
            met_with: d.met_with,
            met_name: d[`${d.met_with}_name`] || null,
            comment: d.comment,
            status: d.status,
            interest: after().interest,
            latitude: d.latitude || null,
            longitude: d.longitude || null,
            ...readStageExtras(d),
            ...readFollowup(d),
          };
          const r = await api('POST', '/leads', lead, { queue: { label: 'New lead', detail: d.comment, lead_name: lead.business_name } });
          clearDraft();
          if (r.queued) {
            toast('New lead saved on this phone. It will be sent when you have signal.');
            go('/', { replace: true });
            return;
          }
          state.meta = await api('GET', '/meta');
          toast('Lead saved');
          go(`/leads/${r.lead.id}`, { replace: true });
        }
      } catch (err) {
        showError(form, err);
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Log a visit / call
  // ------------------------------------------------------------------
  async function viewLog(params, id) {
    const token = state.navToken;
    loading('Log visit or call', 'leads');
    const { lead: l, interactions = [] } = await api('GET', `/leads/${id}`);
    if (token !== state.navToken) return;
    const kind = params.get('kind') === 'call' ? 'call' : 'visit';
    // Most often it's the same person as last time.
    const lastMet = interactions.find((i) => i.met_with) || null;
    const metWith = lastMet ? lastMet.met_with : ['owner', 'manager', 'staff'].find((r) => l[`${r}_name`] || l[`${r}_mobile`]) || '';
    // The name comes from the lead; they typed it when they added the lead.
    const nameFor = (role) => (role ? l[`${role}_name`] || '' : '');
    const phoneFor = (role) => (role ? l[`${role}_mobile`] || '' : '');
    // What we know so far, so they don't have to open the lead first.
    const last = interactions.find((i) => i.kind !== 'note') || null;
    const lastComment = last ? last.comment : l.last_comment || '';
    const who = lastMet ? lastMet.met_name || nameFor(lastMet.met_with) : '';
    const whoRole = lastMet ? lastMet.met_with : metWith;
    const contact = who || nameFor(whoRole)
      ? { name: who || nameFor(whoRole), role: whoRole, phone: phoneFor(whoRole) }
      : primaryContact(l) && { name: primaryContact(l).name, role: null, phone: primaryContact(l).phone };
    // Demo already given: not asked again.
    const demo = demoGiven(interactions);
    const fu = DONE.includes(l.status) ? null : l.next_followup_date;
    const fuKind = nextKind(l.next_followup_type, l.status);
    const fuNote = l.next_followup_note && l.next_followup_note.toLowerCase() !== fuKind.toLowerCase() ? l.next_followup_note : '';
    const fuWhat = fu ? `${fuKind.toLowerCase()}${l.next_followup_time ? ` at ${fmtTime(l.next_followup_time)}` : ''}${fuNote ? `: ${fuNote}` : ''}` : '';
    const fuLine = !fu
      ? ''
      : fu < today()
        ? html`<div class="recap-due is-late"><strong>Follow-up was due ${fmtShort(fu)}</strong> (${relDay(fu)}): ${fuWhat}.</div>`
        : fu === today()
          ? html`<div class="recap-due is-today"><strong>Follow-up due today</strong>: ${fuWhat}.</div>`
          : html`<div class="recap-due"><strong>Next follow-up ${fmtShort(fu)}</strong>: ${fuWhat}.</div>`;
    const recap = html`<section class="recap" aria-label="So far">
        <div class="recap-head">${last
          ? html`<strong>Last ${last.kind === 'call' ? 'call' : 'visit'}</strong> ${fmtShort(last.date)} (${agoDay(last.date)})${last.user_name && (isAdmin() || last.user_id !== state.user.id) ? `, by ${last.user_name}` : ''}`
          : html`<strong>No visit or call yet</strong>`}</div>
        ${contact ? html`<div class="recap-who">${contact.name}${contact.role ? ` (${LABEL.met[contact.role].toLowerCase()})` : ''}${contact.phone ? html`, <a href="${telHref(contact.phone)}">${fmtPhone(contact.phone)}</a>` : ''}</div>` : ''}
        ${lastComment ? html`<p class="recap-said">${lastComment}</p>` : ''}
        ${demo ? html`<div class="recap-demo">Demo given ${fmtShort(demo.date)}.</div>` : ''}
        ${fuLine}
        ${fu && fu <= today() ? html`<span class="due-links"><a href="#/leads/${l.id}">See the lead</a><a href="#/leads/${l.id}?reschedule=1">Not done yet? Change the date</a></span>` : ''}
      </section>`;

    shell({
      title: l.business_name,
      back: `/leads/${id}`,
      tab: 'leads',
      body: html`
        <form class="form" id="log-form" novalidate>
          ${recap}
          <fieldset class="fieldset">
            <legend>What happened</legend>
            <div class="field"><span class="label">How did you meet them?</span>${seg('kind', [['visit', 'Visited the shop'], ['call', 'Phone call']], kind)}</div>
            <div class="field date-pick">
              <span class="label">Date</span>
              <span class="date-now" data-date-now>Today, ${fmtShort(today())} <button type="button" class="linkish" data-date-change>Change</button></span>
              <input class="input" type="date" name="date" aria-label="Date" min="${addDays(today(), -EARLIEST_DAYS)}" max="${today()}" value="${today()}" hidden>
            </div>
            <p class="warn-box older-note" hidden>Older than the last visit or call (${l.last_contact_date ? fmtLong(l.last_contact_date) : ''}). It goes into the history on its date. The stage and the next follow-up stay as they are.</p>
            <div class="field"><span class="label" data-met-label>${kind === 'call' ? 'Whom you called' : 'Person you met'}</span>${seg('met_with', MET_OPTIONS, metWith)}
              <span class="small muted met-who" data-met-who></span></div>
            ${field('What did they say?', html`<textarea class="input" name="comment" maxlength="2000" required></textarea>`, { required: true })}
            ${demo ? '' : html`<div class="field"><span class="label">Demo <span class="muted">(if you gave one)</span></span>${seg('demo', DEMO_OPTIONS, '')}</div>`}
            ${saidBlock(l.status === 'not_interested' ? 'no' : '')}
            <div data-now-only>
              ${stageSeg(STAGES, stageKey(l.status))}
              ${stageExtras(l)}
            </div>
            <div data-geo-wrap>${geoBlock()}</div>
          </fieldset>
          <div data-now-only>${followupBlock({
            next_followup_type: kind,
            // At Setup, the setup date stays unless they change it.
            ...(l.status === 'converted' && l.next_followup_date >= today() ? { next_followup_date: l.next_followup_date, next_followup_time: l.next_followup_time } : {}),
          })}</div>
          <div class="form-actions"><button class="btn" type="submit">Save</button></div>
        </form>`,
    });

    const form = qs('#log-form');
    bindGeo(form);
    const after = bindSaid(form);
    bindFollowup(form, {
      context: () => ({ status: form.elements.status.value, lead: after(), demoDone: !!demo || (form.elements.demo && form.elements.demo.value === 'done') }),
    });
    bindStageExtras(form, l.quote_amount || null);
    // Setup done and now Converted: the setup date is not a follow-up, so it is cleared.
    on('input[name="status"]', 'change', (e) => {
      const fuDate = form.elements.next_followup_date;
      if (e.target.value === 'onboarded' && l.status === 'converted' && fuDate.value && fuDate.value === l.next_followup_date) {
        const none = qs('input[name="fu_quick"][value="none"]', form);
        none.checked = true;
        none.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const clearDraft = draftKeep(form, `log-${id}`);
    // Who that is, from the lead. No name saved: the history shows the role.
    const metWho = qs('[data-met-who]', form);
    const syncWho = () => {
      const role = form.elements.met_with.value;
      const nm = nameFor(role);
      metWho.textContent = !role ? '' : nm || `No ${LABEL.met[role].toLowerCase()} name saved on this lead.`;
    };
    on('input[name="met_with"]', 'change', syncWho);
    syncWho();
    // The date is today unless they change it.
    const dateIn = form.elements.date;
    const showDate = () => { qs('[data-date-now]', form).hidden = true; dateIn.hidden = false; };
    on('[data-date-change]', 'click', () => { showDate(); dateIn.focus(); try { if (dateIn.showPicker) dateIn.showPicker(); } catch { /* not allowed here */ } });
    // Filling in an old record: dated before the last visit, it changes neither stage nor follow-up,
    // and where the phone is now says nothing about it.
    const isOlder = () => !!(l.last_contact_date && form.elements.date.value && form.elements.date.value < l.last_contact_date);
    const geoWrap = qs('[data-geo-wrap]');
    const metLabel = qs('[data-met-label]', form);
    const syncKind = () => {
      geoWrap.hidden = form.elements.kind.value !== 'visit' || isOlder();
      metLabel.textContent = form.elements.kind.value === 'call' ? 'Whom you called' : 'Person you met';
    };
    on('input[name="kind"]', 'change', syncKind);
    syncKind();
    const syncDate = () => {
      const older = isOlder();
      qs('.older-note', form).hidden = !older;
      qsa('[data-now-only]', form).forEach((x) => { x.hidden = older; });
      syncKind();
    };
    on('input[name="date"]', 'change', syncDate);
    on('input[name="date"]', 'input', syncDate);
    form.addEventListener('change', () => { if (dateIn.value !== today()) showDate(); });
    if (dateIn.value !== today()) showDate();
    syncDate();

    // Repeat the price in history only when it changes or the stage moves to a priced one.
    const logExtras = (d) => {
      const x = readStageExtras(d);
      if (x.quote_amount && x.quote_amount === l.quote_amount && d.status === l.status) delete x.quote_amount;
      return x;
    };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = formData(form);
      const older = isOlder();
      if (!d.comment) return showError(form, new Error('Write what they said.'));
      if (d.date && d.date < addDays(today(), -EARLIEST_DAYS)) return showError(form, new Error('That date is more than 3 years ago. Check the year.'));
      if (!older && TEMP_STAGES.includes(d.status) && !d.said) {
        return showError(form, new Error('Tap what they are: Ready to buy, Interested, Still deciding, Maybe later or Not interested.'));
      }
      const stageIssue = older ? null : stageProblem(d);
      if (stageIssue) return showError(form, new Error(`Please add ${stageIssue}.`));
      const problem = older ? null : followupProblem(d, d.status);
      if (problem) return showError(form, new Error(`Please add ${problem}.`));
      const late = older ? null : windowProblem(d.next_followup_date, after());
      if (late) return showError(form, new Error(late));
      const btn = qs('button[type="submit"]', form);
      btn.disabled = true;
      try {
        const r = await api('POST', `/leads/${id}/interactions`, {
          kind: d.kind,
          date: d.date,
          met_with: d.met_with || null,
          met_name: nameFor(d.met_with) || null,
          demo: d.demo || null,
          comment: d.comment,
          // An old record keeps the answer for history; it doesn't change the lead.
          interest: older ? (d.said && d.said !== 'no' ? d.said : null) : after().interest,
          latitude: d.kind === 'visit' && !older ? d.latitude || null : null,
          longitude: d.kind === 'visit' && !older ? d.longitude || null : null,
          ...(older ? {} : { status: d.status, ...logExtras(d), ...readFollowup(d) }),
        }, { queue: { label: d.kind === 'call' ? 'Call' : 'Visit', detail: d.comment, lead_id: l.id, lead_name: l.business_name } });
        clearDraft();
        toast(r.queued ? `${d.kind === 'call' ? 'Call' : 'Visit'} saved on this phone. It will be sent when you have signal.` : d.kind === 'call' ? 'Call saved' : 'Visit saved');
        go(`/leads/${id}`, { replace: true });
      } catch (err) {
        showError(form, err);
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Plan: follow-ups by day
  // ------------------------------------------------------------------
  async function viewPlan(params) {
    const token = state.navToken;
    const t = today();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(params.get('from') || '') ? params.get('from') : t;
    const selected = params.get('day') || '';
    loading('Plan', 'plan');
    const d = await api('GET', `/plan?from=${from}&days=14&${ownerQuery()}`);
    if (token !== state.navToken) return;

    const days = selected ? d.days.filter((x) => x.date === selected) : d.days;
    const withItems = days.filter((x) => x.items.length);
    const total = d.days.reduce((s, x) => s + x.items.length, 0);
    const link = (p) => '#/plan?' + new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString();

    shell({
      title: 'Plan',
      action: ownerPicker(),
      tab: 'plan',
      body: html`
        <div class="strip-nav">
          ${from > t ? html`<a href="${link({ from: addDays(from, -14) < t ? '' : addDays(from, -14) })}">Earlier</a>` : html`<span></span>`}
          <span class="small muted">${fmtShort(d.from)} to ${fmtShort(d.to)}</span>
          <a href="${link({ from: addDays(from, 14) })}">Later</a>
        </div>
        <div class="strip" role="group" aria-label="Pick a day">
          ${d.days.map((x) => {
            const dt = asDate(x.date);
            return html`<a class="strip-day ${x.items.length ? 'has' : ''} ${x.date === t ? 'is-today' : ''}" href="${link({ from: from === t ? '' : from, day: selected === x.date ? '' : x.date })}" aria-pressed="${selected === x.date}">
              <span class="dow">${x.date === t ? 'Today' : dt.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' })}</span>
              <span class="d">${dt.getUTCDate()}</span>
              <span class="n">${x.items.length || ''}</span>
            </a>`;
          })}
        </div>
        ${!selected && d.overdue.length ? html`<h2 class="section-head is-late"><span>Overdue</span><span class="count">${d.overdue.length}</span></h2>${ledger(d.overdue, { update: true })}` : ''}
        ${withItems.length
          ? withItems.map((x) => html`<h2 class="section-head ${x.date === t ? 'is-today' : ''}"><span>${dayLabel(x.date)}</span><span class="count">${x.items.length}</span></h2>${ledger(x.items)}`)
          : html`<p class="empty">${selected ? `Nothing planned for ${fmtLong(selected)}.` : total ? '' : 'No follow-ups in these two weeks.'}</p>`}
        ${selected ? html`<div class="more-btn"><a class="btn secondary" href="${link({ from: from === t ? '' : from })}">Show all days</a></div>` : ''}`,
    });
    bindOwnerPicker(() => viewPlan(params));
  }

  // ------------------------------------------------------------------
  // Team (admin)
  // ------------------------------------------------------------------
  async function viewTeam(notice) {
    if (!isAdmin()) return go('/', { replace: true });
    const token = state.navToken;
    loading('Team', 'team');
    // Today's numbers per person come with Home's data, for the whole team.
    const [{ users }, dash] = await Promise.all([api('GET', '/users'), api('GET', '/dashboard').catch(() => null)]);
    if (token !== state.navToken) return;
    const today_ = dash && dash.team ? html`<h2 class="section-head"><span>Team today</span><a href="#/reports">Reports</a></h2>
      <div class="table-wrap"><table class="team-table">
        <thead><tr><th scope="col">Name</th><th scope="col">Visits</th><th scope="col">Calls</th><th scope="col">New</th><th scope="col">Due</th><th scope="col">Overdue</th></tr></thead>
        <tbody>${dash.team.map((t) => html`<tr>
          <td><button class="linkish" type="button" data-owner="${t.id}">${t.name}</button></td>
          <td class="num">${t.visits_today}</td><td class="num">${t.calls_today}</td><td class="num">${t.new_today}</td>
          <td class="num">${t.due_today}</td><td class="num ${t.overdue ? 'late' : ''}">${t.overdue}</td>
        </tr>`)}</tbody>
      </table></div>
      <p class="pad small muted">Tap a name to see Home as they see it.</p>` : '';
    const active = users.filter((u) => u.active);
    const genPw = () => {
      const a = new Uint8Array(10);
      crypto.getRandomValues(a);
      return 'rite-' + [...a].map((b) => (b % 32).toString(32)).join('');
    };
    // Same rule as the server: no 111111, 123456, 121212, 123123 or end of the mobile.
    const weakPin = (d, mobile) => {
      if (/^(\d)\1{5}$/.test(d)) return true;
      const steps = [...d].slice(1).map((c, i) => Number(c) - Number(d[i]));
      if (steps.every((x) => x === 1) || steps.every((x) => x === -1)) return true;
      if (d.slice(0, 2).repeat(3) === d || d.slice(0, 3).repeat(2) === d) return true;
      return String(mobile || '').replace(/\D/g, '').endsWith(d);
    };
    const genPin = (mobile) => {
      for (;;) {
        const a = new Uint32Array(1);
        crypto.getRandomValues(a);
        const pin = String(a[0] % 1e6).padStart(6, '0');
        if (!weakPin(pin, mobile)) return pin;
      }
    };
    // Login details for a salesperson, with a button to send them on WhatsApp.
    const pinNotice = (lead, user, pin) => {
      const site = /^https?:/.test(location.protocol) && location.origin !== 'null' ? `Open ${location.origin} on your phone.\n` : '';
      const msg = `Rite CRM login\n${site}Mobile number: ${fmtPhone(user.mobile)}\nPIN: ${pin}\nYou can change the PIN from the Me page.`;
      return html`${lead} Login: mobile ${fmtPhone(user.mobile)}, PIN <strong class="pin-show">${pin}</strong>.
        <a class="btn small secondary wa-send" href="${waHref(user.mobile)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${I.chat('icon sm')} Send on WhatsApp</a>`;
    };

    shell({
      title: 'Team',
      tab: 'team',
      action: html`<a class="topbar-action" href="#/me">My account</a>`,
      body: html`
        ${notice ? html`<div class="ok-box pad" role="status">${notice}</div>` : ''}
        ${today_}
        <h2 class="section-head"><span>People</span><span class="count">${active.length} active</span></h2>
        <ul class="menu">
          ${users.map((u) => html`<li>
            <details class="user-details">
              <summary class="menu-row"><span class="who"><strong>${u.name}${u.id === state.user.id ? ' (you)' : ''}</strong>
                <span class="sub">${u.city ? `${u.city}, ` : ''}${u.role === 'admin' ? `username ${u.username}` : fmtPhone(u.mobile) || 'no mobile'}, ${plural(u.lead_count, 'lead')}</span></span>
                ${u.role === 'sales' && !u.city ? html`<span class="tag off">No city</span>` : ''}
                ${u.role === 'sales' && u.active && !u.has_pin ? html`<span class="tag off">No PIN</span>` : ''}
                ${u.pin_locked ? html`<span class="tag late">${u.role === 'admin' ? 'PIN locked' : 'Locked'}</span>` : ''}
                ${u.role === 'admin' ? html`<span class="tag">Admin</span>` : ''}${u.active ? '' : html`<span class="tag off">Inactive</span>`}
              </summary>
              <div class="menu-body">
              <form class="field" data-name-for="${u.id}">
                <span class="label">${u.id === state.user.id ? 'Your name' : 'Name'}</span>
                <div class="row-2"><input class="input" name="name" maxlength="100" autocomplete="off" value="${u.name}"><button class="btn secondary" type="submit">Save name</button></div>
                <span class="hint">${u.id === state.user.id ? 'Shown to your team and in the history instead of a username.' : 'Shown on their leads, in the history and in Reports.'}</span>
              </form>
              <form class="field" data-city-for="${u.id}">
                <span class="label">City${u.role === 'admin' ? ' (optional for admins)' : ''}</span>
                <div class="row-2">${citySelect(u.city || '')}<button class="btn secondary" type="submit">Save city</button></div>
                <span class="hint">Their new leads go under this city. Leads they already added keep their old city.</span>
              </form>
              <form class="field" data-mobile-for="${u.id}">
                <span class="label">Mobile number${u.role === 'admin' ? ' (optional for admins)' : ''}</span>
                <div class="row-2"><input class="input" type="tel" name="mobile" maxlength="20" autocomplete="off" value="${u.mobile ? fmtPhone(u.mobile) : ''}"><button class="btn secondary" type="submit">Save mobile</button></div>
                ${u.role === 'sales' ? html`<span class="hint">They log in with this number. Change it when they change phones.</span>`
                  : u.has_pin ? html`<span class="hint">${u.id === state.user.id ? 'You log' : 'They log'} in with this number and ${u.id === state.user.id ? 'your' : 'their'} own PIN. A new number turns PIN login off until it is set up again from My account.</span>`
                  : html`<span class="hint">An admin can add PIN login for themselves from My account.</span>`}
              </form>
              ${u.id === state.user.id ? html`<p class="small muted">Change your own password, or your mobile and PIN login, from <a href="#/me">My account</a>.</p>` : html`
              ${u.role === 'sales' ? html`<form class="field" data-reset-pin="${u.id}">
                <span class="label">New PIN for ${u.name}</span>
                <div class="row-2"><input class="input pin-input" name="pin" inputmode="numeric" maxlength="6" value="${genPin(u.mobile)}" autocomplete="off"><button class="btn secondary" type="submit">${u.has_pin ? 'Reset PIN' : 'Set PIN'}</button></div>
                <span class="hint">${u.pin_locked ? 'Locked after too many wrong PINs. A new PIN unlocks it. ' : ''}They'll be signed out and need this PIN to log in.</span>
              </form>` : html`<form class="field" data-reset="${u.id}">
                <span class="label">New password for ${u.name}</span>
                <div class="row-2"><input class="input" name="password" minlength="12" value="${genPw()}" autocomplete="off"><button class="btn secondary" type="submit">Reset password</button></div>
                <span class="hint">They'll be signed out and need this password to log in.</span>
              </form>`}
              ${u.lead_count ? html`<form class="field" data-move="${u.id}">
                <span class="label">Move all ${plural(u.lead_count, 'lead')} to</span>
                <div class="row-2"><select class="input" name="to">${active.filter((x) => x.id !== u.id).map((x) => html`<option value="${x.id}">${x.name}</option>`)}</select><button class="btn secondary" type="submit">Move leads</button></div>
              </form>` : ''}
              <div class="field btn-row">
                <button class="btn ${u.active ? 'danger' : 'secondary'}" type="button" data-toggle="${u.id}" data-active="${u.active ? '1' : ''}">${u.active ? 'Deactivate' : 'Activate'}</button>
                <button class="btn secondary" type="button" data-role="${u.id}" data-is-admin="${u.role === 'admin' ? '1' : ''}" data-has-city="${u.city ? '1' : ''}" data-mobile="${u.mobile || ''}" data-name="${u.name}" data-username="${u.username}">${u.role === 'admin' ? 'Make salesperson' : 'Make admin'}</button>
              </div>
              ${u.active ? html`<span class="hint">Deactivating signs them out at once. Their leads stay; move them to someone else.</span>` : ''}`}
              </div>
            </details>
          </li>`)}
          <li><details class="add-person" ${new Raw(users.length <= 1 ? 'open' : '')}><summary class="menu-row is-add"><span class="who"><strong>Add a salesperson</strong></span></summary><div class="menu-body">
          <form id="add-user" novalidate>
            ${field('Full name', html`<input class="input" name="name" required maxlength="100" autocomplete="off">`, { required: true })}
            <div class="field"><span class="label">Access</span>${seg('role', [['sales', 'Salesperson: sees only their own leads'], ['admin', 'Admin: sees everyone']], 'sales')}</div>
            ${field('Mobile number', html`<input class="input input-mid" type="tel" name="mobile" maxlength="20" autocomplete="off" placeholder="98765 43210">`, { required: true, hint: 'They log in with this number. It must be theirs alone.' })}
            <div data-for-role="sales">
              ${field('City they work in', citySelect(''), { required: true, hint: 'Every lead they add goes under this city. They only type the area. Cities come from the list below.' })}
              ${field('PIN', html`<input class="input input-short pin-input" name="pin" inputmode="numeric" maxlength="6" value="${genPin()}" autocomplete="off">`, { required: true, hint: '6 digits. You can send it to them on WhatsApp after adding. They can change it from the Me page.' })}
            </div>
            <div data-for-role="admin" hidden>
              ${field('Username', html`<input class="input" name="username" maxlength="40" autocapitalize="none" autocomplete="off" placeholder="e.g. suresh">`, { required: true })}
              ${field('Password', html`<input class="input" name="password" minlength="12" value="${genPw()}" autocomplete="off">`, { required: true, hint: 'Admins log in with username and password, because they can see every lead. Share it with them; they can change it, and add their own mobile and PIN login, from My account.' })}
            </div>
            <div class="field"><button class="btn" type="submit">Add person</button></div>
          </form>
          </div></details></li>
        </ul>
        <h2 class="section-head"><span>Settings and tools</span></h2>
        <ul class="menu">
          <li><details id="cities-panel" ${new Raw((state.meta.cities || []).length ? '' : 'open')}><summary class="menu-row"><span class="who"><strong>Cities</strong><span class="sub">${(state.meta.cities || []).join(', ') || 'None yet'}</span></span><span class="count">${(state.meta.cities || []).length}</span></summary><div class="menu-body">
            <p class="small">The cities your team works in. Salespeople never type a city: their leads go under the city you give them. Anywhere a city is chosen, it comes from this list.</p>
            ${(state.meta.cities || []).length ? html`<ul class="city-list">${state.meta.cities.map((c) => html`<li><span>${c}</span><button class="linkish" type="button" data-del-city="${c}">Remove</button></li>`)}</ul>` : html`<p class="small muted">No cities yet.</p>`}
            <form id="add-city" class="field" novalidate>
              <span class="label">Add a city</span>
              <div class="row-2"><input class="input" name="city_name" maxlength="80" autocomplete="off" placeholder="e.g. Mumbai"><button class="btn secondary" type="submit">Add city</button></div>
            </form>
          </div></details></li>
          <li><a class="menu-row is-link" href="#/reports"><span class="who"><strong>Reports</strong><span class="sub">Visits, calls, wins and follow-ups by person</span></span></a></li>
          <li><a class="menu-row is-link" href="#/import"><span class="who"><strong>Import from Excel</strong><span class="sub">Add many leads from a sheet</span></span></a></li>
          <li><a class="menu-row is-link" href="#/activity"><span class="who"><strong>Activity log</strong><span class="sub">Who changed what, and when</span></span></a></li>
          <li><a class="menu-row is-link" href="#/deleted"><span class="who"><strong>Deleted leads</strong><span class="sub">Bring back a lead deleted by mistake</span></span></a></li>
          <li><a class="menu-row is-link" href="#/backups"><span class="who"><strong>Backups</strong><span class="sub">A copy of all the data, made every night</span></span></a></li>
        </ul>`,
    });

    const refreshMeta = async () => { state.meta = await api('GET', '/meta'); };
    const saveCityList = async (list, done) => {
      try {
        await api('PUT', '/cities', { cities: list });
        await refreshMeta();
        toast(done);
        await viewTeam();
        const panel = qs('#cities-panel');
        if (panel) panel.open = true;
      } catch (err) { toast(err.message); }
    };
    on('[data-owner]', 'click', (e) => {
      localStorage.setItem('rite.owner', e.currentTarget.dataset.owner);
      go('/');
    });
    on('[data-del-city]', 'click', (e) => {
      const c = e.currentTarget.dataset.delCity;
      if (!confirm(`Take ${c} off the city list? Leads already in ${c} keep it.`)) return;
      saveCityList(state.meta.cities.filter((x) => x !== c), `${c} taken off the list`);
    });
    on('#add-city', 'submit', (e) => {
      e.preventDefault();
      const v = e.target.elements.city_name.value.trim();
      if (!v) return toast('Type the city name.');
      if (state.meta.cities.some((x) => x.toLowerCase() === v.toLowerCase())) return toast(`${v} is already on the list.`);
      saveCityList([...state.meta.cities, v], `${v} added`);
    });

    const addForm = qs('#add-user');
    if (addForm) {
      const showRole = () => {
        const role = (qs('[name=role]:checked', addForm) || {}).value || 'sales';
        qsa('[data-for-role]', addForm).forEach((el) => { el.hidden = el.dataset.forRole !== role; });
        const hint = qs('[name=mobile]', addForm).closest('.field').querySelector('.hint');
        if (hint) hint.textContent = role === 'admin' ? 'Optional for admins.' : 'They log in with this number. It must be theirs alone.';
      };
      addForm.addEventListener('change', showRole);
      showRole();
    }
    on('#add-user', 'submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const d = formData(form);
      const asAdmin = d.role === 'admin';
      const missing = [];
      if (!d.name) missing.push('their name');
      if (!asAdmin && !d.mobile) missing.push('their mobile number');
      if (!asAdmin && !d.city) missing.push('the city they work in');
      if (!asAdmin && !/^\d{6}$/.test(d.pin || '')) missing.push('a 6-digit PIN');
      if (asAdmin && (!d.username || !d.password)) missing.push('a username and password');
      if (missing.length) return showError(form, new Error(`Please add ${missing.join(', ')}.`));
      const body = asAdmin
        ? { name: d.name, role: 'admin', username: d.username, password: d.password, mobile: d.mobile, city: d.city }
        : { name: d.name, role: 'sales', mobile: d.mobile, city: d.city, pin: d.pin };
      try {
        const { user } = await api('POST', '/users', body);
        await refreshMeta();
        viewTeam(asAdmin
          ? `${user.name} added as admin. Login: username ${user.username}, password ${d.password}.`
          : pinNotice(`${user.name} added for ${user.city}.`, user, d.pin));
      } catch (err) { showError(form, err); }
    });
    on('[data-name-for]', 'submit', async (e) => {
      e.preventDefault();
      const name = e.target.elements.name.value.trim();
      if (!name) return toast('Type the name.');
      try {
        const r = await api('PATCH', `/users/${e.target.dataset.nameFor}`, { name });
        if (r.user.id === state.user.id) state.user.name = r.user.name;
        await refreshMeta();
        toast(`Name saved: ${r.user.name}`);
        viewTeam();
      } catch (err) { toast(err.message); }
    });
    on('[data-mobile-for]', 'submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('PATCH', `/users/${e.target.dataset.mobileFor}`, { mobile: e.target.elements.mobile.value.trim() });
        toast(r.user.mobile ? `Mobile set to ${fmtPhone(r.user.mobile)}` : 'Mobile cleared');
        viewTeam();
      } catch (err) { toast(err.message); }
    });
    on('[data-reset-pin]', 'submit', async (e) => {
      e.preventDefault();
      const pin = e.target.elements.pin.value.trim();
      if (!/^\d{6}$/.test(pin)) return toast('The PIN must be exactly 6 digits.');
      try {
        const { user } = await api('PATCH', `/users/${e.target.dataset.resetPin}`, { pin });
        viewTeam(pinNotice(`New PIN set for ${user.name}.`, user, pin));
      } catch (err) { toast(err.message); }
    });
    on('[data-city-for]', 'submit', async (e) => {
      e.preventDefault();
      const city = e.target.elements.city.value.trim();
      try {
        const r = await api('PATCH', `/users/${e.target.dataset.cityFor}`, { city });
        await refreshMeta();
        if (r.user.id === state.user.id) state.user.city = r.user.city;
        toast(r.user.city ? `City set to ${r.user.city}` : 'City cleared');
        viewTeam();
      } catch (err) { toast(err.message); }
    });
    on('[data-reset]', 'submit', async (e) => {
      e.preventDefault();
      const pw = e.target.elements.password.value.trim();
      try {
        await api('PATCH', `/users/${e.target.dataset.reset}`, { password: pw });
        toast(`Password reset to ${pw}`);
      } catch (err) { toast(err.message); }
    });
    on('[data-move]', 'submit', async (e) => {
      e.preventDefault();
      const to = e.target.elements.to;
      if (!to.value) return;
      if (!confirm(`Move all leads to ${to.options[to.selectedIndex].text}?`)) return;
      try {
        const r = await api('POST', `/users/${e.target.dataset.move}/reassign`, { to_user_id: Number(to.value) });
        toast(`${plural(r.moved, 'lead')} moved`);
        viewTeam();
      } catch (err) { toast(err.message); }
    });
    on('[data-toggle]', 'click', async (e) => {
      const b = e.currentTarget;
      const activate = !b.dataset.active;
      if (!activate && !confirm('Deactivate this person? They will be signed out immediately.')) return;
      try {
        await api('PATCH', `/users/${b.dataset.toggle}`, { active: activate });
        await refreshMeta();
        toast(activate ? 'Activated' : 'Deactivated');
        viewTeam();
      } catch (err) { toast(err.message); }
    });
    // An admin logs in with a password and a salesperson with a PIN, so a new one is set with the change.
    on('[data-role]', 'click', async (e) => {
      const b = e.currentTarget;
      const toAdmin = !b.dataset.isAdmin;
      if (!toAdmin && !b.dataset.hasCity) return toast('Set their city first, then make them a salesperson.');
      if (!toAdmin && !b.dataset.mobile) return toast('Add their mobile number first, then make them a salesperson.');
      if (toAdmin && !confirm(`Make ${b.dataset.name} an admin? Admins can see every lead and manage the team. They will log in with a username and a new password instead of their PIN.`)) return;
      const secret = toAdmin ? { password: genPw() } : { pin: genPin(b.dataset.mobile) };
      try {
        const { user } = await api('PATCH', `/users/${b.dataset.role}`, { role: toAdmin ? 'admin' : 'sales', ...secret });
        await refreshMeta();
        viewTeam(toAdmin
          ? `${user.name} is now an admin. Login: username ${user.username}, password ${secret.password}.`
          : pinNotice(`${user.name} is now a salesperson.`, user, secret.pin));
      } catch (err) { toast(err.message); }
    });
  }

  // ------------------------------------------------------------------
  // Me
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  // Reminders on the phone (push notifications)
  // ------------------------------------------------------------------
  function pushSupport() {
    if (window.RITE_PREVIEW) return 'preview';
    let sw = null;
    try { sw = navigator.serviceWorker; } catch { /* sandboxed frame */ }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    if (!window.isSecureContext || !sw) return 'no-https';
    // iPhone shows reminders only for the app added to the home screen (iOS 16.4 and later).
    if (!('PushManager' in window) || !('Notification' in window)) return ios && !standalone ? 'ios-home' : 'unsupported';
    return 'ok';
  }
  async function pushReg() {
    const wait = new Promise((resolve, reject) => setTimeout(() => reject(new Error('The app is still installing on this phone. Try again in a minute.')), 8000));
    const reg = await Promise.race([navigator.serviceWorker.ready, wait]);
    return { reg, sub: await reg.pushManager.getSubscription() };
  }
  const bytesB64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function pushOn() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      throw new Error(perm === 'denied'
        ? 'Notifications are blocked for Rite CRM on this phone. Allow them in the phone settings, then try again.'
        : 'Tap Allow when the phone asks, to get reminders.');
    }
    const { key } = await api('GET', '/push/key');
    let { reg, sub } = await pushReg();
    // A subscription made for another server key can't receive this server's reminders.
    if (sub && sub.options.applicationServerKey && bytesB64u(sub.options.applicationServerKey) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(key) });
      } catch (err) {
        throw new Error(`This browser couldn't turn on reminders (${err.message}). On Android use Chrome; on iPhone use the app on your home screen.`);
      }
    }
    await api('POST', '/push/subscribe', sub.toJSON());
  }
  async function pushOff({ server = true } = {}) {
    const { sub } = await pushReg();
    if (!sub) return;
    if (server) await api('POST', '/push/unsubscribe', { endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  // On start: keep the server's record of this phone up to date (and with whoever is logged in now).
  async function pushRelink() {
    if (pushSupport() !== 'ok' || Notification.permission !== 'granted' || net.offline) return;
    try {
      const { sub } = await pushReg();
      if (sub) await api('POST', '/push/subscribe', sub.toJSON());
    } catch { /* tried again next start */ }
  }

  async function renderPushBox() {
    const box = qs('#push-box');
    if (!box) return;
    const support = pushSupport();
    const say = (body) => { box.innerHTML = toHtml(body); };
    if (support === 'preview') return say(html`<p class="small muted">Reminders work in the app on your phone, not in this preview.</p>`);
    if (support === 'ios-home') {
      return say(html`<p class="small">On iPhone, reminders work only in the app on your home screen. In Safari tap the Share button, then "Add to Home Screen", open Rite CRM from the home screen, and come back here. Needs iOS 16.4 or later.</p>`);
    }
    if (support !== 'ok') {
      return say(html`<p class="small muted">${support === 'no-https'
        ? 'Reminders need the app opened from its secure (https://) address.'
        : "This browser can't show reminders. On Android use Chrome; on iPhone use the app on your home screen."}</p>`);
    }
    let sub = null;
    try { ({ sub } = await pushReg()); } catch (err) { return say(html`<p class="small muted">${err.message}</p>`); }
    const time = state.pushTime ? fmtTime(state.pushTime) : '9 am';
    const what = `today's follow-ups at ${time}, and a reminder 15 minutes before any follow-up with a time`;
    if (Notification.permission === 'denied') {
      return say(html`<p class="small">Notifications are blocked for Rite CRM on this phone. To get ${what}, allow notifications for this app in the phone's settings, then come back here.</p>`);
    }
    if (sub && Notification.permission === 'granted') {
      say(html`<p class="small"><strong>On for this phone.</strong> You get ${what}, even when the app is closed.</p>
        <div class="btn-row"><button class="btn small secondary" type="button" id="push-test">Send a test</button>
        <button class="btn small secondary" type="button" id="push-off">Turn off</button></div>`);
    } else {
      say(html`<p class="small">Get ${what}, even when the app is closed.</p>
        <div class="btn-row"><button class="btn small" type="button" id="push-on">Turn on reminders</button></div>`);
    }
    const act = (sel, fn) => on(sel, 'click', async (e) => {
      e.currentTarget.disabled = true;
      try { await fn(); } catch (err) { toast(err.message); }
      renderPushBox();
    });
    act('#push-on', async () => { await pushOn(); toast('Reminders are on for this phone'); });
    act('#push-off', async () => { await pushOff(); toast('Reminders are off for this phone'); });
    act('#push-test', async () => {
      let r = await api('POST', '/push/test');
      if (!r.sent) {
        // The push service no longer knows this phone: subscribe afresh and try once more.
        await pushOff({ server: false });
        await pushOn();
        r = await api('POST', '/push/test');
      }
      toast(r.sent ? 'Test sent. It should appear in a few seconds.' : "The test didn't go through. Check this phone has signal, then try again.");
    });
  }

  /*
   * The admin's own quick login. Just after logging in with the password, setting it up the first
   * time needs no password again (the server checks the same); otherwise it asks for it.
   */
  function pinLoginForm(u, askPassword) {
    return html`<form id="pin-login" novalidate>
      ${field('Your mobile number', html`<input class="input input-mid" type="tel" name="mobile" maxlength="20" autocomplete="tel" placeholder="98765 43210" value="${u.mobile ? fmtPhone(u.mobile) : ''}">`, { required: true, hint: 'A number nobody else in the team uses.' })}
      ${field(u.has_pin ? 'New PIN' : 'PIN', html`<input class="input input-short pin-input" type="password" name="pin" inputmode="numeric" maxlength="6" autocomplete="new-password">`, { required: true, hint: '6 digits. Not 123456, 111111, a pattern like 121212, or the end of your mobile number.' })}
      ${field('PIN again', html`<input class="input input-short pin-input" type="password" name="pin2" inputmode="numeric" maxlength="6" autocomplete="new-password">`, { required: true })}
      ${askPassword ? field('Your current password', html`<input class="input" type="password" name="password" autocomplete="current-password">`, { required: true }) : ''}
      <div class="field"><button class="btn" type="submit">${u.has_pin ? 'Save new mobile and PIN' : 'Turn on PIN login'}</button></div>
    </form>`;
  }
  function bindPinLoginForm(done) {
    on('#pin-login', 'submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const d = formData(form);
      if (!d.mobile) return showError(form, new Error('Enter your mobile number.'));
      if (!/^\d{6}$/.test(d.pin || '')) return showError(form, new Error('The PIN is 6 digits.'));
      if (d.pin !== d.pin2) return showError(form, new Error('The two PINs are different. Type the same PIN twice.'));
      if (form.elements.password && !d.password) return showError(form, new Error('Enter your current password.'));
      const btn = qs('button[type="submit"]', form);
      btn.disabled = true;
      try {
        const body = { mobile: d.mobile, pin: d.pin };
        if (form.elements.password) body.password = d.password;
        state.user = (await api('POST', '/me/pin-login', body)).user;
        state.justLoggedIn = false;
        toast(`Done. You can now log in with ${fmtPhone(state.user.mobile)} and your PIN.`);
        done();
      } catch (err) {
        showError(form, err);
        btn.disabled = false;
      }
    });
  }

  // Shown once after the admin logs in with the password, until PIN login is set up.
  function viewQuickLogin() {
    const u = state.user;
    if (!isAdmin() || u.has_pin) return go('/', { replace: true });
    shell({
      title: 'Faster login',
      tab: 'team',
      body: html`
        <div class="lead-head">
          <h2>Log in with your mobile and a PIN</h2>
          <p class="where">Set it once and log in like your team: mobile number and a 6-digit PIN. Your username and password keep working, so a forgotten PIN never locks you out.</p>
        </div>
        <div class="pad">${pinLoginForm(u, !state.justLoggedIn)}</div>
        <div class="detail-actions"><a class="btn secondary" href="#/" id="pin-later">Later</a></div>`,
    });
    bindPinLoginForm(() => go('/', { replace: true }));
    on('#pin-later', 'click', () => { state.justLoggedIn = false; });
  }

  function viewMe() {
    const u = state.user;
    shell({
      title: 'My account',
      tab: isAdmin() ? 'team' : 'me',
      back: isAdmin() ? '/team' : '',
      body: html`
        <div class="lead-head">
          <h2>${u.name}</h2>
          <p class="where">${u.role === 'admin' ? `Username: ${u.username}.${u.mobile ? ` Mobile: ${fmtPhone(u.mobile)}.` : ''}` : `Mobile: ${fmtPhone(u.mobile)}.`}${u.city ? ` City: ${u.city}.` : ''} ${u.role === 'admin' ? 'Admin: you can see every lead.' : 'You see only the leads you added or were given.'}</p>
          ${u.role !== 'admin' && u.city ? html`<p class="small muted">Your city is set by your admin. Ask them if you move to another city.</p>` : ''}
        </div>
        ${isAdmin() ? html`<h2 class="section-head"><span>Download leads</span></h2>
          <p class="pad small muted export-note">${exportScopeText()} The Excel file has two sheets: the leads, and every visit and call. CSV has the leads only, for other software.</p>
          <div class="detail-actions">
            <a class="btn" href="/api/export/leads.xlsx${ownerQuery() ? `?${ownerQuery()}` : ''}" download>Excel file (.xlsx)</a>
            <a class="btn secondary" href="/api/export/leads.csv${ownerQuery() ? `?${ownerQuery()}` : ''}" download>CSV</a>
          </div>
          <div class="detail-actions"><a class="btn secondary" href="#/backups">Backups</a></div>` : html`<h2 class="section-head"><span>My numbers</span></h2>
          <div class="detail-actions"><a class="btn secondary" href="#/reports">My report: visits, calls and wins</a></div>`}
        <h2 class="section-head"><span>Reminders on this phone</span></h2>
        <div class="pad push-box" id="push-box"><p class="small muted">Checking…</p></div>
        ${u.role === 'admin' ? html`<details class="panel" id="name-panel"><summary>Your name: ${u.name}</summary><div class="inner">
          <form id="my-name" novalidate>
            ${field('Name', html`<input class="input" name="name" maxlength="100" autocomplete="name" value="${u.name}">`, { hint: 'Your team sees this name on leads you add, in the history and in Reports.' })}
            <div class="field"><button class="btn" type="submit">Save name</button></div>
          </form>
        </div></details>
        <details class="panel" id="pin-login-panel"><summary>Mobile and PIN login: ${u.has_pin ? 'on' : 'off'}</summary><div class="inner">
          <p class="small">${u.has_pin
            ? `You can log in with ${fmtPhone(u.mobile)} and your PIN, like your team. Your username and password still work.`
            : 'Log in like your team, with your mobile number and a 6-digit PIN. Your username and password keep working, so you can always get in.'}</p>
          ${pinLoginForm(u, true)}
          ${u.has_pin ? html`<div class="field"><button class="btn secondary" type="button" id="pin-login-off">Turn off PIN login</button></div>` : ''}
        </div></details>
        <details class="panel"><summary>Change password</summary><div class="inner">
          <form id="pw" novalidate>
            ${field('Current password', html`<input class="input" type="password" name="current" autocomplete="current-password" required>`)}
            ${field('New password', html`<input class="input" type="password" name="next" autocomplete="new-password" minlength="12" required>`, { hint: 'At least 12 characters. A short sentence is easiest to remember.' })}
            <div class="field"><button class="btn" type="submit">Change password</button></div>
          </form>
        </div></details>` : html`<details class="panel"><summary>Change PIN</summary><div class="inner">
          <form id="pin" novalidate>
            ${field('Current PIN', html`<input class="input input-short pin-input" type="password" name="current" inputmode="numeric" maxlength="6" autocomplete="current-password" required>`)}
            ${field('New PIN', html`<input class="input input-short pin-input" type="password" name="next" inputmode="numeric" maxlength="6" autocomplete="new-password" required>`, { hint: '6 digits. Not 123456, 111111, a pattern like 121212, or the end of your mobile number.' })}
            <div class="field"><button class="btn" type="submit">Change PIN</button></div>
          </form>
        </div></details>`}
        <details class="panel"><summary>Put Rite CRM on your home screen</summary><div class="inner small">
          <p><strong>Android (Chrome):</strong> tap the ⋮ menu, then "Add to Home screen" or "Install app".</p>
          <p><strong>iPhone (Safari):</strong> tap the Share button, then "Add to Home Screen".</p>
        </div></details>
        <div class="detail-actions"><button class="btn danger" type="button" id="logout">Log out</button></div>`,
    });
    bindPinLoginForm(() => viewMe());
    on('#my-name', 'submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const name = form.elements.name.value.trim();
      if (!name) return showError(form, new Error('Type your name.'));
      try {
        const r = await api('PATCH', `/users/${state.user.id}`, { name });
        state.user.name = r.user.name;
        state.meta = await api('GET', '/meta');
        toast(`Name saved: ${r.user.name}`);
        viewMe();
      } catch (err) { showError(form, err); }
    });
    on('#pin-login-off', 'click', async () => {
      if (!confirm('Turn off PIN login? You will log in with your username and password only.')) return;
      try {
        state.user = (await api('DELETE', '/me/pin-login')).user;
        toast('PIN login turned off');
        viewMe();
      } catch (err) { toast(err.message); }
    });
    renderPushBox();
    if (!state.pushTime && pushSupport() === 'ok') {
      api('GET', '/push/key').then((k) => { state.pushTime = k.time; renderPushBox(); }).catch(() => {});
    }
    on('#pin', 'submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const d = formData(form);
      if (!/^\d{6}$/.test(d.current || '') || !/^\d{6}$/.test(d.next || '')) return showError(form, new Error('Both PINs are 6 digits.'));
      try {
        await api('POST', '/me/pin', d);
        form.reset();
        const box = qs('.error-box', form);
        if (box) box.remove();
        toast('PIN changed. Other devices are signed out.');
      } catch (err) { showError(form, err); }
    });
    on('#pw', 'submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const d = formData(form);
      try {
        await api('POST', '/me/password', d);
        form.reset();
        const box = qs('.error-box', form);
        if (box) box.remove();
        toast('Password changed. Other devices are signed out.');
      } catch (err) { showError(form, err); }
    });
    on('#logout', 'click', async () => {
      const wasAdmin = isAdmin() && !state.user.has_pin;
      const waiting = outbox().length;
      if (waiting && !confirm(`${plural(waiting, 'save')} made without signal ${waiting === 1 ? 'has' : 'have'} not been sent yet. Logging out deletes ${waiting === 1 ? 'it' : 'them'} from this phone. Log out anyway?`)) return;
      // Stop this phone's reminders for this person (the next person turns on their own).
      const reminding = pushSupport() === 'ok' && Notification.permission === 'granted';
      if (reminding && !net.offline) await pushOff().catch(() => {});
      try {
        await api('POST', '/logout');
      } catch (err) {
        // Without signal the server can't end the login, so the next person could still use it.
        if (err.status === 0) return toast('No signal. Log out when you have signal.');
      }
      state.user = null;
      await forgetPhoneCopy();
      // Don't leave this person's half-typed entries on a shared phone.
      Object.keys(localStorage).filter((k) => k.startsWith('rite.')).forEach((k) => localStorage.removeItem(k));
      // The next person to log in starts on Home, not on this account page.
      try { history.replaceState(null, '', '#/'); } catch { /* ignore */ }
      renderLogin(wasAdmin ? 'admin' : '');
    });
  }

  // ------------------------------------------------------------------
  // Activity log and deleted leads (admin)
  // ------------------------------------------------------------------
  const CHANGE_LABELS = {
    business_name: 'Business name', business_type: 'Business type', outlets: 'Outlets', city: 'City', area: 'Area',
    sub_area: 'Sub-area', address: 'Shop no. / building', latitude: 'Latitude', longitude: 'Longitude',
    owner_name: 'Owner name', owner_mobile: 'Owner mobile', manager_name: 'Manager name', manager_mobile: 'Manager mobile',
    staff_name: 'Staff name', staff_mobile: 'Staff mobile', business_mobile: 'Business number',
    quote_amount: 'Quotation amount', lost_reason: 'Not-interested reason', salesperson: 'Salesperson', stage: 'Stage',
    visits: 'Visits and calls', name: 'Name', mobile: 'Mobile', role: 'Access', active: 'Active',
  };
  const fmtClock = (iso) =>
    new Date(iso).toLocaleTimeString('en-IN', { timeZone: (state.config && state.config.timezone) || 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  function changeValue(k, v) {
    if (v === null || v === undefined || v === '') return '(empty)';
    if (/_mobile$|^mobile$/.test(k)) return fmtPhone(v);
    if (k === 'quote_amount') return rupees(v);
    if (k === 'active') return v ? 'yes' : 'no';
    if (k === 'role') return v === 'admin' ? 'Admin' : 'Salesperson';
    return String(v);
  }
  function changeList(entries, { lead = true, dates = false } = {}) {
    let lastDate = '';
    return html`<ol class="changes">${entries.map((e) => {
      const head = dates && e.date !== lastDate ? html`<li class="change-date">${dayLabel(e.date)}</li>` : '';
      lastDate = e.date;
      const details = e.details && e.action !== 'lead.delete' ? Object.entries(e.details) : [];
      return html`${head}<li>
        <div class="c-head">${e.summary}</div>
        <div class="t-meta">${dates ? fmtClock(e.at) : `${fmtShort(e.date)}, ${fmtClock(e.at)}`}${e.user_name ? `, by ${e.user_name}` : ''}${
          lead && e.lead_id ? html` · ${e.lead_exists ? html`<a href="#/leads/${e.lead_id}">Open lead</a>` : e.lead_deleted ? html`<a href="#/deleted">In deleted leads</a>` : ''}` : ''}</div>
        ${details.length ? html`<ul class="c-diff">${details.map(([k, [a, b]]) => html`<li><span class="muted">${CHANGE_LABELS[k] || k}:</span> <s>${changeValue(k, a)}</s> → ${changeValue(k, b)}</li>`)}</ul>` : ''}
      </li>`;
    })}</ol>`;
  }

  async function viewActivity(params) {
    if (!isAdmin()) return go('/', { replace: true });
    const token = state.navToken;
    loading('Activity log', 'team');
    const person = params.get('user') || '';
    const kind = params.get('kind') || '';
    const qp = (extra = {}) => {
      const p = new URLSearchParams({ ...(person ? { user: person } : {}), ...(kind ? { kind } : {}), ...extra });
      return p.toString() ? `?${p}` : '';
    };
    const first = await api('GET', `/audit${qp()}`);
    if (token !== state.navToken) return;
    const kinds = [['', 'Everything'], ['leads', 'Leads'], ['team', 'Team'], ['logins', 'Logins'], ['downloads', 'Downloads']];
    shell({
      title: 'Activity log',
      tab: 'team',
      back: '/team',
      body: html`
        <p class="pad small muted">Edits with the old and new value, stage moves, deleted and restored leads, team changes, logins and downloads. Visits and calls are in each lead's history.</p>
        <form class="filters pad" id="act-filters">
          <select class="input" name="user" aria-label="Person"><option value="">Everyone</option>${state.meta.users.map((u) => html`<option value="${u.id}" ${new Raw(String(u.id) === person ? 'selected' : '')}>${u.name}</option>`)}</select>
          ${seg('kind', kinds, kind)}
        </form>
        <div id="act-list">${first.entries.length ? changeList(first.entries, { dates: true }) : html`<p class="empty">Nothing recorded yet.</p>`}</div>
        ${first.more ? html`<div class="pad"><button class="btn secondary" type="button" id="act-more">Show older</button></div>` : ''}`,
    });
    const form = qs('#act-filters');
    form.addEventListener('change', () => {
      const d = new FormData(form);
      const p = new URLSearchParams();
      if (d.get('user')) p.set('user', d.get('user'));
      if (d.get('kind')) p.set('kind', d.get('kind'));
      go(`/activity${p.toString() ? `?${p}` : ''}`, { replace: true });
    });
    let all = first.entries;
    on('#act-more', 'click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const more = await api('GET', `/audit${qp({ before: all[all.length - 1].id })}`);
        all = all.concat(more.entries);
        qs('#act-list').innerHTML = toHtml(changeList(all, { dates: true }));
        if (!more.more) btn.remove();
        else btn.disabled = false;
      } catch (err) { toast(err.message); btn.disabled = false; }
    });
  }

  // Saves made without signal (see the outbox, near the top).
  function viewOutbox() {
    const list = outbox();
    const waiting = list.filter((i) => !i.failed).length;
    shell({
      title: 'Waiting to send',
      tab: 'home',
      back: '/',
      body: list.length
        ? html`
          <p class="pad small muted">Saved on this phone without signal. They go to the server in this order as soon as there is signal, and show in the app from then on.</p>
          <ul class="trash outbox">${list.map((i) => html`<li class="${i.failed ? 'is-failed' : ''}">
              <div class="c-head">${i.label}${i.lead_name ? `: ${i.lead_name}` : ''}</div>
              ${i.detail ? html`<div class="t-body">${i.detail}</div>` : ''}
              <div class="t-meta">Saved ${savedWhen(i.at)}${i.failed ? '' : net.syncing ? ', sending' : ', waiting for signal'}</div>
              ${i.failed ? html`<div class="out-error"><strong>Not sent:</strong> ${i.error} Fix it on the lead and save again, then discard this one.</div>` : ''}
              <div class="btn-row">
                ${i.failed ? html`<button class="btn small" type="button" data-retry="${i.key}">Try again</button>` : ''}
                ${i.lead_id ? html`<a class="btn small secondary" href="#/leads/${i.lead_id}">Open lead</a>` : ''}
                <button class="btn small danger" type="button" data-discard="${i.key}">Discard</button>
              </div>
            </li>`)}</ul>
          ${waiting ? html`<div class="pad"><button class="btn" type="button" id="send-now" ${new Raw(net.syncing ? 'disabled' : '')}>Send now</button></div>` : ''}`
        : html`<p class="empty">Nothing waiting. Everything saved on this phone has been sent. <a href="#/">Go to home</a></p>`,
    });
    on('#send-now', 'click', async (e) => {
      e.currentTarget.disabled = true;
      await syncOutbox();
      if (parseHash().path === '/outbox') viewOutbox();
      if (pendingCount()) toast('Still no signal. They will go as soon as there is.');
    });
    on('[data-retry]', 'click', async (e) => {
      const key = e.currentTarget.dataset.retry;
      writeOutbox(outbox().map((i) => (i.key === key ? { ...i, failed: false, error: null, tries: 0 } : i)));
      await syncOutbox();
      if (parseHash().path === '/outbox') viewOutbox();
    });
    on('[data-discard]', 'click', (e) => {
      const key = e.currentTarget.dataset.discard;
      const item = outbox().find((i) => i.key === key);
      if (!item) return viewOutbox();
      if (!confirm(`Discard "${item.label}${item.lead_name ? `: ${item.lead_name}` : ''}"? It will not be sent.`)) return;
      writeOutbox(outbox().filter((i) => i.key !== key));
      toast('Discarded');
      viewOutbox();
    });
  }

  async function viewDeleted() {
    if (!isAdmin()) return go('/', { replace: true });
    const token = state.navToken;
    loading('Deleted leads', 'team');
    const { leads } = await api('GET', '/trash');
    if (token !== state.navToken) return;
    shell({
      title: 'Deleted leads',
      tab: 'team',
      back: '/team',
      body: html`
        <p class="pad small muted">Deleted leads keep their full visit history here. Restore puts one back exactly as it was, with the same salesperson.</p>
        ${leads.length ? html`<ul class="trash">${leads.map((t) => html`<li>
            <div class="c-head">${t.business_name}</div>
            <div class="t-meta">${[t.area, t.city].filter(Boolean).join(', ')}${t.salesperson ? ` · ${t.salesperson}` : ''} · ${plural(t.visits, 'visit or call', 'visits and calls')}</div>
            <div class="t-meta">Deleted ${fmtShort(t.deleted_at.slice(0, 10))}${t.deleted_by_name ? ` by ${t.deleted_by_name}` : ''}</div>
            <div class="btn-row"><button class="btn small" type="button" data-restore="${t.lead_id}">Restore</button>
              <button class="btn small danger" type="button" data-purge="${t.lead_id}" data-name="${t.business_name}">Delete for good</button></div>
          </li>`)}</ul>` : html`<p class="empty">No deleted leads.</p>`}`,
    });
    on('[data-restore]', 'click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await api('POST', `/trash/${e.currentTarget.dataset.restore}/restore`);
        toast(`${r.lead.business_name} restored`);
        go(`/leads/${r.lead.id}`);
      } catch (err) { toast(err.message); e.currentTarget.disabled = false; }
    });
    on('[data-purge]', 'click', async (e) => {
      const b = e.currentTarget;
      if (!confirm(`Delete "${b.dataset.name}" and its history for good? This can't be undone.`)) return;
      try {
        await api('DELETE', `/trash/${b.dataset.purge}`);
        toast('Deleted for good');
        viewDeleted();
      } catch (err) { toast(err.message); }
    });
  }

  async function viewBackups() {
    if (!isAdmin()) return go('/', { replace: true });
    const token = state.navToken;
    loading('Backups', 'team');
    const b = await api('GET', '/backups');
    if (token !== state.navToken) return;
    const when = (iso) => (iso ? `${dayLabel(new Date(iso).toLocaleDateString('en-CA', { timeZone: state.config.timezone }))}, ${fmtClock(iso)}` : 'never');
    const size = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
    const [hh, mm] = b.time.split(':');
    const target = (t) => (t.kind === 'email' ? `Email to ${t.to}` : `Telegram, ${t.to}`);
    shell({
      title: 'Backups',
      tab: 'team',
      back: '/team',
      body: html`
        ${b.warning ? html`<div class="error-box">${b.warning}</div>` : ''}
        <p class="pad">Every night at ${fmtTime(`${hh}:${mm}`)} the app makes a backup of every lead and visit.
          Last backup: <strong>${when(b.last_at)}</strong>${b.last_size ? ` (${size(b.last_size)})` : ''}.</p>
        <h2 class="section-head"><span>Sent off the server</span></h2>
        ${b.targets.length
          ? html`<ul class="trash">${b.targets.map((t) => html`<li><div class="c-head">${target(t)}</div></li>`)}</ul>
            <p class="pad small muted">Last sent: ${when(b.offsite_last_ok)}.${b.offsite_last_error ? ` Last problem: ${b.offsite_last_error}` : ''}</p>`
          : html`<div class="pad setup-steps">
              <p>Not set up. The copies below sit on the same disk as the app, so if that disk fails they go with it. Pick one of these. Both are free.</p>
              <details class="panel"><summary>Email them to me (Resend)</summary><div class="inner"><ol>
                <li>Sign up at resend.com with the email address that should get the backups.</li>
                <li>Open API Keys and create a key. Copy it.</li>
                <li>In your hosting settings (on Railway: the service's Variables), add <code>RESEND_API_KEY</code> with that key and <code>BACKUP_EMAIL_TO</code> with your email address. Redeploy.</li>
                <li>Come back here and tap "Back up now" to check it arrives.</li>
              </ol><p class="small muted">Without a domain of your own added in Resend, it can only send to the address you signed up with. That is all a backup needs.</p></div></details>
              <details class="panel"><summary>Send them to a Telegram chat</summary><div class="inner"><ol>
                <li>In Telegram, open @BotFather, send /newbot and follow the steps. Copy the token it gives you.</li>
                <li>Send any message to your new bot. Then open api.telegram.org/bot&lt;your token&gt;/getUpdates in a browser and copy the number after "chat":{"id":</li>
                <li>Add <code>TELEGRAM_BOT_TOKEN</code> and <code>TELEGRAM_CHAT_ID</code> in your hosting settings. Redeploy.</li>
                <li>Come back here and tap "Back up now".</li>
              </ol></div></details>
            </div>`}
        <div class="pad"><button class="btn" type="button" id="run-backup">Back up now${b.targets.length ? ' and send' : ''}</button></div>
        <h2 class="section-head"><span>Copies on the server</span><span class="count">${b.kept.length}</span></h2>
        <p class="pad small muted">Kept: ${b.keep_rule}. Use these to undo a mistake, such as a lot of leads changed by accident.</p>
        ${b.kept.length
          ? html`<ul class="trash">${b.kept.map((k) => html`<li class="kept"><span>${dayLabel(k.date)} <span class="muted small">${size(k.size)}</span></span>
              <a class="btn small secondary" href="/api/backups/file/${k.name}" download>Download</a></li>`)}</ul>`
          : html`<p class="empty">None yet. The first one is made tonight, or tap "Back up now".</p>`}
        <details class="panel"><summary>How to restore a backup</summary><div class="inner"><ol>
          <li>Unzip the .gz file (on Windows, 7-Zip opens it). You get one file: the database.</li>
          <li>Stop the app. Rename that file to <code>rite-crm.db</code> and put it in place of the database file (on Railway: in the volume at /data).</li>
          <li>Start the app. Keep the <code>pin-key.secret</code> file that is already there, or salespeople will need new PINs.</li>
        </ol></div></details>`,
    });
    on('#run-backup', 'click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Backing up…';
      try {
        const r = await api('POST', '/backups/run');
        toast(r.offsite_last_error ? 'Backup saved here, but sending it failed' : r.targets.length ? 'Backup made and sent' : 'Backup made');
        viewBackups();
      } catch (err) { toast(err.message); btn.disabled = false; }
    });
  }

  // ------------------------------------------------------------------
  // Reports
  // ------------------------------------------------------------------
  const REPORT_RANGES = [['week', 'This week'], ['month', 'This month'], ['last', 'Last month'], ['3m', 'Last 3 months'], ['custom', 'Pick dates']];
  const monthStartOf = (d) => d.slice(0, 8) + '01';
  function weekStartOf(d) {
    const dow = asDate(d).getUTCDay();
    return addDays(d, dow === 0 ? -6 : 1 - dow);
  }
  function reportRange(params) {
    const t = today();
    const range = params.get('range') || (params.get('from') ? 'custom' : 'month');
    if (range === 'week') return { range, from: weekStartOf(t), to: t };
    if (range === 'last') {
      const end = addDays(monthStartOf(t), -1);
      return { range, from: monthStartOf(end), to: end };
    }
    if (range === '3m') return { range, from: monthStartOf(addDays(monthStartOf(addDays(monthStartOf(t), -1)), -1)), to: t };
    if (range === 'custom') return { range, from: params.get('from') || monthStartOf(t), to: params.get('to') || t };
    return { range: 'month', from: monthStartOf(t), to: t };
  }
  const shortDay = (d) => fmt(d, { day: 'numeric', month: 'short' });
  function rangeWords(from, to) {
    if (from === to) return fmtLong(from);
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return `${fmt(from, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} to ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  // Axis ticks on whole numbers: 0, step, 2×step … up to a round top.
  function niceScale(max) {
    if (max <= 0) return { top: 4, step: 1 };
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = Math.max(1, [1, 2, 5, 10].map((k) => k * p).find((x) => x >= raw));
    return { top: Math.ceil(max / step) * step, step };
  }

  // Visits (bottom) and calls (top) per day, or per week for long ranges.
  function activityChart(days) {
    const weekly = days.length > 62;
    let bars = days.map((d) => ({ date: d.date, visits: d.visits, calls: d.calls }));
    if (weekly) {
      const byWeek = new Map();
      for (const d of days) {
        const k = weekStartOf(d.date);
        const w = byWeek.get(k) || { date: k, visits: 0, calls: 0 };
        w.visits += d.visits;
        w.calls += d.calls;
        byWeek.set(k, w);
      }
      bars = [...byWeek.values()];
    }
    const { top, step } = niceScale(Math.max(...bars.map((b) => b.visits + b.calls)));
    const ticks = [];
    for (let v = 0; v <= top; v += step) ticks.push(v);
    const every = Math.max(1, Math.ceil(bars.length / 5));
    const pct = (v) => String(Math.round((v / top) * 1000) / 10);
    const when = (b) => (weekly ? `Week of ${shortDay(b.date)}` : fmtShort(b.date));
    const says = (b) => `${plural(b.visits, 'visit')}, ${plural(b.calls, 'call')}`;
    return html`
      <div class="chart" id="act-chart">
        <ul class="legend" aria-hidden="true"><li><span class="key k-visit"></span>Visits</li><li><span class="key k-call"></span>Calls</li></ul>
        <div class="chart-body">
          <div class="y-axis" aria-hidden="true">${ticks.map((v) => html`<span data-b="${pct(v)}">${v}</span>`)}</div>
          <div class="plot">
            <div class="grid" aria-hidden="true">${ticks.map((v) => html`<span data-b="${pct(v)}"></span>`)}</div>
            <div class="cols">${bars.map((b, i) => html`<button type="button" class="col" data-i="${i}" aria-label="${when(b)}: ${says(b)}">
              ${b.calls ? html`<span class="bar b-call" data-h="${pct(b.calls)}"></span>` : ''}
              ${b.visits ? html`<span class="bar b-visit" data-h="${pct(b.visits)}"></span>` : ''}
            </button>`)}</div>
            <div class="tip" role="status" hidden></div>
          </div>
        </div>
        <div class="x-axis" aria-hidden="true">${bars.map((b, i) => html`<span>${i % every === 0 ? shortDay(b.date) : ''}</span>`)}</div>
      </div>
      <details class="panel table-view"><summary>Show as a table</summary>
        <div class="table-wrap"><table class="team-table">
          <thead><tr><th scope="col">${weekly ? 'Week of' : 'Day'}</th><th scope="col">Visits</th><th scope="col">Calls</th></tr></thead>
          <tbody>${bars.filter((b) => b.visits + b.calls).map((b) => html`<tr><td>${weekly ? shortDay(b.date) : fmtShort(b.date)}</td><td class="num">${b.visits}</td><td class="num">${b.calls}</td></tr>`)}</tbody>
        </table></div>
      </details>`;
  }
  function bindChart() {
    const chart = qs('#act-chart');
    if (!chart) return;
    // Sizes come from data-* because the page's security policy blocks inline style attributes.
    qsa('[data-h]', chart).forEach((el) => { el.style.height = `${el.dataset.h}%`; });
    qsa('[data-b]', chart).forEach((el) => { el.style.bottom = `${el.dataset.b}%`; });
    const tip = qs('.tip', chart);
    const plot = qs('.plot', chart);
    let shown = null;
    const show = (col) => {
      qsa('.col.on', chart).forEach((c) => c.classList.remove('on'));
      col.classList.add('on');
      shown = col;
      const [head, rest] = col.getAttribute('aria-label').split(': ');
      tip.innerHTML = toHtml(html`<strong>${head}</strong><span>${rest}</span>`);
      tip.hidden = false;
      const mid = col.offsetLeft + col.offsetWidth / 2;
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.min(Math.max(mid, half), plot.offsetWidth - half)}px`;
    };
    const hide = () => {
      tip.hidden = true;
      if (shown) shown.classList.remove('on');
      shown = null;
    };
    qsa('.col', chart).forEach((col) => {
      col.addEventListener('pointerenter', () => show(col));
      col.addEventListener('focus', () => show(col));
      col.addEventListener('blur', hide);
      col.addEventListener('click', () => (shown === col && !col.matches(':hover') ? hide() : show(col)));
    });
    qs('.cols', chart).addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  }

  // How far the leads added in the range have got (each counted at every stage it passed).
  function funnelList(f) {
    const rows = [['Added', f.added], ...FLOW.slice(1).map((st) => [LABEL.status[st], f.reached[st] || 0])];
    const share = (n) => (f.added ? Math.round((n / f.added) * 100) : 0);
    // Bars stop short of full width so the count always fits after them.
    const w = (n) => String(f.added ? Math.round((n / f.added) * 82 * 10) / 10 : 0);
    return html`<ul class="funnel">
      ${rows.map(([label, n], i) => html`<li>
        <span class="f-label">${label}${i ? html` <span class="muted">${share(n)}%</span>` : ''}</span>
        <span class="f-track"><span class="f-fill" data-w="${w(n)}"></span><span class="f-n">${n}</span></span>
      </li>`)}
      <li class="f-lost">
        <span class="f-label">${LABEL.status.not_interested} <span class="muted">${share(f.not_interested)}%</span></span>
        <span class="f-track"><span class="f-fill" data-w="${w(f.not_interested)}"></span><span class="f-n">${f.not_interested}</span></span>
      </li>
    </ul>`;
  }

  // Of the leads visited or called in the dates, how many with a demo are won, against those without.
  function demoBlock(e) {
    if (!e || e.with_demo.leads + e.without_demo.leads === 0) {
      return html`<p class="empty">No visits in these dates say whether a demo was given yet.</p>`;
    }
    const row = (label, g) => html`<li><span>${label} <span class="muted small">${g.won} of ${plural(g.leads, 'lead')} won</span></span><span class="count">${pct(g.won, g.leads)}</span></li>`;
    return html`<ul class="reasons">${row('With a demo', e.with_demo)}${row('Without a demo', e.without_demo)}</ul>
      <p class="pad small muted">Leads visited or called in these dates, split by whether they were given a demo. Won means at Setup or Converted today. Visits from before the demo question was added are left out.</p>`;
  }

  const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '–');
  // Hot / Warm / Cold today, what became of "Ready to buy", and who said it again and again.
  function tempReport(r, team) {
    const tp = r.temps || { hot: 0, warm: 0, cold: 0, none: 0 };
    const hw = r.hot_won || { said: 0, won_in_week: 0 };
    const tile = (k, label) => html`<li class="t-${k}"><a href="#/leads?temp=${k}"><span class="n">${tp[k]}</span><span class="l">${label}</span></a></li>`;
    return html`
      <h2 class="section-head"><span>Hot, Warm, Cold today</span><a href="#/leads?sort=hot">Hottest first</a></h2>
      <ul class="tiles temp-tiles">${tile('hot', 'Hot')}${tile('warm', 'Warm')}${tile('cold', 'Cold')}${tile('none', 'Not rated')}</ul>
      <p class="pad small">${hw.said
        ? html`<strong>${plural(hw.said, 'lead')}</strong> said Ready to buy in these dates; <strong>${hw.won_in_week}</strong> (${pct(hw.won_in_week, hw.said)}) reached Setup within the week.`
        : 'Nobody said Ready to buy in these dates.'}</p>
      ${team && r.people.length ? html`<div class="table-wrap"><table class="team-table report-table">
        <thead><tr><th scope="col">Name</th><th scope="col">Hot</th><th scope="col">Warm</th><th scope="col">Cold</th><th scope="col" title="Not rated yet">Not rated</th><th scope="col" title="Leads that said Ready to buy in these dates">Ready</th><th scope="col" title="Of those, at Setup within 7 days">Won in week</th></tr></thead>
        <tbody>${r.people.map((p) => html`<tr><td>${p.name}</td><td class="num">${p.temp.hot}</td><td class="num">${p.temp.warm}</td><td class="num">${p.temp.cold}</td><td class="num">${p.temp.none}</td><td class="num">${p.hot_said}</td><td class="num">${p.hot_won}${p.hot_said ? html` <span class="muted small">${pct(p.hot_won, p.hot_said)}</span>` : ''}</td></tr>`)}</tbody>
      </table></div>` : ''}
      ${r.hot_again && r.hot_again.length ? html`
        <h3 class="sub-head">Said Ready to buy 3 times or more, not won</h3>
        <ul class="reasons">${r.hot_again.map((l) => html`<li><a href="#/leads/${l.id}">${l.business_name}${team ? html` <span class="muted small">${l.salesperson}</span>` : ''}</a><span class="count">${l.times}×</span></li>`)}</ul>
        <p class="pad small muted">Over all time. Worth asking what is holding them back.</p>` : ''}`;
  }
  // Follow-ups due in the dates: done on or before the day, after it, or not yet.
  function followupReport(r, team) {
    const f = r.followups || { on_time: 0, late: 0, not_done: 0, by_temp: {} };
    const total = f.on_time + f.late + f.not_done;
    if (!total) return html`<h2 class="section-head"><span>Follow-ups on time</span></h2><p class="empty">No follow-ups were due in these dates.</p>`;
    const order = [['setup', 'Setup'], ['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold'], ['none', 'Not rated']];
    const line = (g) => `${g.on_time} on time, ${g.late} late${g.not_done ? `, ${g.not_done} not done` : ''}`;
    return html`
      <h2 class="section-head"><span>Follow-ups on time</span><span class="count">${pct(f.on_time, total)}</span></h2>
      <p class="pad small">Of <strong>${plural(total, 'follow-up')}</strong> due in these dates: <strong>${f.on_time}</strong> on time, <strong>${f.late}</strong> late, <strong>${f.not_done}</strong> not done yet.</p>
      <ul class="reasons">${order.filter(([k]) => f.by_temp[k]).map(([k, label]) => {
        const g = f.by_temp[k];
        return html`<li><span><span class="temp t-${k}">${label}</span> <span class="muted small">${line(g)}</span></span><span class="count">${pct(g.on_time, g.on_time + g.late + g.not_done)}</span></li>`;
      })}</ul>
      ${team && r.people.length ? html`<div class="table-wrap"><table class="team-table report-table">
        <thead><tr><th scope="col">Name</th><th scope="col">On time</th><th scope="col">Late</th><th scope="col">Not done</th><th scope="col">On time %</th></tr></thead>
        <tbody>${r.people.map((p) => { const n = p.followups.on_time + p.followups.late + p.followups.not_done; return html`<tr><td>${p.name}</td><td class="num">${p.followups.on_time}</td><td class="num">${p.followups.late}</td><td class="num">${p.followups.not_done}</td><td class="num">${pct(p.followups.on_time, n)}</td></tr>`; })}</tbody>
      </table></div>` : ''}
      <p class="pad small muted">On time: a visit or call on or before the day. Late: after it, or the date was moved once the day had passed. Moving a date before it is due doesn't count against anyone. The badge is the one the lead had on the day.</p>`;
  }
  function setupReport(r) {
    const su = r.setups || { scheduled: 0, done: 0, avg_days: null, pushed: [] };
    return html`
      <h2 class="section-head"><span>Setups</span><a href="#/leads?status=converted">At Setup now</a></h2>
      <ul class="tiles">
        <li><span class="n">${su.scheduled}</span><span class="l">Moved to Setup</span></li>
        <li><span class="n">${su.done}</span><span class="l">Setups done (Converted)</span></li>
        <li><span class="n">${su.avg_days == null ? '–' : su.avg_days}</span><span class="l">Days from Setup to Converted, on average</span></li>
      </ul>
      ${su.pushed.length ? html`<h3 class="sub-head">Setup date moved twice or more</h3>
        <ul class="reasons">${su.pushed.map((l) => html`<li><a href="#/leads/${l.id}">${l.business_name} <span class="muted small">${l.salesperson}${l.next_followup_date ? `, now ${fmtShort(l.next_followup_date)}` : ''}</span></a><span class="count">${l.times}×</span></li>`)}</ul>` : ''}`;
  }

  async function viewReports(params) {
    const token = state.navToken;
    const admin = isAdmin();
    const title = admin ? 'Reports' : 'My report';
    const tab = admin ? 'team' : 'me';
    loading(title, tab);
    const r0 = reportRange(params);
    const q = new URLSearchParams({ from: r0.from, to: r0.to });
    if (ownerFilter()) q.set('owner', ownerFilter());
    const r = await api('GET', `/reports?${q}`);
    if (token !== state.navToken) return;

    const t = r.totals;
    const open = r.pipeline.quotation_sent.value + r.pipeline.closing.value;
    const openN = r.pipeline.quotation_sent.n + r.pipeline.closing.n;
    const active = r.days.filter((d) => d.visits + d.calls).length;
    const team = admin && !r.owner;
    const who = !admin ? 'You' : r.owner ? r.owner.name : 'The team';
    const csv = `/api/reports/people.csv?${q}`;

    shell({
      title,
      tab,
      back: admin ? '/team' : '/me',
      action: ownerPicker(),
      body: html`
        <form class="filters pad" id="range-form">
          ${seg('range', REPORT_RANGES, r0.range)}
          ${r0.range === 'custom' ? html`<div class="date-pair">
            <label>From <input class="input" type="date" name="from" value="${r.from}" max="${r.today}"></label>
            <label>To <input class="input" type="date" name="to" value="${r.to}" max="${r.today}"></label>
          </div>` : ''}
        </form>
        <p class="lede"><span class="date">${rangeWords(r.from, r.to)}</span>
          ${who} logged <strong>${plural(t.visits, 'visit')}</strong> and <strong>${plural(t.calls, 'call')}</strong>${t.visits + t.calls ? html` on ${plural(active, 'day')}` : ''}, and added <strong>${plural(t.new_leads, 'new lead')}</strong>.</p>
        <ul class="tiles">
          <li><span class="n">${t.visits}</span><span class="l">Visits</span></li>
          <li><span class="n">${t.calls}</span><span class="l">Calls</span></li>
          <li><span class="n">${t.new_leads}</span><span class="l">New leads</span></li>
          <li class="t-won"><span class="n">${t.won}</span><span class="l">Won${t.won_value ? html` <span class="v">${rupeesShort(t.won_value)}</span>` : ''}</span></li>
          <li class="t-open"><span class="n">${rupeesShort(open)}</span><span class="l">Open quotations today, ${plural(openN, 'lead')}</span></li>
        </ul>

        <h2 class="section-head"><span>Visits and calls per ${r.days.length > 62 ? 'week' : 'day'}</span></h2>
        ${t.visits + t.calls ? activityChart(r.days) : html`<p class="empty">No visits or calls logged in these dates.</p>`}

        ${team && r.people.length ? html`
          <h2 class="section-head"><span>By salesperson</span><a href="${csv}" download>Download (Excel CSV)</a></h2>
          <div class="table-wrap"><table class="team-table report-table">
            <thead><tr><th scope="col">Name</th><th scope="col">Visits</th><th scope="col">Calls</th><th scope="col" title="Days with at least one visit or call">Days</th><th scope="col" title="Visits per day worked">Per day</th><th scope="col">New</th><th scope="col">Quotes</th><th scope="col" title="Demos given">Demos</th><th scope="col">Won</th><th scope="col">Won ₹</th><th scope="col">Open ₹</th></tr></thead>
            <tbody>${r.people.map((p) => html`<tr>
              <td><button class="linkish" data-owner="${p.id}">${p.name}</button>${p.active ? '' : html` <span class="muted small">(left)</span>`}</td>
              <td class="num">${p.visits}</td><td class="num">${p.calls}</td><td class="num">${p.days_active}</td>
              <td class="num">${p.days_active ? oneDp(p.visits / p.days_active) : '–'}</td>
              <td class="num">${p.new_leads}</td><td class="num">${p.moved.quotation_sent}</td><td class="num">${p.demos || 0}</td><td class="num">${p.won}</td>
              <td class="num">${p.won_value ? rupeesShort(p.won_value) : '–'}</td><td class="num">${p.open_value ? rupeesShort(p.open_value) : '–'}</td>
            </tr>`)}</tbody>
          </table></div>
          <p class="pad small muted">Tap a name to see only their numbers. "Days" counts days with at least one visit or call; "Per day" is visits on those days.</p>` : ''}

        ${tempReport(r, team)}
        ${followupReport(r, team)}
        ${setupReport(r)}

        <h2 class="section-head"><span>Stage moves</span><a href="#/leads">All leads</a></h2>
        <p class="pad small muted">${movesLine(t.moved, 'in these dates')}</p>

        <h2 class="section-head"><span>Demos</span><span class="count">${plural(t.demos || 0, 'demo')} given</span></h2>
        ${demoBlock(r.demo_effect)}

        <h2 class="section-head"><span>Leads added in these dates: how far they got</span></h2>
        ${r.funnel.added ? html`${funnelList(r.funnel)}
          <p class="pad small muted">A lead that reached Closing also counts under Quotation sent. Recent leads have had less time to move, so compare whole months.</p>`
          : html`<p class="empty">No leads were added in these dates.</p>`}

        <h2 class="section-head"><span>Open quotations today</span><a href="#/leads?status=quotation_sent">See leads</a></h2>
        <ul class="reasons">
          <li><span>${LABEL.status.quotation_sent} <span class="muted small">${plural(r.pipeline.quotation_sent.n, 'lead')}</span></span><span class="count money">${rupees(r.pipeline.quotation_sent.value)}</span></li>
          <li><span>${LABEL.status.closing} <span class="muted small">${plural(r.pipeline.closing.n, 'lead')}</span></span><span class="count money">${rupees(r.pipeline.closing.value)}</span></li>
        </ul>

        ${r.lost_reasons.length ? html`
          <h2 class="section-head"><span>Why they said no</span><a href="#/leads?status=not_interested">See leads</a></h2>
          <ul class="reasons">${r.lost_reasons.map((x) => html`<li><span>${x.reason}</span><span class="count">${x.n}</span></li>`)}</ul>` : ''}

        <p class="pad small muted">Visits, calls and new leads count for whoever logged them. Stage moves, wins and money count for the lead's salesperson. Open quotations are as of today, whatever dates you pick.</p>`,
    });

    bindChart();
    qsa('.funnel [data-w]').forEach((el) => { el.style.width = `${el.dataset.w}%`; });
    const form = qs('#range-form');
    form.addEventListener('change', (e) => {
      const d = new FormData(form);
      const p = new URLSearchParams();
      const range = d.get('range');
      if (range === 'custom') {
        p.set('from', d.get('from') || r.from);
        p.set('to', d.get('to') || r.to);
      } else if (range !== 'month') p.set('range', range);
      if (e.target.name === 'range' && range === 'custom') {
        p.set('from', r.from);
        p.set('to', r.to);
      }
      go(`/reports${p.toString() ? `?${p}` : ''}`, { replace: true });
    });
    bindOwnerPicker(() => viewReports(params));
    on('[data-owner]', 'click', (e) => {
      localStorage.setItem('rite.owner', e.currentTarget.dataset.owner);
      viewReports(params);
    });
  }

  // ------------------------------------------------------------------
  // Import leads from an Excel sheet
  // ------------------------------------------------------------------
  const colName = (i) => (i < 26 ? String.fromCharCode(65 + i) : 'A' + String.fromCharCode(65 + i - 26));

  async function viewImport(params, _m, notice) {
    if (!isAdmin()) return go('/', { replace: true });
    const navToken = state.navToken;
    loading('Import leads', 'team');
    const { imports } = await api('GET', '/imports');
    if (navToken !== state.navToken) return;
    const team = state.meta.users.filter((u) => u.active);
    let up = null;
    let mapping = {};
    let choice = {};
    let seq = 0;
    let last = null;

    shell({
      title: 'Import leads',
      tab: 'team',
      back: '/team',
      body: html`
        ${notice ? html`<div class="ok-box pad" role="status">${notice}</div>` : ''}
        <div class="pad imp-intro">
          <p>Bring in leads from an Excel sheet (.xlsx) or a CSV file. The app reads the first sheet, finds the header row and guesses which column is which. You see every problem before anything is added.</p>
          <p class="small muted">Each lead needs a business name and at least one phone number. Dates are read day first: 05/12/2026 is 5 December. Up to 5,000 rows at a time. <a href="/api/import/template.csv" download>Download a blank template</a></p>
          <label class="field"><span class="label">Excel or CSV file</span>
            <input class="input" type="file" id="imp-file" accept=".xlsx,.csv,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"></label>
          <div class="error-box" id="imp-file-err" hidden></div>
        </div>
        <div id="imp-work"></div>
        ${imports.length ? html`<h2 class="section-head"><span>Past imports</span></h2>
          <ul class="trash">${imports.map((x) => html`<li>
            <div class="c-head">${x.file_name}</div>
            <div class="t-meta">${fmtShort(x.at.slice(0, 10))}${x.user_name ? ` by ${x.user_name}` : ''}: ${plural(x.added, 'lead')} added${x.skipped ? `, ${x.skipped} skipped` : ''}</div>
            ${x.undone_at
              ? html`<div class="t-meta">Undone ${fmtShort(x.undone_at.slice(0, 10))}.${x.still_there ? ` ${plural(x.still_there, 'lead')} kept because someone had worked on them.` : ''}</div>`
              : x.still_there ? html`<div class="btn-row"><button class="btn small secondary" type="button" data-undo="${x.id}">Undo this import</button></div>` : ''}
          </li>`)}</ul>` : ''}`,
    });

    const work = qs('#imp-work');
    const fieldName = (f) => (up.fields.find((x) => x[0] === f) || [f, f])[1];
    const mapped = (f) => Object.values(mapping).includes(f);
    const body = () => ({ token: up.token, mapping, ...choice });

    function renderWork() {
      const hasSp = mapped('salesperson');
      const example = (i) => (up.sample.find((r) => r[i] !== '') || [])[i] || '';
      work.innerHTML = toHtml(html`
        <h2 class="section-head"><span>1. Match the columns</span></h2>
        <p class="pad small muted">${up.file_name}: ${plural(up.rows, 'row')} of leads, headings on row ${up.header_row}. Check each column; choose "Don't import" for anything you don't need.</p>
        <ul class="map-list">${up.header.map((h, i) => html`<li>
          <div class="map-col"><span class="h">${h || `Column ${colName(i)}`}</span>${example(i) !== '' ? html`<span class="ex">${example(i)}</span>` : html`<span class="ex muted">(empty in the first rows)</span>`}</div>
          <select class="input" data-col="${i}" aria-label="${h || `Column ${colName(i)}`} goes into">
            <option value="">Don't import</option>
            ${up.fields.map(([k, label]) => html`<option value="${k}" ${new Raw(mapping[i] === k ? 'selected' : '')}>${label}</option>`)}
          </select>
        </li>`)}</ul>
        <h2 class="section-head"><span>2. Who gets the leads</span></h2>
        <div class="pad">
          ${field(hasSp ? 'Rows with no salesperson, or a name not on the team, go to' : 'Give the leads to', html`<select class="input" id="imp-owner">
            <option value="">${hasSp ? 'Nobody: skip those rows' : 'Choose a team member'}</option>
            ${team.map((u) => html`<option value="${u.id}" ${new Raw(String(choice.owner_id) === String(u.id) ? 'selected' : '')}>${u.name}${u.role === 'admin' ? ' (admin)' : ''}</option>`)}
          </select>`)}
          <label class="check-line"><input type="checkbox" id="imp-past" ${new Raw(choice.clear_past ? 'checked' : '')}> Clear next-visit dates that have already passed</label>
        </div>
        <div id="imp-check" aria-live="polite"></div>`);
      check();
    }

    function renderCheck(r, error) {
      const box = qs('#imp-check');
      if (!box) return;
      box.classList.remove('is-busy');
      if (error) {
        box.innerHTML = toHtml(html`<h2 class="section-head"><span>3. Check and import</span></h2><div class="error-box" role="alert">${error}</div>`);
        return;
      }
      const c = r.counts;
      const skip = [c.duplicates ? `${c.duplicates} already in the app` : '', c.errors ? `${c.errors} with problems` : ''].filter(Boolean);
      const stageOpts = (cur) => html`<option value="">Choose a stage</option>${STAGES.map((st) => html`<option value="${st}" ${new Raw(cur === st ? 'selected' : '')}>${LABEL.status[st]}</option>`)}`;
      const owner = team.find((u) => String(u.id) === String(choice.owner_id));
      const ownerOpts = (cur) => html`<option value="">${owner ? `Use ${owner.name}` : 'Choose who'}</option>${team.map((u) => html`<option value="${u.id}" ${new Raw(String(cur) === String(u.id) ? 'selected' : '')}>${u.name}</option>`)}`;
      const notReady = r.rows.filter((x) => x.state !== 'ready');
      const ready = r.rows.filter((x) => x.state === 'ready');
      box.innerHTML = toHtml(html`
        <h2 class="section-head"><span>3. Check and import</span></h2>
        <p class="lede"><strong>${plural(c.ready, 'lead')} ready to import.</strong>
          ${skip.length ? html`<span class="${c.errors ? 'late' : ''}">${skip.join(' and ')} will be skipped.</span>` : ''}</p>
        ${c.past_followups && !choice.clear_past ? html`<p class="pad small">${plural(c.past_followups, 'lead has', 'leads have')} a next visit date that has already passed. They will show as overdue. To drop those dates, tick "Clear next-visit dates that have already passed" above.</p>` : ''}
        ${r.stage_values.length ? html`<h3 class="sub-head">Stage words in your sheet</h3>
          <ul class="map-list">${r.stage_values.map((v) => html`<li>
            <div class="map-col"><span class="h">${v.value}</span><span class="ex">${plural(v.n, 'row')}</span></div>
            <select class="input" data-stage="${v.value}" aria-label="Stage for ${v.value}">${stageOpts(choice.stage_map[v.value] || v.stage || '')}</select>
          </li>`)}</ul>` : ''}
        ${r.salesperson_values.length ? html`<h3 class="sub-head">Salesperson names in your sheet</h3>
          <ul class="map-list">${r.salesperson_values.map((v) => html`<li>
            <div class="map-col"><span class="h">${v.value}</span><span class="ex">${plural(v.n, 'row')}</span></div>
            <select class="input" data-sp="${v.value}" aria-label="Team member for ${v.value}">${ownerOpts(choice.owner_map[v.value] || v.user_id || '')}</select>
          </li>`)}</ul>` : ''}
        ${notReady.length ? html`<h3 class="sub-head">Skipped rows${notReady.length < c.duplicates + c.errors ? ` (first ${notReady.length})` : ''}</h3>
          <ul class="imp-rows">${notReady.map((x) => html`<li class="is-${x.state}">
            <div class="c-head">Row ${x.n}: ${x.business_name || '(no business name)'}</div>
            ${x.problems.map((p) => html`<div class="t-meta">${p}.</div>`)}
            ${x.duplicate ? html`<div class="t-meta">${x.duplicate_id ? html`<a href="#/leads/${x.duplicate_id}">${x.duplicate}</a>` : x.duplicate}.</div>` : ''}
          </li>`)}</ul>
          <p class="pad small muted">Fix these in your sheet and import it again later: rows already added will show as "already in the app" and be skipped.</p>` : ''}
        ${ready.length ? html`<h3 class="sub-head">First leads to be added</h3>
          <ul class="imp-rows">${ready.map((x) => html`<li class="is-ready">
            <div class="c-head">${x.business_name}</div>
            <div class="t-meta">${[x.place, x.phone ? fmtPhone(x.phone) : '', LABEL.status[x.stage], x.salesperson, x.next_followup_date ? `next visit ${fmtShort(x.next_followup_date)}` : ''].filter(Boolean).join(', ')}</div>
            ${x.warnings.map((w) => html`<div class="t-meta muted">${w}.</div>`)}
          </li>`)}</ul>` : ''}
        ${c.warnings ? html`<p class="pad small muted">${plural(c.warnings, 'row has', 'rows have')} a small fix, such as a date or amount that couldn't be read and was left empty.</p>` : ''}
        <div class="detail-actions"><button class="btn" type="button" id="imp-go" ${new Raw(c.ready ? '' : 'disabled')}>Import ${plural(c.ready, 'lead')}</button></div>`);
    }

    async function check() {
      const my = ++seq;
      const box = qs('#imp-check');
      if (box && last) box.classList.add('is-busy');
      try {
        const r = await api('POST', '/import/check', body());
        if (my !== seq) return;
        last = r;
        renderCheck(r);
      } catch (err) {
        if (my !== seq) return;
        if (err.status === 410) return viewImport(params, _m, 'That file was open too long. Choose it again.');
        renderCheck(null, err.message);
      }
    }

    on('#imp-file', 'change', async (e) => {
      const file = e.target.files[0];
      const errBox = qs('#imp-file-err');
      errBox.hidden = true;
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        errBox.textContent = 'That file is over 8 MB. Delete unused sheets and columns, or split it, then try again.';
        errBox.hidden = false;
        return;
      }
      work.innerHTML = toHtml(html`<p class="pad muted">Reading ${file.name}…</p>`);
      try {
        up = await api('POST', '/import/upload', file);
        mapping = { ...up.mapping };
        choice = { owner_id: '', clear_past: false, stage_map: {}, owner_map: {} };
        last = null;
        renderWork();
      } catch (err) {
        work.innerHTML = '';
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });

    work.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.col !== undefined) {
        const i = t.dataset.col;
        // One column per field: choosing a field here clears it from any other column.
        for (const [k, v] of Object.entries(mapping)) if (v === t.value && k !== i) delete mapping[k];
        if (t.value) mapping[i] = t.value;
        else delete mapping[i];
        return renderWork();
      }
      if (t.id === 'imp-owner') {
        choice.owner_id = t.value;
        return renderWork();
      }
      if (t.id === 'imp-past') choice.clear_past = t.checked;
      if (t.dataset.stage !== undefined) choice.stage_map[t.dataset.stage] = t.value || undefined;
      if (t.dataset.sp !== undefined) choice.owner_map[t.dataset.sp] = t.value || undefined;
      check();
    });

    work.addEventListener('click', async (e) => {
      if (e.target.id !== 'imp-go') return;
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = 'Importing…';
      try {
        const r = await api('POST', '/import/commit', body());
        viewImport(params, _m, `Added ${plural(r.added, 'lead')} from ${up.file_name}.${r.duplicates + r.errors ? ` Skipped ${r.duplicates + r.errors}.` : ''} If something looks wrong, "Undo this import" below takes them out again.`);
      } catch (err) {
        if (err.status === 410) return viewImport(params, _m, 'That file was open too long. Choose it again.');
        toast(err.message);
        btn.disabled = false;
        btn.textContent = 'Try again';
      }
    });

    on('[data-undo]', 'click', async (e) => {
      const btn = e.currentTarget;
      if (!confirm('Take out the leads from this import that nobody has worked on yet? Leads with a visit, call, edit or stage change stay.')) return;
      btn.disabled = true;
      try {
        const r = await api('POST', `/imports/${btn.dataset.undo}/undo`);
        viewImport(params, _m, `Removed ${plural(r.removed, 'lead')}.${r.kept ? ` Kept ${r.kept} that someone had already worked on.` : ''}`);
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------------
  // Router
  // ------------------------------------------------------------------
  const routes = [
    [/^\/$/, viewDashboard, 'Home', 'home'],
    [/^\/leads$/, viewLeads, 'Leads', 'leads'],
    [/^\/leads\/new$/, viewLeadForm, 'New lead', 'add'],
    [/^\/leads\/(\d+)$/, viewLead, 'Lead', 'leads'],
    [/^\/leads\/(\d+)\/edit$/, viewLeadForm, 'Edit lead', 'leads'],
    [/^\/leads\/(\d+)\/log$/, viewLog, 'Log visit or call', 'leads'],
    [/^\/plan$/, viewPlan, 'Plan', 'plan'],
    [/^\/team$/, () => viewTeam(), 'Team', 'team'],
    [/^\/me$/, viewMe, 'My account', 'me'],
    [/^\/quick-login$/, viewQuickLogin, 'Faster login', 'team'],
    [/^\/activity$/, viewActivity, 'Activity log', 'team'],
    [/^\/deleted$/, viewDeleted, 'Deleted leads', 'team'],
    [/^\/backups$/, viewBackups, 'Backups', 'team'],
    [/^\/reports$/, viewReports, 'Reports', 'team'],
    [/^\/import$/, viewImport, 'Import leads', 'team'],
    [/^\/outbox$/, viewOutbox, 'Waiting to send', 'home'],
  ];

  async function route() {
    if (!state.user) return;
    state.navToken++;
    state.navCount++;
    net.staleAt = null;
    const { path, params } = parseHash();
    for (const [re, view, title, tab] of routes) {
      const m = path.match(re);
      if (!m) continue;
      try {
        await view(params, m[1]);
      } catch (err) {
        if (err.status !== 401) errorView(title, err, tab);
      }
      return;
    }
    go('/', { replace: true });
  }
  // Delete the data the service worker kept for offline use (on logout).
  async function forgetPhoneCopy() {
    net.staleAt = null;
    try { if (window.caches) await caches.delete('rite-api'); } catch { /* none kept */ }
  }

  // Draw the current page again with fresh data (not a new step in history).
  function refreshView() {
    state.navCount--;
    route();
  }

  async function boot() {
    try {
      const me = await api('GET', '/me');
      state.user = me.user;
      state.config = me.config;
      state.configDay = localDay(me.__savedAt ? new Date(me.__savedAt) : new Date());
      state.meta = await api('GET', '/meta');
    } catch (err) {
      if (err.status === 401 || !state.user) {
        if (err.status !== 401) {
          $app.className = 'boot';
          $app.textContent = err.status === 0 ? 'No signal. Open the app again when you have signal to log in.' : err.message;
          return;
        }
        return; // renderLogin already shown by api()
      }
    }
    route();
    syncOutbox();
    pushRelink();
  }

  window.addEventListener('hashchange', route);
  // Keep "today" right if the app stays open past midnight or is reopened later.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !state.user) return;
    try {
      const before = today();
      const stale = net.staleAt;
      const me = await api('GET', '/me');
      if (me.__savedAt) { // no signal: keep what is on screen
        net.staleAt = stale;
        renderNetbar();
        return;
      }
      state.config = me.config;
      state.configDay = localDay();
      if (today() !== before || parseHash().path === '/') refreshView();
      syncOutbox();
    } catch { /* offline: keep what is on screen */ }
  });

  // A tapped reminder, while the app is already open: go to its lead.
  try {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        const go = e.data && e.data.go;
        if (typeof go === 'string' && /^#\/[\w/?=&.-]*$/.test(go)) location.hash = go;
      });
    }
  } catch { /* sandboxed frame */ }

  // Keep the app and recent data on the phone, so it opens and can save without signal.
  // Needs HTTPS (or this computer); the preview page runs without it.
  if ('serviceWorker' in navigator && !window.RITE_PREVIEW &&
      (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }

  boot();
})();
