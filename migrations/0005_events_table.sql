CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  sid TEXT,
  probe INTEGER NOT NULL DEFAULT 0
);
