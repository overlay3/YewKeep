CREATE TABLE leads (id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT, question TEXT, transcript TEXT, page TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE chat_hits (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX chat_hits_ip ON chat_hits(ip, at);
