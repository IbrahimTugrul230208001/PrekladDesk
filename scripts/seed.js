const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRepository } = require('../src/db');

function resolveDefaultDbPath() {
  if (process.env.REGISTRY_DB_PATH) {
    return path.resolve(process.env.REGISTRY_DB_PATH);
  }
  const appName = 'tamer-proje';
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, appName, 'registry.db');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', appName, 'registry.db');
  }
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, appName, 'registry.db');
}

function main() {
  const customPath = process.argv[2];
  const dbPath = customPath ? path.resolve(customPath) : resolveDefaultDbPath();
  const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');
  const seedPath = path.join(__dirname, '..', 'db', 'seed.sql');

  const repo = createRepository({ dbPath, schemaPath });
  try {
    const seedSql = fs.readFileSync(seedPath, 'utf8');
    repo.db.exec(seedSql);

    // Attribute seeded rows without an author to the first existing account (if one was created)
    const firstUser = repo.db.prepare('SELECT id FROM users ORDER BY id ASC LIMIT 1').get();
    if (firstUser) {
      repo.db
        .prepare('UPDATE registry_entries SET created_by = ? WHERE created_by IS NULL')
        .run(firstUser.id);
      repo.db
        .prepare('UPDATE entry_documents SET created_by = ? WHERE created_by IS NULL')
        .run(firstUser.id);
    }

    const stats = repo.getStats();
    console.log(`Seeded SQLite database: ${dbPath}`);
    console.log(
      `Tables ready: users, app_settings, registry_entries (${stats.totalEntries} rows), entry_documents (${stats.totalDocuments} rows)`
    );
  } finally {
    repo.close();
  }
}

main();
