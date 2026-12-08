ALTER TABLE orgs ADD COLUMN connect_account TEXT;
ALTER TABLE orgs ADD COLUMN connect_status TEXT;
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE fees (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, amount INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'other', sort INTEGER NOT NULL DEFAULT 0);
CREATE INDEX fees_org ON fees(org_id);
CREATE TABLE sales (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, space_id TEXT, buyer_name TEXT NOT NULL, buyer_email TEXT NOT NULL,
  items TEXT NOT NULL, total INTEGER NOT NULL, fee INTEGER NOT NULL DEFAULT 0, memo TEXT, add_holder INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', method TEXT, stripe_customer TEXT, stripe_invoice TEXT, number TEXT, invoice_url TEXT, invoice_pdf TEXT,
  due_at TEXT, paid_at TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX sales_org ON sales(org_id, created_at);
CREATE INDEX sales_invoice ON sales(stripe_invoice);
