const { SqliteRegistryRepository } = require('./sqliteRepository');

/**
 * Factory for the active persistence adapter.
 * Currently uses local SQLite via Node's built-in node:sqlite.
 * To connect a remote managed DB later (Oracle Autonomous DB / PostgreSQL),
 * implement the same repository interface and select it here.
 */
function createRepository({ dbPath, schemaPath }) {
  const repo = new SqliteRegistryRepository(dbPath, schemaPath);
  repo.init();
  return repo;
}

module.exports = { createRepository };
