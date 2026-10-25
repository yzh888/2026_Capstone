const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const migrationDirectory = path.resolve(__dirname, '../migrations');
const seedDirectory = path.resolve(__dirname, '../seeds');

const createMigrationTableSql = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    checksum CHAR(64) NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT schema_migrations_filename_check CHECK (filename ~ '^[0-9]{3}_[a-z0-9_]+\\.sql$'),
    CONSTRAINT schema_migrations_checksum_check CHECK (checksum ~ '^[a-f0-9]{64}$')
  )
`;

function calculateChecksum(contents) {
  return crypto.createHash('sha256').update(contents, 'utf8').digest('hex');
}

function getOrderedSqlFiles(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^\d{3}_[a-z0-9_]+\.sql$/.test(entry.name))
    .map((entry) => ({
      filename: entry.name,
      fullPath: path.join(directory, entry.name),
    }))
    .sort((left, right) => left.filename.localeCompare(right.filename));
}

function readSqlFile(file) {
  const sql = fs.readFileSync(file.fullPath, 'utf8');

  return {
    ...file,
    checksum: calculateChecksum(sql),
    sql,
  };
}

// Numeric allocations can have gaps in an isolated team checkout. Prefixes
// must still be unique and strictly ordered; filenames/checksums identify the
// actual applied history. No missing migration content is manufactured.
function validateMigrationOrder(files) {
  let previous = 0;
  for (const file of files) {
    const match = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(file.filename);
    const prefix = match ? Number(match[1]) : 0;
    if (prefix <= previous) throw new Error(`Migration prefixes must be unique and ordered: ${file.filename}`);
    previous = prefix;
  }
}

module.exports = {
  calculateChecksum,
  createMigrationTableSql,
  getOrderedSqlFiles,
  migrationDirectory,
  readSqlFile,
  seedDirectory,
  validateMigrationOrder,
};

