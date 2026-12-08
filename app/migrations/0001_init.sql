-- Cemetery operations app, first schema. Every table is scoped by org_id.
CREATE TABLE orgs (id TEXT PRIMARY KEY, name TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'trial', trial_ends TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE users (id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id), email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'clerk', pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE TABLE cemeteries (id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id), name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE spaces (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, cemetery_id TEXT NOT NULL REFERENCES cemeteries(id),
  label TEXT NOT NULL, section TEXT, lot TEXT, space TEXT,
  status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('available','rights','interred','unknown')),
  capacity INTEGER NOT NULL DEFAULT 1, notes TEXT, source TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (cemetery_id, label));
CREATE INDEX spaces_org ON spaces(org_id, cemetery_id);
CREATE TABLE holders (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, space_id TEXT NOT NULL REFERENCES spaces(id), name TEXT NOT NULL, since TEXT, ended TEXT, source TEXT);
CREATE TABLE interments (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, space_id TEXT NOT NULL REFERENCES spaces(id), name TEXT NOT NULL, born TEXT, died TEXT, interred_on TEXT, level INTEGER, source TEXT);
CREATE TABLE requests (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, cemetery_id TEXT NOT NULL, space_id TEXT REFERENCES spaces(id),
  from_name TEXT NOT NULL, deceased TEXT, kind TEXT NOT NULL DEFAULT 'opening', requested_for TEXT NOT NULL,
  permit TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','approved','declined')),
  decline_reason TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE work_orders (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, number INTEGER NOT NULL, request_id TEXT UNIQUE REFERENCES requests(id),
  space_id TEXT REFERENCES spaces(id), kind TEXT NOT NULL, scheduled_for TEXT, instructions TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','opened','closed','flagged','posted')),
  crew_note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT);
CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')), actor TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT, action TEXT NOT NULL, detail TEXT);
CREATE INDEX events_org ON events(org_id, id);
CREATE TABLE imports (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, cemetery_id TEXT NOT NULL, filename TEXT, status TEXT NOT NULL DEFAULT 'dry', summary TEXT, rows TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
