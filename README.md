# Tamer Proje — Embassy Translator Registry (`Registratúrny denník` / `Kayıt Defteri`)

Desktop application for an official embassy translator built with Electron and local SQLite (via Node's built-in `node:sqlite`, requiring zero native module rebuilds or Docker on the user's computer).

## Features

- **All 14 Slovak registry columns** (`Poradové číslo` through `Lehota uloženia`), with a 1-to-many structure for numbered documents (`Číslo spisu` + `Vec`) per entry.
- **`YY0000` yearly document numbering** (`260001`–`269999` for 2026, `270001`–`279999` for 2027, etc.) with automatic year rollover and continuous Col 1 serial numbering.
- **Per-document author tracking (`Ekleyen` / `Pridal`)** showing who added each document, with click-to-filter and author filter dropdown.
- **Bilingual UI**: instant **Turkish (`TR`)** and **Slovak (`SK`)** switching, plus optional bilingual column header subtitles.
- **First-usage account setup & login**: single account name + `scrypt`-salted password hashing, session lock/sign-out, and password change.
- **Search, filters & quick entry**: search across serial #, document #, client name, document type, agency (`Adresát`), author, and phone/mark; quick-pick chips for common document types.
- **Backup & Excel export**: 1-click online SQLite `.db` backup, UTF-8 BOM `.csv` export (Excel-ready for Turkish & Slovak characters), and direct folder access to open the SQLite file in **Beekeeper Studio**.

## Scripts

```bash
npm install
npm run dev     # Live-reload UI & auto-restart on main/DB changes
npm start       # Launch Electron app normally
npm run seed    # Create tables and insert idempotent sample data
npm test        # Run automated repository tests
```

## Project structure

```text
db/
├── schema.sql               Canonical SQLite schema (Beekeeper Studio compatible)
└── seed.sql                 Idempotent anonymized sample data
scripts/
├── dev.js                   Dev watcher (UI live-reload + main/DB auto-restart)
└── seed.js                  CLI script to seed the local SQLite database
src/
├── main.js                  Electron main process & authenticated IPC handlers
├── preload.js               Secure contextBridge API
├── db/
│   ├── index.js             Repository factory (ready for future remote DB adapter)
│   └── sqliteRepository.js  SQLite implementation using built-in node:sqlite
└── renderer/
    ├── index.html           Auth, table, entry modal, and settings UI
    ├── i18n.js              Turkish & Slovak translations
    ├── renderer.js          UI state & event handling
    └── styles.css           Archival light theme
tests/
└── repository.test.js       Automated auth, CRUD, YY0000, author, backup & CSV tests
```
