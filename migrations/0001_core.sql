CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, google_sub TEXT UNIQUE NOT NULL, email TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, credits INTEGER NOT NULL, price_usd REAL NOT NULL);
INSERT OR IGNORE INTO plans (id, credits, price_usd) VALUES ('single', 3, 2.99), ('starter', 15, 9.99), ('plus', 50, 24.99), ('max', 150, 59.99);
