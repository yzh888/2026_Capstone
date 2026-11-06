'use strict';

// One-off cleanup for legacy Service rows that predate structured pricing.
// Dry-run is the default; --apply writes only missing declarations and never
// replaces a declaration that already exists.
const { withTransaction, closePool } = require('../src/config/database');
const declarationRepository = require('../src/pricing/declaration.repository');
const { DEFAULT_SERVICE_PRICING, declarationDetails } = require('../src/pricing/service-pricing');

function mode(argv) {
  if (argv.length !== 1 || !['--dry-run', '--apply'].includes(argv[0])) {
    throw new Error('Usage: node scripts/backfill-service-pricing.js --dry-run|--apply');
  }
  return argv[0] === '--apply' ? 'apply' : 'dry-run';
}

async function candidates(client, lock = false) {
  return (await client.query(`
    SELECT s.id, s.price_minor::text AS amount_minor, s.currency,
           c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
           p.user_id AS provider_user_id
    FROM services s
    JOIN categories c ON c.id = s.category_id
    JOIN providers p ON p.id = s.provider_id
    LEFT JOIN pricing_declarations d ON d.service_id = s.id
    WHERE d.id IS NULL
    ORDER BY c.name, s.id
    ${lock ? 'FOR UPDATE OF s' : ''}
  `)).rows;
}

function summary(rows) {
  const byCategory = {};
  const byCurrency = {};
  for (const row of rows) {
    byCategory[row.category_name] = (byCategory[row.category_name] || 0) + 1;
    byCurrency[row.currency] = (byCurrency[row.currency] || 0) + 1;
  }
  return { missing: rows.length, byCategory, byCurrency };
}

async function main() {
  const selectedMode = mode(process.argv.slice(2));
  if (selectedMode === 'dry-run') {
    const report = await withTransaction(async (client) => summary(await candidates(client)));
    console.log(JSON.stringify({ mode: selectedMode, ...report }, null, 2));
    return;
  }

  const report = await withTransaction(async (client) => {
    const rows = await candidates(client, true);
    for (const row of rows) {
      const category = { id: row.category_id, name: row.category_name, slug: row.category_slug };
      await declarationRepository.declare('service', {
        id: row.id,
        category_id: row.category_id,
        amount_minor: row.amount_minor,
        currency: row.currency,
      }, row.provider_user_id, declarationDetails(category, row.currency, DEFAULT_SERVICE_PRICING), client);
    }
    return { ...summary(rows), written: rows.length };
  });
  console.log(JSON.stringify({ mode: selectedMode, ...report }, null, 2));
}

main()
  .catch((error) => {
    console.error('Service pricing backfill failed:', error.message);
    process.exitCode = 1;
  })
  .finally(closePool);
