'use strict';
// One-off backfill: encrypts sensitive values written before application-level
// field encryption was introduced (migration 032).
//
//   node scripts/encrypt-existing-sensitive-fields.js --dry-run   # count only
//   node scripts/encrypt-existing-sensitive-fields.js             # encrypt
//
// In Docker: docker compose exec api node scripts/encrypt-existing-sensitive-fields.js
//
// Requires FIELD_ENCRYPTION_KEY / FIELD_ENCRYPTION_KEY_ID and migration 032.
// Runs in one transaction and only touches values without the enc: prefix, so
// it is safe to re-run. Take a database backup before the first real run.
const { withTransaction, closePool } = require('../src/config/database');
const { FIELDS, encryptField } = require('../src/utils/field-encryption');
const { getFieldEncryptionConfig } = require('../src/config/env');

// Each target selects: the row key, the owner the ciphertext is bound to, and
// the plaintext columns to encrypt.
const TARGETS = [
  {
    name: 'provider_business_details',
    select: `
      SELECT id AS row_id, provider_id AS owner_id, tax_number, mersis_number
      FROM provider_business_details
      WHERE (tax_number IS NOT NULL AND tax_number NOT LIKE 'enc:%')
         OR (mersis_number IS NOT NULL AND mersis_number NOT LIKE 'enc:%')
      FOR UPDATE`,
    table: 'provider_business_details',
    trigger: 'provider_business_details_set_updated_at',
    key: 'id',
    columns: { tax_number: FIELDS.TAX_NUMBER, mersis_number: FIELDS.MERSIS_NUMBER },
  },
  {
    name: 'provider_verification_snapshots',
    select: `
      SELECT snapshot.submission_id AS row_id, submission.provider_id AS owner_id,
             snapshot.tax_number, snapshot.mersis_number
      FROM provider_verification_snapshots snapshot
      JOIN provider_verification_submissions submission
        ON submission.id = snapshot.submission_id
      WHERE (snapshot.tax_number IS NOT NULL AND snapshot.tax_number NOT LIKE 'enc:%')
         OR (snapshot.mersis_number IS NOT NULL AND snapshot.mersis_number NOT LIKE 'enc:%')
      FOR UPDATE OF snapshot`,
    table: 'provider_verification_snapshots',
    key: 'submission_id',
    columns: { tax_number: FIELDS.TAX_NUMBER, mersis_number: FIELDS.MERSIS_NUMBER },
  },
  {
    name: 'provider_credentials',
    select: `
      SELECT id AS row_id, provider_id AS owner_id, credential_number
      FROM provider_credentials
      WHERE credential_number IS NOT NULL AND credential_number NOT LIKE 'enc:%'
      FOR UPDATE`,
    table: 'provider_credentials',
    trigger: 'provider_credentials_set_updated_at',
    key: 'id',
    columns: { credential_number: FIELDS.CREDENTIAL_NUMBER },
  },
  {
    name: 'locations (private)',
    select: `
      SELECT id AS row_id, owner_user_id AS owner_id, address
      FROM locations
      WHERE visibility = 'private'
        AND owner_user_id IS NOT NULL
        AND address IS NOT NULL AND address NOT LIKE 'enc:%'
      FOR UPDATE`,
    table: 'locations',
    trigger: 'locations_set_updated_at',
    key: 'id',
    columns: { address: FIELDS.PRIVATE_LOCATION_ADDRESS },
  },
];

async function assertMigrationApplied(client) {
  const { rows } = await client.query(
    "SELECT 1 FROM schema_migrations WHERE filename = '032_sensitive_field_encryption.sql'",
  );
  if (rows.length === 0) {
    throw new Error('Migration 032_sensitive_field_encryption.sql has not been applied. Run npm run db:migrate first.');
  }
}

async function backfill({ dryRun }) {
  getFieldEncryptionConfig();
  return withTransaction(async (client) => {
    await assertMigrationApplied(client);
    const summary = {};
    for (const target of TARGETS) {
      const { rows } = await client.query(target.select);
      summary[target.name] = rows.length;
      if (dryRun || rows.length === 0) continue;
      // Re-encoding is not a user edit: keep updated_at unchanged. Disabling a
      // trigger needs only table ownership and is undone by the ENABLE below
      // or by the transaction rollback.
      if (target.trigger) await client.query(`ALTER TABLE ${target.table} DISABLE TRIGGER ${target.trigger}`);
      for (const row of rows) {
        const columns = Object.keys(target.columns);
        const values = columns.map((column) => encryptField(row[column], target.columns[column], row.owner_id));
        const assignments = columns.map((column, index) => `${column} = $${index + 2}`);
        await client.query(
          `UPDATE ${target.table} SET ${assignments.join(', ')} WHERE ${target.key} = $1`,
          [row.row_id, ...values],
        );
      }
      if (target.trigger) await client.query(`ALTER TABLE ${target.table} ENABLE TRIGGER ${target.trigger}`);
    }
    if (dryRun) {
      // Release row locks without changing anything.
      throw Object.assign(new Error('dry run'), { dryRunSummary: summary });
    }
    return summary;
  });
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  let summary;
  try {
    summary = await backfill({ dryRun });
  } catch (error) {
    if (!error.dryRunSummary) throw error;
    summary = error.dryRunSummary;
  }
  for (const [name, count] of Object.entries(summary)) {
    console.log(`${dryRun ? 'Would encrypt' : 'Encrypted'} ${count} row(s) in ${name}`);
  }
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error('Sensitive-field backfill failed:', error.message);
      process.exitCode = 1;
    })
    .finally(() => closePool().catch(() => {}));
}

module.exports = { backfill };
