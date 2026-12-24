-- Backend tables for the site's own Worker: sessions (created by the
-- platform's auth kit if missing), page credits, OMR result files,
-- contact messages and the analytics event sink.
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_sub TEXT NOT NULL,
  user_email TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_credits (
  user_sub TEXT NOT NULL,
  pages INTEGER NOT NULL,
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_credits_user ON shipsite_credits (user_sub);
CREATE TABLE IF NOT EXISTS shipsite_credit_ledger (
  id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_tmp_files (
  id TEXT NOT NULL,
  format TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes BLOB NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (id, format)
);
CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT NOT NULL DEFAULT ''
);
