-- Two-step sign-in: an authenticator secret and hashed recovery codes per user, an account-wide requirement,
-- and a try counter on tokens for the sign-in challenge.
ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_pending TEXT;
ALTER TABLE users ADD COLUMN recovery TEXT;
ALTER TABLE orgs ADD COLUMN require_two_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tokens ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;
