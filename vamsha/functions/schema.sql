-- Vamsha D1 schema (database: vamsha-db, binding: VAMSHA_DB)
-- Created automatically by functions/api.js; kept here for reference/manual setup.
CREATE TABLE IF NOT EXISTS profiles (pid TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS pending (pending_id TEXT PRIMARY KEY, data TEXT NOT NULL, submitted_at TEXT);
CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT, action TEXT, timestamp TEXT, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
