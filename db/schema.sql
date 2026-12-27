-- Embassy Translator Registry Logbook (Registratúrny denník)
-- SQLite Schema — compatible with Beekeeper Studio and Node built-in node:sqlite
-- Numbering policy: Continuous (no yearly reset) for serial_number and document_number.

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'translator',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Main logbook table representing all 14 official Slovak registry columns
-- (Columns 5 & 6 are stored as 1-to-many rows in entry_documents)
CREATE TABLE IF NOT EXISTS registry_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial_number INTEGER NOT NULL UNIQUE,          -- Col 1:  Poradové číslo
  date_received TEXT NOT NULL,                    -- Col 2:  Dátum prijatia (YYYY-MM-DD)
  sender_name TEXT NOT NULL,                      -- Col 3:  Odosielateľ (Name)
  sender_details TEXT NOT NULL DEFAULT '',        -- Col 3:  Odosielateľ (City / DOB / extra note)
  date_sent_by_sender TEXT NOT NULL DEFAULT '',   -- Col 4:  Dátum odoslania od odosielateľa
  processor TEXT NOT NULL DEFAULT '',             -- Col 7:  Spracovateľ
  date_handed_over TEXT NOT NULL DEFAULT '',      -- Col 8:  Dátum odovzdania na spracovanie
  date_completed TEXT NOT NULL DEFAULT '',        -- Col 9:  Dátum vybavenia
  addressee TEXT NOT NULL DEFAULT '',             -- Col 10: Adresát (Agency / contact)
  completion_method TEXT NOT NULL DEFAULT '',     -- Col 11: Spôsob vybavenia
  registry_mark TEXT NOT NULL DEFAULT '',         -- Col 12: Registr. značka (Phone / filing code)
  archival_value TEXT NOT NULL DEFAULT '',        -- Col 13: Znak hodnoty
  retention_period TEXT NOT NULL DEFAULT '',      -- Col 14: Lehota uloženia
  notes TEXT NOT NULL DEFAULT '',                 -- Internal optional note
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Individual numbered documents / translations belonging to a registry entry
CREATE TABLE IF NOT EXISTS entry_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES registry_entries(id) ON DELETE CASCADE,
  document_number INTEGER NOT NULL UNIQUE,        -- Col 5: Číslo spisu odosielateľa
  subject TEXT NOT NULL,                          -- Col 6: Vec (Document type / subject)
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_entries_date_received ON registry_entries(date_received DESC);
CREATE INDEX IF NOT EXISTS idx_entries_sender_name ON registry_entries(sender_name);
CREATE INDEX IF NOT EXISTS idx_entries_addressee ON registry_entries(addressee);
CREATE INDEX IF NOT EXISTS idx_documents_entry_id ON entry_documents(entry_id);
CREATE INDEX IF NOT EXISTS idx_documents_subject ON entry_documents(subject);
CREATE INDEX IF NOT EXISTS idx_documents_created_by ON entry_documents(created_by);
