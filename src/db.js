'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const MIGRATIONS = [
  // v1: initial schema
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    name          TEXT NOT NULL,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    mobile        TEXT,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('admin', 'sales')),
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE leads (
    id                 INTEGER PRIMARY KEY,
    owner_id           INTEGER NOT NULL REFERENCES users(id),
    business_name      TEXT NOT NULL,
    business_type      TEXT,
    status             TEXT NOT NULL DEFAULT 'new'
                       CHECK (status IN ('new', 'interested', 'converted', 'not_interested')),
    city               TEXT,
    area               TEXT,
    address            TEXT,
    latitude           REAL,
    longitude          REAL,
    owner_name         TEXT,
    owner_mobile       TEXT,
    manager_name       TEXT,
    manager_mobile     TEXT,
    staff_name         TEXT,
    staff_mobile       TEXT,
    next_followup_date TEXT,
    next_followup_type TEXT CHECK (next_followup_type IN ('visit', 'call')),
    next_followup_note TEXT,
    last_contact_date  TEXT,
    created_by         INTEGER REFERENCES users(id),
    created_date       TEXT NOT NULL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );
  CREATE INDEX leads_owner ON leads(owner_id);
  CREATE INDEX leads_followup ON leads(next_followup_date);
  CREATE INDEX leads_created ON leads(created_date);

  CREATE TABLE interactions (
    id                 INTEGER PRIMARY KEY,
    lead_id            INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    user_id            INTEGER NOT NULL REFERENCES users(id),
    kind               TEXT NOT NULL CHECK (kind IN ('visit', 'call', 'note')),
    date               TEXT NOT NULL,
    met_with           TEXT,
    met_name           TEXT,
    comment            TEXT,
    status_after       TEXT,
    next_followup_date TEXT,
    next_followup_type TEXT,
    next_followup_note TEXT,
    latitude           REAL,
    longitude          REAL,
    created_at         TEXT NOT NULL
  );
  CREATE INDEX interactions_lead ON interactions(lead_id);
  CREATE INDEX interactions_user_date ON interactions(user_id, date);
  `,

  // v2: salesperson's city, sub-area, business number, outlets, follow-up time,
  // and a longer pipeline (quotation sent, setup done). SQLite can't change a
  // CHECK constraint in place, so the leads table is rebuilt with its data.
  `
  ALTER TABLE users ADD COLUMN city TEXT;
  ALTER TABLE interactions ADD COLUMN next_followup_time TEXT;

  CREATE TABLE leads_v2 (
    id                 INTEGER PRIMARY KEY,
    owner_id           INTEGER NOT NULL REFERENCES users(id),
    business_name      TEXT NOT NULL,
    business_type      TEXT,
    outlets            INTEGER,
    status             TEXT NOT NULL DEFAULT 'new'
                       CHECK (status IN ('new', 'interested', 'quotation_sent', 'converted',
                                         'setup_done', 'not_interested')),
    city               TEXT,
    area               TEXT,
    sub_area           TEXT,
    address            TEXT,
    latitude           REAL,
    longitude          REAL,
    owner_name         TEXT,
    owner_mobile       TEXT,
    manager_name       TEXT,
    manager_mobile     TEXT,
    staff_name         TEXT,
    staff_mobile       TEXT,
    business_mobile    TEXT,
    next_followup_date TEXT,
    next_followup_time TEXT,
    next_followup_type TEXT CHECK (next_followup_type IN ('visit', 'call')),
    next_followup_note TEXT,
    last_contact_date  TEXT,
    created_by         INTEGER REFERENCES users(id),
    created_date       TEXT NOT NULL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );
  INSERT INTO leads_v2 (id, owner_id, business_name, business_type, status, city, area, address,
    latitude, longitude, owner_name, owner_mobile, manager_name, manager_mobile, staff_name,
    staff_mobile, next_followup_date, next_followup_type, next_followup_note, last_contact_date,
    created_by, created_date, created_at, updated_at)
  SELECT id, owner_id, business_name, business_type, status, city, area, address,
    latitude, longitude, owner_name, owner_mobile, manager_name, manager_mobile, staff_name,
    staff_mobile, next_followup_date, next_followup_type, next_followup_note, last_contact_date,
    created_by, created_date, created_at, updated_at
  FROM leads;
  DROP TABLE leads;
  ALTER TABLE leads_v2 RENAME TO leads;
  CREATE INDEX leads_owner ON leads(owner_id);
  CREATE INDEX leads_followup ON leads(next_followup_date);
  CREATE INDEX leads_created ON leads(created_date);
  CREATE INDEX leads_city_area ON leads(city, area);
  `,

  // v3: quotation amount (whole rupees) and why a lead said no. Both are also
  // kept on each visit so the history shows when a price changed.
  `
  ALTER TABLE leads ADD COLUMN quote_amount INTEGER;
  ALTER TABLE leads ADD COLUMN lost_reason TEXT;
  ALTER TABLE interactions ADD COLUMN quote_amount INTEGER;
  ALTER TABLE interactions ADD COLUMN lost_reason TEXT;
  `,

  // v4: the seven-stage pipeline. "new" becomes "visited", "setup_done" becomes
  // "onboarded", and "closing" is added. stage_since is the date a lead entered
  // its current stage; status_from records where each move started.
  `
  CREATE TABLE leads_v4 (
    id                 INTEGER PRIMARY KEY,
    owner_id           INTEGER NOT NULL REFERENCES users(id),
    business_name      TEXT NOT NULL,
    business_type      TEXT,
    outlets            INTEGER,
    status             TEXT NOT NULL DEFAULT 'visited'
                       CHECK (status IN ('visited', 'interested', 'quotation_sent', 'closing',
                                         'converted', 'onboarded', 'not_interested')),
    stage_since        TEXT,
    quote_amount       INTEGER,
    lost_reason        TEXT,
    city               TEXT,
    area               TEXT,
    sub_area           TEXT,
    address            TEXT,
    latitude           REAL,
    longitude          REAL,
    owner_name         TEXT,
    owner_mobile       TEXT,
    manager_name       TEXT,
    manager_mobile     TEXT,
    staff_name         TEXT,
    staff_mobile       TEXT,
    business_mobile    TEXT,
    next_followup_date TEXT,
    next_followup_time TEXT,
    next_followup_type TEXT CHECK (next_followup_type IN ('visit', 'call')),
    next_followup_note TEXT,
    last_contact_date  TEXT,
    created_by         INTEGER REFERENCES users(id),
    created_date       TEXT NOT NULL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );
  INSERT INTO leads_v4 (id, owner_id, business_name, business_type, outlets, status, quote_amount,
    lost_reason, city, area, sub_area, address, latitude, longitude, owner_name, owner_mobile,
    manager_name, manager_mobile, staff_name, staff_mobile, business_mobile, next_followup_date,
    next_followup_time, next_followup_type, next_followup_note, last_contact_date, created_by,
    created_date, created_at, updated_at)
  SELECT id, owner_id, business_name, business_type, outlets,
    CASE status WHEN 'new' THEN 'visited' WHEN 'setup_done' THEN 'onboarded' ELSE status END,
    quote_amount, lost_reason, city, area, sub_area, address, latitude, longitude, owner_name,
    owner_mobile, manager_name, manager_mobile, staff_name, staff_mobile, business_mobile,
    next_followup_date, next_followup_time, next_followup_type, next_followup_note,
    last_contact_date, created_by, created_date, created_at, updated_at
  FROM leads;
  DROP TABLE leads;
  ALTER TABLE leads_v4 RENAME TO leads;
  CREATE INDEX leads_owner ON leads(owner_id);
  CREATE INDEX leads_followup ON leads(next_followup_date);
  CREATE INDEX leads_created ON leads(created_date);
  CREATE INDEX leads_city_area ON leads(city, area);
  CREATE INDEX leads_status ON leads(status);

  UPDATE interactions
    SET status_after = CASE status_after WHEN 'new' THEN 'visited' ELSE 'onboarded' END
    WHERE status_after IN ('new', 'setup_done');
  ALTER TABLE interactions ADD COLUMN status_from TEXT;

  -- Best guess for existing leads: the first visit of the latest run in the current stage.
  UPDATE leads SET stage_since = COALESCE(
    (SELECT MIN(i.date) FROM interactions i
      WHERE i.lead_id = leads.id AND i.status_after = leads.status
        AND i.date >= COALESCE((SELECT MAX(j.date) FROM interactions j
          WHERE j.lead_id = leads.id AND j.status_after IS NOT NULL AND j.status_after != leads.status), '')),
    created_date);
  `,

  // v5: salespeople log in with mobile number + 6-digit PIN. Wrong PINs lock the account for a while.
  `
  ALTER TABLE users ADD COLUMN pin_hash TEXT;
  ALTER TABLE users ADD COLUMN pin_fails INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN pin_locked_until TEXT;
  `,

  // v6: each lock in a row lasts twice as long, so slow guessing gets nowhere.
  `
  ALTER TABLE users ADD COLUMN pin_locks INTEGER NOT NULL DEFAULT 0;
  `,

  // v7: who changed what (activity log), deleted leads kept for restore, and app settings.
  `
  CREATE TABLE audit_log (
    id              INTEGER PRIMARY KEY,
    at              TEXT NOT NULL,
    date            TEXT NOT NULL,
    user_id         INTEGER REFERENCES users(id),
    action          TEXT NOT NULL,
    lead_id         INTEGER,
    subject_user_id INTEGER REFERENCES users(id),
    summary         TEXT NOT NULL,
    details         TEXT
  );
  CREATE INDEX audit_at ON audit_log(at);
  CREATE INDEX audit_lead ON audit_log(lead_id);
  CREATE INDEX audit_user ON audit_log(user_id, at);

  -- A deleted lead and its history, stored whole so the admin can put it back.
  CREATE TABLE lead_trash (
    lead_id           INTEGER PRIMARY KEY,
    owner_id          INTEGER,
    business_name     TEXT NOT NULL,
    city              TEXT,
    area              TEXT,
    deleted_at        TEXT NOT NULL,
    deleted_by        INTEGER,
    lead_json         TEXT NOT NULL,
    interactions_json TEXT NOT NULL
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
  `,

  // v8: leads imported from a spreadsheet remember which import they came from, so one import
  // can be undone and reports don't count them as new leads added that day.
  `
  CREATE TABLE imports (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL,
    user_id   INTEGER REFERENCES users(id),
    file_name TEXT,
    added     INTEGER NOT NULL DEFAULT 0,
    skipped   INTEGER NOT NULL DEFAULT 0,
    undone_at TEXT
  );
  ALTER TABLE leads ADD COLUMN import_id INTEGER;
  CREATE INDEX leads_import ON leads(import_id);
  `,

  // v9: saves sent again after a dropped connection (or from a phone that was offline) are
  // recognised by their key and answered with the first result, so nothing is saved twice.
  `
  CREATE TABLE idempotency (
    user_id    INTEGER NOT NULL,
    key        TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status     INTEGER,
    body       TEXT,
    PRIMARY KEY (user_id, key)
  );
  `,

  // v10: reminders on the phone. Each phone that turned them on, and which reminders were
  // already sent, so a restart never sends one twice.
  `
  CREATE TABLE push_subs (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    origin     TEXT,
    created_at TEXT NOT NULL,
    last_ok_at TEXT,
    fails      INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX push_subs_user ON push_subs(user_id);
  CREATE TABLE reminders_sent (
    user_id INTEGER NOT NULL,
    key     TEXT NOT NULL,
    at      TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );
  `,

  // v11: whether a demo was given on a visit or call ('done' or 'not_done'; empty if not said).
  `
  ALTER TABLE interactions ADD COLUMN demo TEXT;
  `,

  // v12: "Visited" and "Interested" become one stage, In follow-up, kept as 'interested'.
  // History stays as it was recorded. A lead that went Visited -> Interested has been in
  // follow-up since its Visited run began: its latest move into Visited from another stage,
  // or else its first visit.
  `
  UPDATE leads SET stage_since = COALESCE(
      (SELECT MAX(i.date) FROM interactions i WHERE i.lead_id = leads.id AND i.status_after = 'visited'
         AND i.status_from IS NOT NULL AND i.status_from NOT IN ('visited', 'interested')),
      MIN(created_date, COALESCE((SELECT MIN(i.date) FROM interactions i WHERE i.lead_id = leads.id), created_date)))
    WHERE status = 'interested'
      AND (SELECT i.status_from FROM interactions i
           WHERE i.lead_id = leads.id AND i.status_after = 'interested'
             AND i.status_from IS NOT NULL AND i.status_from != 'interested'
           ORDER BY i.date DESC, i.id DESC LIMIT 1) = 'visited';
  UPDATE leads SET status = 'interested' WHERE status = 'visited';
  `,

  // v13: what the customer said on a visit or call ('ready', 'interested' or 'maybe'; later also
  // 'deciding', which needs no migration), which with
  // its date makes the lead Hot, Warm or Cold (see U.temperature). Existing leads start unrated.
  // (The stages 'converted' and 'onboarded' keep their keys; they are now called Setup and Converted.)
  `
  ALTER TABLE leads ADD COLUMN interest TEXT;
  ALTER TABLE leads ADD COLUMN interest_date TEXT;
  ALTER TABLE interactions ADD COLUMN interest TEXT;
  `,
];

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');

  // Foreign keys stay off while migrating: rebuilding a table must not
  // cascade-delete the rows that point at it (visit history).
  db.pragma('foreign_keys = OFF');
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      const broken = db.pragma('foreign_key_check');
      if (broken.length) throw new Error(`Migration ${v + 1} broke ${broken.length} references.`);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  db.pragma('foreign_keys = ON');
  return db;
}

module.exports = { openDb, MIGRATIONS };
