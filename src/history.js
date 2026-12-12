'use strict';

/*
 * Who changed what, and deleted leads kept so the admin can put them back.
 *
 * The activity log records changes that a lead's visit history doesn't already show:
 * edits (with the old and new value), stage moves, reassignments, deletes and restores,
 * team changes, logins and locks, and downloads of customer data.
 */

const { HttpError } = require('./util');
const U = require('./util');
const { requireAdmin } = require('./auth');

// Field names as people say them, for "Changed owner mobile and area on Sharma Traders".
const FIELD_LABELS = {
  business_name: 'business name',
  business_type: 'business type',
  outlets: 'outlets',
  city: 'city',
  area: 'area',
  sub_area: 'sub-area',
  address: 'shop no. / building',
  latitude: 'location',
  longitude: 'location',
  owner_name: 'owner name',
  owner_mobile: 'owner mobile',
  manager_name: 'manager name',
  manager_mobile: 'manager mobile',
  staff_name: 'staff name',
  staff_mobile: 'staff mobile',
  business_mobile: 'business number',
  quote_amount: 'quotation amount',
  lost_reason: 'not-interested reason',
};

// Filters on the activity page.
const KINDS = {
  leads: "action LIKE 'lead.%' OR action LIKE 'import%'",
  team: "(action LIKE 'user.%' OR action = 'cities')",
  logins: "action LIKE 'login%'",
  downloads: "action LIKE 'export.%' OR action LIKE 'backup.%'",
};

