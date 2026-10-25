const { Client } = require('pg');
const { getDatabaseConfig } = require('../../src/config/env');
const {
  createMigrationTableSql,
  getOrderedSqlFiles,
  migrationDirectory,
  readSqlFile,
  validateMigrationOrder,
} = require('./common');

const migrationLockSql = "SELECT pg_advisory_lock(hashtext('workshop_ai_migrations'))";
const migrationUnlockSql = "SELECT pg_advisory_unlock(hashtext('workshop_ai_migrations'))";

async function migrate() {
  const client = new Client(getDatabaseConfig());
  const migrations = getOrderedSqlFiles(migrationDirectory).map(readSqlFile);
  validateMigrationOrder(migrations);

  if (migrations.length === 0) {
    throw new Error('No migration files were found.');
  }

  await client.connect();

  try {
    await client.query(migrationLockSql);
    await client.query(createMigrationTableSql);

    const appliedResult = await client.query(
      'SELECT filename, checksum FROM schema_migrations ORDER BY filename',
    );
    const applied = new Map(
      appliedResult.rows.map((row) => [row.filename, row.checksum.trim()]),
    );
    const localFilenames = new Set(migrations.map((migration) => migration.filename));

    for (const filename of applied.keys()) {
      if (!localFilenames.has(filename)) {
        throw new Error(`Applied migration is missing locally: ${filename}`);
      }
    }

    let pendingMigrationFound = false;
    for (const migration of migrations) {
      if (!applied.has(migration.filename)) {
        pendingMigrationFound = true;
      } else if (pendingMigrationFound) {
        throw new Error(`Migration history has a gap before: ${migration.filename}`);
      }
    }

    for (const migration of migrations) {
      const appliedChecksum = applied.get(migration.filename);

      if (appliedChecksum) {
        if (appliedChecksum !== migration.checksum) {
          throw new Error(`Applied migration checksum changed: ${migration.filename}`);
        }

        console.log(`Already applied: ${migration.filename}`);
        continue;
      }

      await client.query('BEGIN');

      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
          [migration.filename, migration.checksum],
        );
        await client.query('COMMIT');
        console.log(`Applied: ${migration.filename}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    console.log('Database migrations are up to date.');
  } finally {
    try {
      await client.query(migrationUnlockSql);
    } finally {
      await client.end();
    }
  }
}

if (require.main === module) {
  migrate().catch((error) => {
    console.error('Database migration failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { migrate };
