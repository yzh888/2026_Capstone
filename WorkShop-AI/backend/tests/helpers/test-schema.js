// Must be required BEFORE ../src/app: config/env reads these at module load.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const testSchema = `workshop_ai_test_${process.pid}_${Date.now()}_${crypto
  .randomBytes(3)
  .toString('hex')}`.toLowerCase();

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'integration-test-access-secret-32-characters-minimum';
process.env.JWT_REFRESH_SECRET = 'integration-test-refresh-secret-different-32-minimum';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';
process.env.DB_SCHEMA = testSchema;

const { Client } = require('pg');
const { getDatabaseConfig } = require('../../src/config/env');

let databaseClient;

function getAdminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function installTestSchema() {
  databaseClient = new Client(getAdminDatabaseConfig());
  await databaseClient.connect();
  await databaseClient.query(`CREATE SCHEMA "${testSchema}"`);
  await databaseClient.query(`SET search_path TO "${testSchema}", public`);

  const migrationDirectory = path.resolve(__dirname, '../../database/migrations');
  const migrations = fs
    .readdirSync(migrationDirectory)
    .filter((filename) => /^\d{3}_[a-z0-9_]+\.sql$/.test(filename))
    .sort();
  for (const filename of migrations) {
    await databaseClient.query(fs.readFileSync(path.join(migrationDirectory, filename), 'utf8'));
  }

  const seedSql = fs.readFileSync(
    path.resolve(__dirname, '../../database/seeds/001_roles_and_categories.sql'),
    'utf8',
  );
  await databaseClient.query(seedSql);
}

async function dropTestSchema() {
  if (!databaseClient) return;
  await databaseClient.query('SET search_path TO public');
  await databaseClient.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
  await databaseClient.end();
  databaseClient = undefined;
}

module.exports = { dropTestSchema, installTestSchema, testSchema };
