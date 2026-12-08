CREATE TABLE directory (gnis_id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, state TEXT NOT NULL, county TEXT NOT NULL, county_slug TEXT NOT NULL, township TEXT, near TEXT, near_kind TEXT, near_mi REAL, lat REAL NOT NULL, lng REAL NOT NULL, elev_ft INTEGER, quad TEXT);
CREATE UNIQUE INDEX directory_path ON directory(state, county_slug, slug);
CREATE INDEX directory_geo ON directory(state, lat, lng);
CREATE INDEX directory_name ON directory(name);
ALTER TABLE cemeteries ADD COLUMN gnis_id INTEGER;
CREATE INDEX cemeteries_gnis ON cemeteries(gnis_id);
