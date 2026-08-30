const { Client } = require('pg');
const { getDatabaseConfig } = require('../../src/config/env');
const { getOrderedSqlFiles, migrationDirectory, readSqlFile } = require('./common');

async function showStatus() {
  const client = new Client(getDatabaseConfig());
  const localMigrations = getOrderedSqlFiles(migrationDirectory).map(readSqlFile);

  await client.connect();

  try {
    const databaseResult = await client.query(
      'SELECT current_database() AS database_name, current_user AS database_user, version() AS version',
    );
    const migrationTableResult = await client.query(
      "SELECT TO_REGCLASS('schema_migrations') AS migration_table",
    );
    const database = databaseResult.rows[0];

    console.log(`Database: ${database.database_name}`);
    console.log(`User: ${database.database_user}`);
    console.log(`Server: ${database.version}`);

    if (!migrationTableResult.rows[0].migration_table) {
      console.log(`Migrations: 0 applied, ${localMigrations.length} pending`);
      return;
    }

    const appliedResult = await client.query(
      'SELECT filename, checksum, applied_at FROM schema_migrations ORDER BY filename',
    );
    const localByName = new Map(localMigrations.map((migration) => [migration.filename, migration]));
    const appliedNames = new Set(appliedResult.rows.map((row) => row.filename));
    const pending = localMigrations.filter((migration) => !appliedNames.has(migration.filename));

    for (const row of appliedResult.rows) {
      const localMigration = localByName.get(row.filename);
      if (!localMigration) {
        throw new Error(`Applied migration is missing locally: ${row.filename}`);
      }
      if (localMigration.checksum !== row.checksum.trim()) {
        throw new Error(`Applied migration checksum changed: ${row.filename}`);
      }
    }

    console.log(`Migrations: ${appliedResult.rowCount} applied, ${pending.length} pending`);

    for (const row of appliedResult.rows) {
      console.log(`  applied ${row.filename} at ${row.applied_at.toISOString()}`);
    }

    for (const migration of pending) {
      console.log(`  pending ${migration.filename}`);
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  showStatus().catch((error) => {
    console.error('Database status check failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { showStatus };
