-- A sample grave someone edits becomes their own record: it stays when the sample is removed,
-- and only the sample names on it are taken away.
ALTER TABLE spaces ADD COLUMN from_sample INTEGER NOT NULL DEFAULT 0;

-- Sample graves already edited before this change become their editors' records too.
UPDATE spaces SET from_sample = 1,
  source = 'Edited by ' || (SELECT e.actor FROM events e WHERE e.entity = 'space' AND e.entity_id = spaces.id AND e.action = 'updated' ORDER BY e.id DESC LIMIT 1) || ', started as sample data'
WHERE source = 'Sample data'
  AND EXISTS (SELECT 1 FROM events e WHERE e.entity = 'space' AND e.entity_id = spaces.id AND e.action = 'updated');

-- When each person last used the app (updated at most every five minutes).
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