/** "a", "a and b", "a, b and c" */
function listWords(words) {
  const w = [...new Set(words)];
  return w.length <= 1 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`;
}

function createAudit(db) {
  const insert = db.prepare(
    `INSERT INTO audit_log (at, date, user_id, action, lead_id, subject_user_id, summary, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  /** Records one change. `actorId` is null for things nobody logged in did (a lock from wrong PINs). */
  function audit(actorId, action, summary, { lead = null, subject = null, details = null } = {}) {
    insert.run(
      U.nowIso(),
      U.today(),
      actorId || null,
      action,
      lead,
      subject,
      String(summary).slice(0, 300),
      details && Object.keys(details).length ? JSON.stringify(details) : null
    );
  }

  /** Old and new value of each field that really changed, keyed by field name. */
  audit.diff = (before, changes) => {
    const out = {};
    for (const [k, v] of Object.entries(changes)) {
      const old = before[k] === undefined ? null : before[k];
      if (String(old ?? '') !== String(v ?? '')) out[k] = [old, v ?? null];
    }
    return out;
  };

  audit.fieldWords = (diff) => listWords(Object.keys(diff).map((k) => FIELD_LABELS[k] || k.replace(/_/g, ' ')));

  return audit;
}

/*
 * Lead ids are never reused, so the activity log and restored leads never point at the wrong
 * business. SQLite would otherwise hand a new lead the id of the last one deleted.
 */
const NEXT_LEAD_ID = `(SELECT MAX(
  COALESCE((SELECT MAX(id) FROM leads), 0),
  COALESCE((SELECT MAX(lead_id) FROM audit_log), 0),
  COALESCE((SELECT MAX(lead_id) FROM lead_trash), 0)) + 1)`;

function registerHistory(api, { db, q, audit }) {
  const cols = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const userName = (id) => (id ? (q.userById.get(id) || {}).name || 'someone' : null);

  /** Moves a lead and its whole history into the deleted list. */
  function trashLead(lead, actor) {
    db.transaction(() => {
      const row = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
      const its = db.prepare('SELECT * FROM interactions WHERE lead_id = ? ORDER BY id').all(lead.id);
      db.prepare(
        `INSERT OR REPLACE INTO lead_trash (lead_id, owner_id, business_name, city, area, deleted_at, deleted_by,
           lead_json, interactions_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(row.id, row.owner_id, row.business_name, row.city, row.area, U.nowIso(), actor.id,
        JSON.stringify(row), JSON.stringify(its));
      db.prepare('DELETE FROM leads WHERE id = ?').run(row.id); // its visits go with it
      audit(actor.id, 'lead.delete', `Deleted ${row.business_name}`, {
        lead: row.id,
        details: { salesperson: [userName(row.owner_id), null], visits: [its.length, null] },
      });
    })();
  }

  api.get('/trash', requireAdmin, (req, res) => {
    const rows = db
      .prepare(
        `SELECT t.lead_id, t.business_name, t.city, t.area, t.deleted_at, t.owner_id,
           o.name AS salesperson, d.name AS deleted_by_name, t.interactions_json
         FROM lead_trash t LEFT JOIN users o ON o.id = t.owner_id LEFT JOIN users d ON d.id = t.deleted_by
         ORDER BY t.deleted_at DESC`
      )
      .all();
    res.json({
      leads: rows.map(({ interactions_json: j, ...r }) => ({ ...r, visits: JSON.parse(j).filter((i) => i.kind !== 'note').length })),
    });
  });

  api.post('/trash/:id/restore', requireAdmin, (req, res) => {
    const t = db.prepare('SELECT * FROM lead_trash WHERE lead_id = ?').get(Number(req.params.id));
    if (!t) throw new HttpError(404, 'That lead is not in the deleted list.');
    const lead = JSON.parse(t.lead_json);
    const its = JSON.parse(t.interactions_json);
    const leadCols = cols('leads');
    const itCols = cols('interactions');
    const id = db.transaction(() => {
      const taken = db.prepare('SELECT 1 FROM leads WHERE id = ?').get(t.lead_id);
      const keys = leadCols.filter((c) => c in lead && !(c === 'id' && taken));
      const info = db
        .prepare(`INSERT INTO leads (${keys.join(', ')}) VALUES (${keys.map((k) => '@' + k).join(', ')})`)
        .run(Object.fromEntries(keys.map((k) => [k, lead[k]])));
      const newId = taken ? Number(info.lastInsertRowid) : t.lead_id;
      for (const it of its) {
        const k2 = itCols.filter((c) => c in it && c !== 'id');
        db.prepare(`INSERT INTO interactions (${k2.join(', ')}) VALUES (${k2.map((k) => '@' + k).join(', ')})`).run(
          Object.fromEntries(k2.map((k) => [k, k === 'lead_id' ? newId : it[k]]))
        );
      }
      db.prepare('DELETE FROM lead_trash WHERE lead_id = ?').run(t.lead_id);
      audit(req.user.id, 'lead.restore', `Restored ${t.business_name}`, { lead: newId });
      return newId;
    })();
    res.json({ lead: q.leadById.get(id) });
  });

  api.delete('/trash/:id', requireAdmin, (req, res) => {
    const t = db.prepare('SELECT lead_id, business_name FROM lead_trash WHERE lead_id = ?').get(Number(req.params.id));
    if (!t) throw new HttpError(404, 'That lead is not in the deleted list.');
    db.transaction(() => {
      db.prepare('DELETE FROM lead_trash WHERE lead_id = ?').run(t.lead_id);
      audit(req.user.id, 'lead.purge', `Deleted ${t.business_name} for good`, { lead: t.lead_id });
    })();
    res.json({ ok: true });
  });

  function entries(where, params, limit) {
    return db
      .prepare(
        `SELECT a.id, a.at, a.date, a.action, a.lead_id, a.summary, a.details,
           a.user_id, u.name AS user_name, a.subject_user_id, s.name AS subject_name,
           EXISTS (SELECT 1 FROM leads l WHERE l.id = a.lead_id) AS lead_exists,
           EXISTS (SELECT 1 FROM lead_trash t WHERE t.lead_id = a.lead_id) AS lead_deleted
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users s ON s.id = a.subject_user_id
         WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ?`
      )
      .all(...params, limit)
      .map((e) => ({ ...e, details: e.details ? JSON.parse(e.details) : null, lead_exists: !!e.lead_exists, lead_deleted: !!e.lead_deleted }));
  }

  api.get('/audit', requireAdmin, (req, res) => {
    const where = ['1 = 1'];
    const params = [];
    const person = Number(req.query.user);
    if (Number.isInteger(person) && person > 0) {
      where.push('(a.user_id = ? OR a.subject_user_id = ?)');
      params.push(person, person);
    }
    if (KINDS[req.query.kind]) where.push(`(${KINDS[req.query.kind]})`);
    const lead = Number(req.query.lead);
    if (Number.isInteger(lead) && lead > 0) {
      where.push('a.lead_id = ?');
      params.push(lead);
    }
    const before = Number(req.query.before);
    if (Number.isInteger(before) && before > 0) {
      where.push('a.id < ?');
      params.push(before);
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const rows = entries(where, params, limit + 1);
    res.json({ entries: rows.slice(0, limit), more: rows.length > limit });
  });

  /** The changes to one lead, for its page (admin only). */
  const leadChanges = (leadId) => entries(['a.lead_id = ?'], [leadId], 50);

  return { trashLead, leadChanges };
}

module.exports = { createAudit, registerHistory, NEXT_LEAD_ID, FIELD_LABELS, listWords };
