-- Shades Oman CRM — Embedded SQLite 3 Schema (WAL Mode)
-- -----------------------------------------------------------------------------
-- Mirrors `server/store.py` 1-to-1. Safe to execute repeatedly (idempotent).
-- Initialize in one step with:
--     python3 database/init_db.py
-- Or directly with the sqlite3 CLI:
--     mkdir -p var/uploads var/backups && sqlite3 var/crm.sqlite < database/schema.sql
-- -----------------------------------------------------------------------------

PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA temp_store=MEMORY;
PRAGMA cache_size=-16000;
PRAGMA busy_timeout=5000;

-- Versioned document store for all 16 CRM collections:
--   jobs, stages, costs, payments, suppliers, materials, requests, log,
--   roles, members, meta, cash, cashbooks, receipts, extras, variances
CREATE TABLE IF NOT EXISTS docs(
    path TEXT PRIMARY KEY,
    coll TEXT,
    id TEXT,
    data TEXT,
    deleted INT,
    rev INT
);

CREATE INDEX IF NOT EXISTS docs_rev ON docs(rev);
CREATE INDEX IF NOT EXISTS docs_coll ON docs(coll);

-- User accounts (PBKDF2-HMAC-SHA256, 600,000 iterations)
CREATE TABLE IF NOT EXISTS users(
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE COLLATE NOCASE,
    name TEXT,
    pw TEXT,
    is_admin INT,
    active INT,
    created TEXT
);

-- Server-side HTTP sessions (90-day sliding expiry, HttpOnly + SameSite=Lax)
CREATE TABLE IF NOT EXISTS sessions(
    token TEXT PRIMARY KEY,
    user_id TEXT,
    expires REAL
);

-- Immutable write audit log
CREATE TABLE IF NOT EXISTS audit(
    n INTEGER PRIMARY KEY,
    at TEXT,
    user_id TEXT,
    op TEXT,
    path TEXT,
    before TEXT,
    after TEXT
);
