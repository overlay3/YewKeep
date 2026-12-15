-- Email-first sign-up and sign-in links.
-- pw_set: 0 for people who sign in only with emailed links (no password chosen yet).
ALTER TABLE users ADD COLUMN pw_set INTEGER NOT NULL DEFAULT 1;
-- Invited people haven't chosen a password until they accept.
UPDATE users SET pw_set = 0 WHERE invite_pending = 1;
-- A sign-in email carries a link and a six-digit code; only a hash of the code is kept (tries already counts wrong codes).
ALTER TABLE tokens ADD COLUMN code_hash TEXT;
