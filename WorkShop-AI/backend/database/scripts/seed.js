const { Client } = require('pg');
const { getDatabaseConfig } = require('../../src/config/env');
const {
  getOrderedSqlFiles,
  migrationDirectory,
  readSqlFile,
  seedDirectory,
} = require('./common');

const seedLockSql = "SELECT pg_advisory_lock(hashtext('workshop_ai_seeds'))";
const seedUnlockSql = "SELECT pg_advisory_unlock(hashtext('workshop_ai_seeds'))";

async function seed() {
  const client = new Client(getDatabaseConfig());
  const seeds = getOrderedSqlFiles(seedDirectory).map(readSqlFile);

  if (seeds.length === 0) {
    throw new Error('No seed files were found.');
  }

  await client.connect();

  try {
    await client.query(seedLockSql);

    const expectedMigrations = getOrderedSqlFiles(migrationDirectory).map((file) => file.filename);
    const appliedResult = await client.query('SELECT filename FROM schema_migrations ORDER BY filename');
    const appliedMigrations = new Set(appliedResult.rows.map((row) => row.filename));
    const missingMigrations = expectedMigrations.filter((filename) => !appliedMigrations.has(filename));

    if (missingMigrations.length > 0) {
      throw new Error(`Run db:migrate first; missing: ${missingMigrations.join(', ')}`);
    }

    for (const seedFile of seeds) {
      await client.query('BEGIN');

      try {
        await client.query(seedFile.sql);
        await client.query('COMMIT');
        console.log(`Seeded: ${seedFile.filename}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    console.log('Database seed data is up to date.');
  } finally {
    try {
      await client.query(seedUnlockSql);
    } finally {
      await client.end();
    }
  }
}

if (require.main === module) {
  seed().catch((error) => {
    console.error('Database seeding failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { seed };
