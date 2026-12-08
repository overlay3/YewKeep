-- Certificates of burial rights: a number on each rights holder, numbered per cemetery, and the wording each cemetery prints.
ALTER TABLE holders ADD COLUMN certificate TEXT;
ALTER TABLE holders ADD COLUMN certificate_on TEXT;
ALTER TABLE cemeteries ADD COLUMN cert_next INTEGER NOT NULL DEFAULT 1;
ALTER TABLE cemeteries ADD COLUMN cert_terms TEXT;
CREATE INDEX holders_certificate ON holders(certificate);
