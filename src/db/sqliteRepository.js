const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync, backup } = require('node:sqlite');

function getYearDocRange(dateStr) {
  let year = new Date().getFullYear();
  if (typeof dateStr === 'string') {
    const match = dateStr.trim().match(/^(\d{4})/);
    if (match) {
      const parsed = Number(match[1]);
      if (parsed >= 2000 && parsed <= 2099) {
        year = parsed;
      }
    }
  }
  const base = (year % 100) * 10000;
  return { year, min: base + 1, max: base + 9999 };
}

function getDefaultInitialDocumentNumber() {
  return getYearDocRange().min;
}

const DEFAULT_SETTINGS = {
  language: 'tr',
  bilingualHeaders: true,
  columnMode: 'compact', // 'compact' | 'all'
  initialSerialNumber: 1,
  initialDocumentNumber: getDefaultInitialDocumentNumber()
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function createAppError(code, message, details = null) {
  const err = new Error(message);
  err.code = code;
  if (details) err.details = details;
  return err;
}

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parsePositiveInt(value, fieldCode) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw createAppError('VALIDATION_ERROR', `Invalid positive integer for ${fieldCode}`, {
      field: fieldCode
    });
  }
  return num;
}

function sanitizeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

class SqliteRegistryRepository {
  constructor(dbPath, schemaPath) {
    this.dbPath = dbPath;
    this.schemaPath = schemaPath || path.join(__dirname, '..', '..', 'db', 'schema.sql');
    this.db = null;
  }

  init() {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');

    const schemaSql = fs.readFileSync(this.schemaPath, 'utf8');
    this._migrateEntryDocumentsTableBeforeIndexes();
    this.db.exec(schemaSql);
    this._migrateLegacyUsersTable();
    this._migrateEntryDocumentsTable();
    return this;
  }

  _migrateEntryDocumentsTableBeforeIndexes() {
    const tableExists = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='entry_documents'")
      .get();
    if (!tableExists) return;

    const columns = this.db.prepare('PRAGMA table_info(entry_documents)').all().map((c) => c.name);
    if (!columns.includes('created_by')) {
      this.db.exec(
        'ALTER TABLE entry_documents ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;'
      );
      this.db.exec(`
        UPDATE entry_documents
        SET created_by = (
          SELECT e.created_by FROM registry_entries e WHERE e.id = entry_documents.entry_id
        )
        WHERE created_by IS NULL;
      `);
    }
    if (!columns.includes('created_at')) {
      this.db.exec('ALTER TABLE entry_documents ADD COLUMN created_at TEXT;');
      this.db.exec(
        "UPDATE entry_documents SET created_at = datetime('now') WHERE created_at IS NULL;"
      );
    }
  }

  _migrateEntryDocumentsTable() {
    this.db.exec(
      'CREATE INDEX IF NOT EXISTS idx_documents_created_by ON entry_documents(created_by);'
    );
  }

  _migrateLegacyUsersTable() {
    const columns = this.db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (columns.includes('account_name') || !columns.includes('username')) {
      return;
    }

    this.db.exec('PRAGMA foreign_keys = OFF;');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          account_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'translator',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_login_at TEXT
        );
        INSERT INTO users_new (id, account_name, password_hash, role, created_at, last_login_at)
        SELECT id, COALESCE(NULLIF(TRIM(full_name), ''), username), password_hash, role, created_at, last_login_at
        FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  getDatabaseInfo() {
    let sizeBytes = 0;
    try {
      sizeBytes = fs.statSync(this.dbPath).size;
    } catch {
      sizeBytes = 0;
    }
    return {
      engine: 'sqlite',
      path: this.dbPath,
      sizeBytes
    };
  }

