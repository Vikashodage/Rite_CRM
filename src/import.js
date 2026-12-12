'use strict';

/*
 * Import leads from an Excel or CSV sheet (admin only).
 *
 * 1. POST /import/upload   the file. The server reads it, keeps it in memory for 30 minutes,
 *                          and guesses which column is which.
 * 2. POST /import/check    the column choices. Returns what each row would become: ready,
 *                          a duplicate of an existing lead, or a problem to fix.
 * 3. POST /import/commit   the same choices. Adds the ready rows in one go.
 *    POST /imports/:id/undo removes the leads from one import that nobody has worked on yet.
 *
 * Imported leads are marked with the import they came from, so reports don't count them
 * as new leads added that day.
 */


const crypto = require('crypto');
const express = require('express');
const U = require('./util');
const { readSheet } = require('./sheet');
const { NEXT_LEAD_ID } = require('./history');
const core = require('./import-core');

const { HttpError, str } = U;
const { PHONE_FIELDS, summary, view } = core;

function registerImport(api, { db, q, audit, requireAdmin, parseLead, snapPlace, statusLabels }) {
  const uploads = new Map(); // token -> { userId, name, header, rows, at }
  const TTL = 30 * 60 * 1000;
  const sweep = () => {
    for (const [k, v] of uploads) if (Date.now() - v.at > TTL) uploads.delete(k);
  };

  function upload(req) {
    sweep();
    const u = uploads.get(String((req.body || {}).token || ''));
    if (!u || u.userId !== req.user.id) throw new HttpError(410, 'That upload has expired. Choose the file again.');
    return u;
  }

  api.post('/import/upload', requireAdmin, express.raw({ type: () => true, limit: '8mb' }), (req, res) => {
    let name = req.get('X-File-Name') || 'sheet';
    try {
      name = decodeURIComponent(name);
    } catch { /* keep it as sent */ }
    name = str(name, 150) || 'sheet';
    const sheet = core.prepare(readSheet(req.body, name));
    sweep();
    for (const [k, v] of uploads) if (v.userId === req.user.id) uploads.delete(k);
    const token = crypto.randomBytes(16).toString('hex');
    uploads.set(token, { userId: req.user.id, name, header: sheet.header, rows: sheet.rows, at: Date.now() });
    res.json({
      token,
      file_name: name,
      header: sheet.header,
      header_row: sheet.header_row,
      rows: sheet.rows.length,
      sample: sheet.sample,
      mapping: sheet.mapping,
      fields: core.FIELDS,
    });
  });

  /** What each row would become with the admin's choices; nothing is saved. */
  function plan(req) {
    const u = upload(req);
    const p = core.planImport({
      header: u.header,
      rows: u.rows,
      body: req.body || {},
      today: U.today(),
      team: db.prepare('SELECT id, name, mobile, city, role, active FROM users').all(),
      leads: db
        .prepare(`SELECT l.id, l.business_name, l.area, ${PHONE_FIELDS.map((f) => 'l.' + f).join(', ')}, u.name AS salesperson
          FROM leads l JOIN users u ON u.id = l.owner_id`)
        .all(),
      statusLabels,
      phone: { normalize: U.normalizePhone, valid: U.validPhone, key: U.phoneKey },
      checkLead: (lead) => parseLead(lead, { partial: false }), // the same checks as adding a lead by hand
      snap: snapPlace,
    });
    return { upload: u, ...p };
  }

  api.post('/import/check', requireAdmin, (req, res) => {
    const p = plan(req);
    // Problems and duplicates first, then a few of the ready rows as a sample.
    const show = [...p.rows.filter((r) => r.state !== 'ready'), ...p.rows.filter((r) => r.state === 'ready').slice(0, 5)];
    res.json({
      counts: summary(p),
      rows: show.slice(0, 300).map(view),
      stage_values: p.stage_values,
      salesperson_values: p.salesperson_values,
    });
  });

  api.post('/import/commit', requireAdmin, (req, res) => {
    const p = plan(req);
    const ready = p.rows.filter((r) => r.state === 'ready');
    if (!ready.length) throw new HttpError(400, 'No rows are ready to import.');
    const now = U.nowIso();
    const today = U.today();
    const insertLead = db.prepare(
      `INSERT INTO leads (id, owner_id, business_name, business_type, outlets, status, city, area, sub_area, address,
         owner_name, owner_mobile, manager_name, manager_mobile, staff_name, staff_mobile, business_mobile, quote_amount,
         lost_reason, stage_since, last_contact_date, next_followup_date, next_followup_type, interest, interest_date,
         created_by, created_date, created_at, updated_at, import_id)
       VALUES (${NEXT_LEAD_ID}, @owner_id, @business_name, @business_type, @outlets, @status, @city, @area, @sub_area, @address,
         @owner_name, @owner_mobile, @manager_name, @manager_mobile, @staff_name, @staff_mobile, @business_mobile, @quote_amount,
         @lost_reason, @stage_since, @last_contact_date, @next_followup_date, @next_followup_type, @interest, @interest_date,
         @created_by, @created_date, @now, @now, @import_id)`
    );
    const blank = Object.fromEntries(
      ['business_type', 'outlets', 'city', 'area', 'sub_area', 'address', 'owner_name', 'owner_mobile', 'manager_name',
        'manager_mobile', 'staff_name', 'staff_mobile', 'business_mobile', 'quote_amount', 'lost_reason'].map((k) => [k, null])
    );
    const fallback = req.body.owner_id ? (q.userById.get(Number(req.body.owner_id)) || {}).name : null;
    const result = db.transaction(() => {
      const imp = db
        .prepare('INSERT INTO imports (at, user_id, file_name, added, skipped) VALUES (?, ?, ?, ?, ?)')
        .run(now, req.user.id, p.upload.name, ready.length, p.rows.length - ready.length).lastInsertRowid;
      for (const r of ready) {
        const info = insertLead.run({
          ...blank,
          ...r.lead,
          owner_id: r.owner_id,
          stage_since: r.last_contact_date || today,
          last_contact_date: r.last_contact_date,
          next_followup_date: r.next_followup_date,
          next_followup_type: r.next_followup_date ? 'visit' : null,
          // A rating in the sheet counts from the last visit it gives, so an old "Hot" has already cooled.
          interest: r.interest || null,
          interest_date: r.interest ? r.last_contact_date || today : null,
          created_by: req.user.id,
          created_date: today,
          now,
          import_id: imp,
        });
        if (r.comment) {
          q.insertInteraction.run({
            lead_id: info.lastInsertRowid, user_id: req.user.id, kind: 'note', date: today, met_with: null, met_name: null,
            comment: r.comment, status_after: null, status_from: r.lead.status, next_followup_date: r.next_followup_date,
            next_followup_time: null, next_followup_type: r.next_followup_date ? 'visit' : null, next_followup_note: null,
            quote_amount: null, lost_reason: null, latitude: null, longitude: null, demo: null, interest: null, created_at: now,
          });
        }
      }
      const skipped = p.rows.length - ready.length;
      audit(req.user.id, 'import', `Imported ${ready.length} lead${ready.length === 1 ? '' : 's'} from ${p.upload.name}` +
        `${fallback ? ` for ${fallback}` : ''}${skipped ? ` (${skipped} skipped)` : ''}`);
      return imp;
    })();
    uploads.delete(String(req.body.token));
    res.status(201).json({ import_id: result, added: ready.length, ...summary(p) });
  });

  api.get('/imports', requireAdmin, (req, res) => {
    const rows = db
      .prepare(
        `SELECT i.*, u.name AS user_name,
           (SELECT COUNT(*) FROM leads l WHERE l.import_id = i.id) AS still_there
         FROM imports i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT 20`
      )
      .all();
    res.json({ imports: rows });
  });

  // Takes back the leads from one import that nobody has touched since: no visit or call logged,
  // no edit, no stage move. Anything already worked on stays.
  api.post('/imports/:id/undo', requireAdmin, (req, res) => {
    const imp = db.prepare('SELECT * FROM imports WHERE id = ?').get(Number(req.params.id));
    if (!imp) throw new HttpError(404, 'Import not found.');
    const untouched = `import_id = ? AND updated_at = created_at
      AND id NOT IN (SELECT lead_id FROM interactions WHERE kind != 'note' OR status_after IS NOT NULL)
      AND id NOT IN (SELECT lead_id FROM interactions GROUP BY lead_id HAVING COUNT(*) > 1)`;
    const out = db.transaction(() => {
      const removed = db.prepare(`DELETE FROM leads WHERE ${untouched}`).run(imp.id).changes;
      const kept = db.prepare('SELECT COUNT(*) AS n FROM leads WHERE import_id = ?').get(imp.id).n;
      db.prepare('UPDATE imports SET undone_at = ? WHERE id = ?').run(U.nowIso(), imp.id);
      audit(req.user.id, 'import.undo', `Undid the import of ${imp.file_name}: removed ${removed} lead${removed === 1 ? '' : 's'}` +
        (kept ? `, kept ${kept} already worked on` : ''));
      return { removed, kept };
    })();
    res.json(out);
  });

  // A blank sheet with the column names the import recognises straight away.
  api.get('/import/template.csv', requireAdmin, (req, res) => {
    const cols = FIELDS.map((f) => f[1]);
    const example = ['Hotel Sai Palace', 'Restaurant', '2', 'Mumbai', 'Andheri East', 'Marol Naka', 'Shop 4, Sai Plaza',
      'Ramesh Shetty', '98200 11111', '', '', '', '', '022 2850 1111', 'Interested', '', '', '15/01/2027', '10/12/2026',
      'Wants a demo on Monday', ''];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rite-crm-import-template.csv"');
    res.send('﻿' + [cols, example].map((r) => r.map((v) => (/[",]/.test(v) ? `"${v}"` : v)).join(',')).join('\r\n') + '\r\n');
  });
}

module.exports = { registerImport };
