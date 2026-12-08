CREATE TABLE tokens (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX tokens_user ON tokens(user_id, kind, created_at);
ALTER TABLE users ADD COLUMN email_verified_at TEXT;
CREATE TABLE notices (org_id TEXT NOT NULL, kind TEXT NOT NULL, sent_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (org_id, kind));
ALTER TABLE users ADD COLUMN invite_pending INTEGER NOT NULL DEFAULT 0;
