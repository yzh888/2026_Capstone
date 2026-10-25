const crypto = require('node:crypto');
const { Client } = require('pg');
const env = require('../src/config/env');

jest.setTimeout(120_000);

const suffix = `${process.pid}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
const fallbackSchema = `workshop_ai_test_fallback_${suffix}`;
const targetSchema = `workshop_ai_test_target_${suffix}`;
const missingSchema = `workshop_ai_test_missing_${suffix}`;
let admin;

function adminConfig() {
  const config = { ...env.getDatabaseConfig() };
  delete config.options;
  return config;
}

// Runs the real runner with a chosen requested schema and search_path, so the
// fallback is a disposable schema rather than the development public schema.
function runMigrate({ requested, searchPath }) {
  let migrate;
  jest.isolateModules(() => {
    jest.doMock('../src/config/env', () => ({
      ...jest.requireActual('../src/config/env'),
      getDatabaseConfig: () => ({ ...adminConfig(), options: `-c search_path=${searchPath}` }),
      getDatabaseSchema: () => requested,
    }));
    ({ migrate } = require('../database/scripts/migrate'));
  });
  return migrate();
}

async function schemaSnapshot(schema) {
  const { rows } = await admin.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name",
    [schema],
  );
  const sentinel = await admin.query(`SELECT count(*)::int AS n FROM "${schema}".sentinel`);
  return { tables: rows.map((row) => row.table_name), sentinelRows: sentinel.rows[0].n };
}

beforeAll(async () => {
  admin = new Client(adminConfig());
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${fallbackSchema}"`);
  await admin.query(`CREATE TABLE "${fallbackSchema}".sentinel (id INTEGER PRIMARY KEY)`);
  await admin.query(`INSERT INTO "${fallbackSchema}".sentinel VALUES (1)`);
  await admin.query(`CREATE SCHEMA "${targetSchema}"`);
});

afterAll(async () => {
  await admin.query(`DROP SCHEMA IF EXISTS "${fallbackSchema}" CASCADE`);
  await admin.query(`DROP SCHEMA IF EXISTS "${targetSchema}" CASCADE`);
  await admin.end();
});

const silence = () => jest.spyOn(console, 'log').mockImplementation(() => {});

test('rejects a requested schema that does not exist and leaves the fallback schema unchanged', async () => {
  const before = await schemaSnapshot(fallbackSchema);
  await expect(runMigrate({ requested: missingSchema, searchPath: `${missingSchema},${fallbackSchema}` }))
    .rejects.toThrow(`Migration target schema "${missingSchema}" does not exist`);
  expect(await schemaSnapshot(fallbackSchema)).toEqual(before);
  expect(before.tables).toEqual(['sentinel']);
  const missing = await admin.query('SELECT count(*)::int AS n FROM pg_namespace WHERE nspname = $1', [missingSchema]);
  expect(missing.rows[0].n).toBe(0);
});

test('rejects a connection that resolves to another schema and leaves it unchanged', async () => {
  const before = await schemaSnapshot(fallbackSchema);
  await expect(runMigrate({ requested: targetSchema, searchPath: fallbackSchema }))
    .rejects.toThrow(`Migration target is "${targetSchema}" but the connection resolves to "${fallbackSchema}"`);
  expect(await schemaSnapshot(fallbackSchema)).toEqual(before);
  const target = await admin.query('SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = $1', [targetSchema]);
  expect(target.rows[0].n).toBe(0);
});

test('migrates a valid existing test schema and nothing else', async () => {
  const log = silence();
  const before = await schemaSnapshot(fallbackSchema);
  await runMigrate({ requested: targetSchema, searchPath: `${targetSchema},public` });
  const history = await admin.query(`SELECT count(*)::int AS n FROM "${targetSchema}".schema_migrations`);
  expect(history.rows[0].n).toBeGreaterThanOrEqual(30);
  await runMigrate({ requested: targetSchema, searchPath: `${targetSchema},public` });
  expect(log.mock.calls.flat().filter((line) => String(line).startsWith('Applied:'))).toHaveLength(history.rows[0].n);
  expect(await schemaSnapshot(fallbackSchema)).toEqual(before);
  log.mockRestore();
});

test('accepts public when public is the intended target (read-only check)', async () => {
  const { verifyMigrationTarget } = jest.requireActual('../database/scripts/migrate');
  const client = new Client(adminConfig());
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await expect(verifyMigrationTarget(client, 'public')).resolves.toBeUndefined();
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});