  // ---------- Settings ----------

  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM app_settings').all();
    const map = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }
    return {
      language: map.language === 'sk' ? 'sk' : DEFAULT_SETTINGS.language,
      bilingualHeaders:
        map.bilingualHeaders !== undefined
          ? map.bilingualHeaders === 'true'
          : DEFAULT_SETTINGS.bilingualHeaders,
      columnMode: map.columnMode === 'all' ? 'all' : DEFAULT_SETTINGS.columnMode,
      initialSerialNumber:
        Number.isInteger(Number(map.initialSerialNumber)) && Number(map.initialSerialNumber) > 0
          ? Number(map.initialSerialNumber)
          : DEFAULT_SETTINGS.initialSerialNumber,
      initialDocumentNumber:
        Number.isInteger(Number(map.initialDocumentNumber)) &&
        Number(map.initialDocumentNumber) > 0
          ? Number(map.initialDocumentNumber)
          : getDefaultInitialDocumentNumber()
    };
  }

  updateSettings(partial) {
    const allowedKeys = [
      'language',
      'bilingualHeaders',
      'columnMode',
      'initialSerialNumber',
      'initialDocumentNumber'
    ];
    const upsert = this.db.prepare(`
      INSERT INTO app_settings (key, value)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const key of allowedKeys) {
        if (partial[key] === undefined) continue;
        if (key === 'language' && !['tr', 'sk'].includes(partial[key])) continue;
        if (key === 'columnMode' && !['compact', 'all'].includes(partial[key])) continue;
        if (key === 'initialSerialNumber' || key === 'initialDocumentNumber') {
          const parsed = parsePositiveInt(partial[key], key);
          upsert.run(key, String(parsed));
          continue;
        }
        upsert.run(key, String(partial[key]));
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getSettings();
  }

  // ---------- Auth ----------

  hasUsers() {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM users').get();
    return Number(row.count) > 0;
  }

  registerFirstUser({ accountName, password, initialSerialNumber, initialDocumentNumber }) {
    if (this.hasUsers()) {
      throw createAppError('ALREADY_INITIALIZED', 'An account already exists.');
    }

    const cleanAccountName = cleanText(accountName);
    if (!cleanAccountName || cleanAccountName.length < 2) {
      throw createAppError('VALIDATION_ERROR', 'Account name must be at least 2 characters.', {
        field: 'accountName'
      });
    }
    if (!password || String(password).length < 4) {
      throw createAppError('VALIDATION_ERROR', 'Password must be at least 4 characters.', {
        field: 'password'
      });
    }

    const passwordHash = hashPassword(String(password));
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.db
        .prepare(
          `INSERT INTO users (account_name, password_hash, role, last_login_at)
           VALUES (?, ?, 'translator', datetime('now'))`
        )
        .run(cleanAccountName, passwordHash);

      const upsert = this.db.prepare(`
        INSERT INTO app_settings (key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `);

      if (initialSerialNumber !== undefined && initialSerialNumber !== '') {
        const parsed = parsePositiveInt(initialSerialNumber, 'initialSerialNumber');
        upsert.run('initialSerialNumber', String(parsed));
      }
      if (initialDocumentNumber !== undefined && initialDocumentNumber !== '') {
        const parsed = parsePositiveInt(initialDocumentNumber, 'initialDocumentNumber');
        upsert.run('initialDocumentNumber', String(parsed));
      }

      this.db.exec('COMMIT');

      const user = this.db
        .prepare('SELECT id, account_name, role, created_at, last_login_at FROM users WHERE id = ?')
        .get(result.lastInsertRowid);

      return this._formatUser(user);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw this._mapSqliteError(err);
    }
  }

  authenticate({ accountName, password }) {
    const cleanAccountName = cleanText(accountName);
    if (!cleanAccountName || !password) {
      throw createAppError('INVALID_CREDENTIALS', 'Invalid account name or password.');
    }

    const row = this.db
      .prepare('SELECT * FROM users WHERE account_name = ? COLLATE NOCASE')
      .get(cleanAccountName);

    if (!row || !verifyPassword(String(password), row.password_hash)) {
      throw createAppError('INVALID_CREDENTIALS', 'Invalid account name or password.');
    }

    this.db
      .prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
      .run(row.id);

    const updated = this.db
      .prepare('SELECT id, account_name, role, created_at, last_login_at FROM users WHERE id = ?')
      .get(row.id);

    return this._formatUser(updated);
  }

  changePassword(userId, { currentPassword, newPassword }) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!row) {
      throw createAppError('NOT_FOUND', 'User not found.');
    }
    if (!verifyPassword(String(currentPassword || ''), row.password_hash)) {
      throw createAppError('INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }
    if (!newPassword || String(newPassword).length < 4) {
      throw createAppError('VALIDATION_ERROR', 'New password must be at least 4 characters.', {
        field: 'newPassword'
      });
    }

    const nextHash = hashPassword(String(newPassword));
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, userId);
    return { ok: true };
  }

  _formatUser(row) {
    return {
      id: Number(row.id),
      accountName: row.account_name,
      role: row.role,
      createdAt: row.created_at,
      lastLoginAt: row.last_login_at
    };
  }

  // ---------- Registry Entries ----------

  getNextNumbers(dateReceived = null) {
    const settings = this.getSettings();
    const maxEntry = this.db
      .prepare('SELECT MAX(serial_number) AS max_serial FROM registry_entries')
      .get();

    const nextSerialNumber =
      maxEntry.max_serial !== null
        ? Math.max(Number(maxEntry.max_serial) + 1, settings.initialSerialNumber)
        : settings.initialSerialNumber;

    // YY0000 architecture: YY0001..YY9999 per year (e.g., 260001 for 2026, 270001 for 2027)
    const { min: yearMin, max: yearMax } = getYearDocRange(dateReceived);
    const maxDocInYear = this.db
      .prepare(
        'SELECT MAX(document_number) AS max_doc FROM entry_documents WHERE document_number BETWEEN ? AND ?'
      )
      .get(yearMin, yearMax);

    const seedInYear =
      settings.initialDocumentNumber >= yearMin && settings.initialDocumentNumber <= yearMax
        ? settings.initialDocumentNumber
        : yearMin;

    const nextDocumentNumber =
      maxDocInYear.max_doc !== null
        ? Math.max(Number(maxDocInYear.max_doc) + 1, seedInYear)
        : seedInYear;

    return { nextSerialNumber, nextDocumentNumber };
  }

  _buildEntriesWhere(filters = {}) {
    const where = [];
    const params = [];

    const q = cleanText(filters.q);
    if (q) {
      const like = `%${q}%`;
      where.push(`(
        CAST(e.serial_number AS TEXT) LIKE ?
        OR e.date_received LIKE ?
        OR e.sender_name LIKE ?
        OR e.sender_details LIKE ?
        OR e.addressee LIKE ?
        OR e.registry_mark LIKE ?
        OR e.processor LIKE ?
        OR e.notes LIKE ?
        OR COALESCE(eu.account_name, '') LIKE ?
        OR EXISTS (
          SELECT 1 FROM entry_documents d
          LEFT JOIN users du ON du.id = d.created_by
          WHERE d.entry_id = e.id
            AND (
              CAST(d.document_number AS TEXT) LIKE ?
              OR d.subject LIKE ?
              OR COALESCE(du.account_name, '') LIKE ?
            )
        )
      )`);
      params.push(like, like, like, like, like, like, like, like, like, like, like, like);
    }

    const dateFrom = cleanText(filters.dateFrom);
    if (dateFrom) {
      where.push('e.date_received >= ?');
      params.push(dateFrom);
    }

    const dateTo = cleanText(filters.dateTo);
    if (dateTo) {
      where.push('e.date_received <= ?');
      params.push(dateTo);
    }

    const senderName = cleanText(filters.senderName);
    if (senderName) {
      where.push('e.sender_name = ? COLLATE NOCASE');
      params.push(senderName);
    }

    const addressee = cleanText(filters.addressee);
    if (addressee) {
      where.push('e.addressee = ? COLLATE NOCASE');
      params.push(addressee);
    }

    const subject = cleanText(filters.subject);
    if (subject) {
      where.push(`EXISTS (
        SELECT 1 FROM entry_documents d
        WHERE d.entry_id = e.id AND d.subject = ? COLLATE NOCASE
      )`);
      params.push(subject);
    }

    const addedBy = cleanText(filters.addedBy);
    if (addedBy) {
      where.push(`(
        EXISTS (
          SELECT 1 FROM entry_documents d
          JOIN users du ON du.id = d.created_by
          WHERE d.entry_id = e.id AND du.account_name = ? COLLATE NOCASE
        )
        OR eu.account_name = ? COLLATE NOCASE
      )`);
      params.push(addedBy, addedBy);
    }

    const sortDir = filters.sortDir === 'asc' ? 'ASC' : 'DESC';
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return { whereSql, params, sortDir };
  }

  _fetchDocumentsForEntries(entryIds) {
    const docsByEntry = new Map();
    if (!entryIds || entryIds.length === 0) return docsByEntry;

    // Chunk IN (...) parameters well below SQLite's variable limit
    const CHUNK_SIZE = 500;
    for (let i = 0; i < entryIds.length; i += CHUNK_SIZE) {
      const chunk = entryIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const docs = this.db
        .prepare(
          `SELECT d.*, du.account_name AS created_by_name
           FROM entry_documents d
           LEFT JOIN users du ON du.id = d.created_by
           WHERE d.entry_id IN (${placeholders})
           ORDER BY d.entry_id ASC, d.sort_order ASC, d.document_number ASC`
        )
        .all(...chunk);

      for (const doc of docs) {
        const eid = Number(doc.entry_id);
        if (!docsByEntry.has(eid)) docsByEntry.set(eid, []);
        docsByEntry.get(eid).push({
          id: Number(doc.id),
          entryId: eid,
          documentNumber: Number(doc.document_number),
          subject: doc.subject,
          sortOrder: Number(doc.sort_order),
          createdBy: doc.created_by ? Number(doc.created_by) : null,
          createdByName: doc.created_by_name || '',
          createdAt: doc.created_at || ''
        });
      }
    }

    return docsByEntry;
  }

  listEntries(filters = {}) {
    const { whereSql, params, sortDir } = this._buildEntriesWhere(filters);

    const entries = this.db
      .prepare(
        `SELECT e.*, eu.account_name AS created_by_name
         FROM registry_entries e
         LEFT JOIN users eu ON eu.id = e.created_by
         ${whereSql}
         ORDER BY e.serial_number ${sortDir}, e.id ${sortDir}`
      )
      .all(...params);

    if (entries.length === 0) return [];

    const entryIds = entries.map((e) => Number(e.id));
    const docsByEntry = this._fetchDocumentsForEntries(entryIds);

    return entries.map((row) => this._formatEntry(row, docsByEntry.get(Number(row.id)) || []));
  }

  listEntriesPage(filters = {}) {
    const { whereSql, params, sortDir } = this._buildEntriesWhere(filters);
    const rawSize = Number(filters.pageSize);
    const pageSize =
      Number.isInteger(rawSize) && rawSize > 0 && rawSize <= 500 ? rawSize : 50;

    const totalEntries = Number(
      this.db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM registry_entries e
           LEFT JOIN users eu ON eu.id = e.created_by
           ${whereSql}`
        )
        .get(...params).c
    );

    const totalDocuments = Number(
      this.db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM entry_documents d
           JOIN registry_entries e ON e.id = d.entry_id
           LEFT JOIN users eu ON eu.id = e.created_by
           ${whereSql}`
        )
        .get(...params).c
    );

    const totalPages = Math.max(1, Math.ceil(totalEntries / pageSize));
    const rawPage = Number(filters.page);
    const page =
      Number.isInteger(rawPage) && rawPage >= 1 ? Math.min(rawPage, totalPages) : 1;
    const offset = (page - 1) * pageSize;

    if (totalEntries === 0) {
      return { items: [], totalEntries: 0, totalDocuments: 0, page: 1, pageSize, totalPages: 1 };
    }

    const entries = this.db
      .prepare(
        `SELECT e.*, eu.account_name AS created_by_name
         FROM registry_entries e
         LEFT JOIN users eu ON eu.id = e.created_by
         ${whereSql}
         ORDER BY e.serial_number ${sortDir}, e.id ${sortDir}
         LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    const entryIds = entries.map((e) => Number(e.id));
    const docsByEntry = this._fetchDocumentsForEntries(entryIds);
    const items = entries.map((row) =>
      this._formatEntry(row, docsByEntry.get(Number(row.id)) || [])
    );

    return { items, totalEntries, totalDocuments, page, pageSize, totalPages };
  }

  getEntryById(entryId) {
    const id = parsePositiveInt(entryId, 'id');
    const row = this.db
      .prepare(
        `SELECT e.*, eu.account_name AS created_by_name
         FROM registry_entries e
         LEFT JOIN users eu ON eu.id = e.created_by
         WHERE e.id = ?`
      )
      .get(id);
    if (!row) return null;

    const docs = this.db
      .prepare(
        `SELECT d.*, du.account_name AS created_by_name
         FROM entry_documents d
         LEFT JOIN users du ON du.id = d.created_by
         WHERE d.entry_id = ?
         ORDER BY d.sort_order ASC, d.document_number ASC`
      )
      .all(id)
      .map((doc) => ({
        id: Number(doc.id),
        entryId: Number(doc.entry_id),
        documentNumber: Number(doc.document_number),
        subject: doc.subject,
        sortOrder: Number(doc.sort_order),
        createdBy: doc.created_by ? Number(doc.created_by) : null,
        createdByName: doc.created_by_name || '',
        createdAt: doc.created_at || ''
      }));

    return this._formatEntry(row, docs);
  }

  createEntry(payload, userId = null) {
    const data = this._validateEntryPayload(payload);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insertEntry = this.db.prepare(`
        INSERT INTO registry_entries (
          serial_number,
          date_received,
          sender_name,
          sender_details,
          date_sent_by_sender,
          processor,
          date_handed_over,
          date_completed,
          addressee,
          completion_method,
          registry_mark,
          archival_value,
          retention_period,
          notes,
          created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const res = insertEntry.run(
        data.serialNumber,
        data.dateReceived,
        data.senderName,
        data.senderDetails,
        data.dateSentBySender,
        data.processor,
        data.dateHandedOver,
        data.dateCompleted,
        data.addressee,
        data.completionMethod,
        data.registryMark,
        data.archivalValue,
        data.retentionPeriod,
        data.notes,
        userId
      );

      const entryId = Number(res.lastInsertRowid);
      const insertDoc = this.db.prepare(`
        INSERT INTO entry_documents (entry_id, document_number, subject, sort_order, created_by)
        VALUES (?, ?, ?, ?, ?)
      `);

      data.documents.forEach((doc, idx) => {
        insertDoc.run(entryId, doc.documentNumber, doc.subject, idx, userId);
      });

      this.db.exec('COMMIT');
      return this.getEntryById(entryId);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw this._mapSqliteError(err);
    }
  }

  updateEntry(entryId, payload, userId = null) {
    const id = parsePositiveInt(entryId, 'id');
    const existing = this.db.prepare('SELECT id, created_by FROM registry_entries WHERE id = ?').get(id);
    if (!existing) {
      throw createAppError('NOT_FOUND', 'Registry entry not found.');
    }

    const data = this._validateEntryPayload(payload);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existingDocs = this.db
        .prepare('SELECT id, document_number, created_by, created_at FROM entry_documents WHERE entry_id = ?')
        .all(id);
      const byDocId = new Map(existingDocs.map((d) => [Number(d.id), d]));
      const byDocNum = new Map(existingDocs.map((d) => [Number(d.document_number), d]));

      this.db
        .prepare(`
          UPDATE registry_entries
          SET
            serial_number = ?,
            date_received = ?,
            sender_name = ?,
            sender_details = ?,
            date_sent_by_sender = ?,
            processor = ?,
            date_handed_over = ?,
            date_completed = ?,
            addressee = ?,
            completion_method = ?,
            registry_mark = ?,
            archival_value = ?,
            retention_period = ?,
            notes = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(
          data.serialNumber,
          data.dateReceived,
          data.senderName,
          data.senderDetails,
          data.dateSentBySender,
          data.processor,
          data.dateHandedOver,
          data.dateCompleted,
          data.addressee,
          data.completionMethod,
          data.registryMark,
          data.archivalValue,
          data.retentionPeriod,
          data.notes,
          id
        );

      this.db.prepare('DELETE FROM entry_documents WHERE entry_id = ?').run(id);

      const insertDoc = this.db.prepare(`
        INSERT INTO entry_documents (entry_id, document_number, subject, sort_order, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
      `);

      data.documents.forEach((doc, idx) => {
        const prev =
          (doc.id ? byDocId.get(doc.id) : null) || byDocNum.get(doc.documentNumber) || null;
        const docCreator = prev ? prev.created_by : userId;
        const docCreatedAt = prev ? prev.created_at : null;
        insertDoc.run(id, doc.documentNumber, doc.subject, idx, docCreator, docCreatedAt);
      });

      this.db.exec('COMMIT');
      return this.getEntryById(id);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw this._mapSqliteError(err);
    }
  }

  deleteEntry(entryId) {
    const id = parsePositiveInt(entryId, 'id');
    const result = this.db.prepare('DELETE FROM registry_entries WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw createAppError('NOT_FOUND', 'Registry entry not found.');
    }
    return { deleted: true, id };
  }

  getStats() {
    const totalEntries = Number(
      this.db.prepare('SELECT COUNT(*) AS c FROM registry_entries').get().c
    );
    const totalDocuments = Number(
      this.db.prepare('SELECT COUNT(*) AS c FROM entry_documents').get().c
    );
    const now = new Date();
    const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const thisMonthEntries = Number(
      this.db
        .prepare('SELECT COUNT(*) AS c FROM registry_entries WHERE date_received LIKE ?')
        .get(`${yearMonth}%`).c
    );
    const thisMonthDocuments = Number(
      this.db
        .prepare(`
          SELECT COUNT(*) AS c
          FROM entry_documents d
          JOIN registry_entries e ON e.id = d.entry_id
          WHERE e.date_received LIKE ?
        `)
        .get(`${yearMonth}%`).c
    );

    return {
      totalEntries,
      totalDocuments,
      thisMonthEntries,
      thisMonthDocuments,
      ...this.getNextNumbers()
    };
  }

  getAutocompleteSuggestions() {
    const distinct = (sql) =>
      this.db
        .prepare(sql)
        .all()
        .map((r) => r.val)
        .filter(Boolean);

    return {
      senders: distinct(
        "SELECT DISTINCT sender_name AS val FROM registry_entries WHERE sender_name != '' ORDER BY sender_name ASC LIMIT 300"
      ),
      addressees: distinct(
        "SELECT DISTINCT addressee AS val FROM registry_entries WHERE addressee != '' ORDER BY addressee ASC LIMIT 200"
      ),
      subjects: distinct(
        "SELECT DISTINCT subject AS val FROM entry_documents WHERE subject != '' ORDER BY subject ASC LIMIT 200"
      ),
      processors: distinct(
        "SELECT DISTINCT processor AS val FROM registry_entries WHERE processor != '' ORDER BY processor ASC LIMIT 100"
      ),
      completionMethods: distinct(
        "SELECT DISTINCT completion_method AS val FROM registry_entries WHERE completion_method != '' ORDER BY completion_method ASC LIMIT 100"
      ),
      authors: distinct(
        "SELECT DISTINCT account_name AS val FROM users WHERE account_name != '' ORDER BY account_name ASC LIMIT 100"
      )
    };
  }

  searchSenderProfiles(query, limit = 6) {
    const q = cleanText(query);
    if (q.length < 2) return [];

    const like = `%${q}%`;
    const rows = this.db
      .prepare(
        `SELECT
           e.sender_name AS sender_name,
           COUNT(DISTINCT e.id) AS entry_count,
           COUNT(d.id) AS document_count,
           MAX(e.date_received) AS last_date,
           (
             SELECT e2.sender_details
             FROM registry_entries e2
             WHERE e2.sender_name = e.sender_name COLLATE NOCASE AND e2.sender_details != ''
             ORDER BY e2.date_received DESC, e2.id DESC
             LIMIT 1
           ) AS latest_details
         FROM registry_entries e
         LEFT JOIN entry_documents d ON d.entry_id = e.id
         WHERE e.sender_name LIKE ?
            OR e.sender_details LIKE ?
            OR e.registry_mark LIKE ?
         GROUP BY LOWER(e.sender_name)
         ORDER BY last_date DESC, entry_count DESC
         LIMIT ?`
      )
      .all(like, like, like, limit);

    return rows.map((r) => ({
      senderName: r.sender_name,
      entryCount: Number(r.entry_count),
      documentCount: Number(r.document_count),
      lastDate: r.last_date || '',
      latestDetails: r.latest_details || ''
    }));
  }

  getSenderProfile(senderName) {
    const name = cleanText(senderName);
    if (!name) {
      throw createAppError('VALIDATION_ERROR', 'Sender name is required.', { field: 'senderName' });
    }

    const entries = this.listEntries({ senderName: name, sortDir: 'desc' });
    if (entries.length === 0) return null;

    // Sort chronologically (newest date first, then highest serial)
    entries.sort((a, b) => {
      if (a.dateReceived !== b.dateReceived) {
        return b.dateReceived.localeCompare(a.dateReceived);
      }
      return b.serialNumber - a.serialNumber;
    });

    const detailsSet = new Set();
    const marksSet = new Set();
    const addresseesSet = new Set();
    const subjectCounts = new Map();
    let totalDocuments = 0;

    for (const entry of entries) {
      if (entry.senderDetails) detailsSet.add(entry.senderDetails);
      if (entry.registryMark) marksSet.add(entry.registryMark);
      if (entry.addressee) addresseesSet.add(entry.addressee);

      for (const doc of entry.documents) {
        totalDocuments += 1;
        const key = doc.subject;
        subjectCounts.set(key, (subjectCounts.get(key) || 0) + 1);
      }
    }

    const dates = entries.map((e) => e.dateReceived).filter(Boolean).sort();
    const documentTypes = Array.from(subjectCounts.entries())
      .map(([subject, count]) => ({ subject, count }))
      .sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject));

    return {
      senderName: entries[0].senderName,
      totalEntries: entries.length,
      totalDocuments,
      firstDate: dates[0] || '',
      lastDate: dates[dates.length - 1] || '',
      details: Array.from(detailsSet),
      registryMarks: Array.from(marksSet),
      addressees: Array.from(addresseesSet),
      documentTypes,
      entries
    };
  }

  // ---------- Backup & Export ----------

  async backupToFile(destinationPath) {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    await backup(this.db, destinationPath);
    return { path: destinationPath };
  }

  exportEntriesCsv(filters = {}, headers = null) {
    const entries = this.listEntries({ ...filters, sortDir: 'asc' });
    const colHeaders = headers || [
      '1 - Poradové číslo',
      '2 - Dátum prijatia',
      '3 - Odosielateľ',
      '3b - Detail',
      '4 - Dátum odoslania od odosielateľa',
      '5 - Číslo spisu odosielateľa',
      '6 - Vec',
      '7 - Spracovateľ',
      '8 - Dátum odovzdania na spracovanie',
      '9 - Dátum vybavenia',
      '10 - Adresát',
      '11 - Spôsob vybavenia',
      '12 - Registr. značka',
      '13 - Znak hodnoty',
      '14 - Lehota uloženia',
      'Added By',
      'Notes'
    ];

    const lines = [colHeaders.map(sanitizeCsvCell).join(',')];

    for (const entry of entries) {
      const docs =
        entry.documents.length > 0
          ? entry.documents
          : [{ documentNumber: '', subject: '', createdByName: '' }];
      for (const doc of docs) {
        const row = [
          entry.serialNumber,
          entry.dateReceived,
          entry.senderName,
          entry.senderDetails,
          entry.dateSentBySender,
          doc.documentNumber,
          doc.subject,
          entry.processor,
          entry.dateHandedOver,
          entry.dateCompleted,
          entry.addressee,
          entry.completionMethod,
          entry.registryMark,
          entry.archivalValue,
          entry.retentionPeriod,
          doc.createdByName || entry.createdByName || '',
          entry.notes
        ];
        lines.push(row.map(sanitizeCsvCell).join(','));
      }
    }

    // UTF-8 BOM ensures Turkish and Slovak diacritics open properly in Excel
    return `\uFEFF${lines.join('\r\n')}`;
  }

  // ---------- Internal helpers ----------

  _validateEntryPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      throw createAppError('VALIDATION_ERROR', 'Entry payload is required.');
    }

    const serialNumber = parsePositiveInt(payload.serialNumber, 'serialNumber');
    const dateReceived = cleanText(payload.dateReceived);
    const senderName = cleanText(payload.senderName);

    if (!dateReceived) {
      throw createAppError('VALIDATION_ERROR', 'Date received is required.', {
        field: 'dateReceived'
      });
    }
    if (!senderName) {
      throw createAppError('VALIDATION_ERROR', 'Sender name is required.', {
        field: 'senderName'
      });
    }

    const rawDocs = Array.isArray(payload.documents) ? payload.documents : [];
    if (rawDocs.length === 0) {
      throw createAppError('VALIDATION_ERROR', 'At least one document is required.', {
        field: 'documents'
      });
    }

    const seenDocNums = new Set();
    const documents = rawDocs.map((doc, idx) => {
      const documentNumber = parsePositiveInt(doc.documentNumber, `documents[${idx}].documentNumber`);
      const subject = cleanText(doc.subject);
      if (!subject) {
        throw createAppError('VALIDATION_ERROR', 'Document subject is required.', {
          field: `documents[${idx}].subject`
        });
      }
      if (seenDocNums.has(documentNumber)) {
        throw createAppError(
          'DUPLICATE_DOCUMENT_NUMBER',
          `Duplicate document number ${documentNumber} in entry.`,
          { documentNumber }
        );
      }
      seenDocNums.add(documentNumber);
      const parsedId = Number(doc.id);
      return {
        id: Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null,
        documentNumber,
        subject
      };
    });

    return {
      serialNumber,
      dateReceived,
      senderName,
      senderDetails: cleanText(payload.senderDetails),
      dateSentBySender: cleanText(payload.dateSentBySender),
      processor: cleanText(payload.processor),
      dateHandedOver: cleanText(payload.dateHandedOver),
      dateCompleted: cleanText(payload.dateCompleted),
      addressee: cleanText(payload.addressee),
      completionMethod: cleanText(payload.completionMethod),
      registryMark: cleanText(payload.registryMark),
      archivalValue: cleanText(payload.archivalValue),
      retentionPeriod: cleanText(payload.retentionPeriod),
      notes: cleanText(payload.notes),
      documents
    };
  }

  _formatEntry(row, documents) {
    return {
      id: Number(row.id),
      serialNumber: Number(row.serial_number),
      dateReceived: row.date_received,
      senderName: row.sender_name,
      senderDetails: row.sender_details || '',
      dateSentBySender: row.date_sent_by_sender || '',
      processor: row.processor || '',
      dateHandedOver: row.date_handed_over || '',
      dateCompleted: row.date_completed || '',
      addressee: row.addressee || '',
      completionMethod: row.completion_method || '',
      registryMark: row.registry_mark || '',
      archivalValue: row.archival_value || '',
      retentionPeriod: row.retention_period || '',
      notes: row.notes || '',
      createdBy: row.created_by ? Number(row.created_by) : null,
      createdByName: row.created_by_name || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      documents: documents.map((doc) => ({
        ...doc,
        createdByName: doc.createdByName || row.created_by_name || ''
      }))
    };
  }

  _mapSqliteError(err) {
    const msg = String(err?.message || '');
    if (msg.includes('registry_entries.serial_number')) {
      return createAppError('DUPLICATE_SERIAL_NUMBER', 'Serial number already exists.');
    }
    if (msg.includes('entry_documents.document_number')) {
      return createAppError('DUPLICATE_DOCUMENT_NUMBER', 'Document number already exists.');
    }
    if (msg.includes('users.account_name')) {
      return createAppError('DUPLICATE_ACCOUNT_NAME', 'Account name already exists.');
    }
    return err;
  }
}

module.exports = {
  SqliteRegistryRepository,
  DEFAULT_SETTINGS
};
