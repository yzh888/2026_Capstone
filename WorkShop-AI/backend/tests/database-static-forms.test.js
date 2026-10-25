const {
  extractIndexes,
  extractTables,
  validateForeignKeys,
  validateJsonbColumns,
  validateRoutinesAndTriggers,
} = require('../database/scripts/validate');

const usersSql = 'CREATE TABLE users (id UUID PRIMARY KEY, email TEXT NOT NULL);';

// validateRoutinesAndTriggers always checks the Campaign target triggers.
const campaignSql = `
CREATE TABLE campaigns (id UUID PRIMARY KEY);
CREATE TABLE campaign_categories (campaign_id UUID PRIMARY KEY);
CREATE TABLE campaign_services (campaign_id UUID PRIMARY KEY);
CREATE OR REPLACE FUNCTION validate_campaign_has_target() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER campaigns_require_target AFTER INSERT ON campaigns DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_campaign_has_target();
CREATE CONSTRAINT TRIGGER campaign_categories_require_target AFTER INSERT ON campaign_categories DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_campaign_has_target();
CREATE CONSTRAINT TRIGGER campaign_services_require_target AFTER INSERT ON campaign_services DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_campaign_has_target();
`;

function sources(...sqls) {
  return sqls.map((sql, index) => ({ filename: `00${index + 1}_test.sql`, order: index + 1, sql }));
}

function parse(...sqls) {
  const sqlSources = sources(...sqls);
  const tables = extractTables(sqlSources);
  return { sqlSources, tables, indexes: extractIndexes(sqlSources, tables) };
}

describe('static checker SQL forms', () => {
  test('reads unnamed table CHECK constraints and rejects a duplicated one', () => {
    const { tables } = parse(`CREATE TABLE prices (id UUID PRIMARY KEY, amount BIGINT NOT NULL, CHECK (amount >= 0));`);
    expect([...tables.get('prices').constraints.values()]).toEqual(['CHECK (amount >= 0)']);
    expect(() => parse('CREATE TABLE prices (id UUID PRIMARY KEY, amount BIGINT, CHECK (amount >= 0), CHECK (amount >= 0));'))
      .toThrow('duplicate constraint definition');
  });

  test('reads an unnamed composite PRIMARY KEY', () => {
    const { tables } = parse(usersSql, 'CREATE TABLE grants (user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL, PRIMARY KEY(user_id,purpose));');
    expect(tables.get('grants').primaryKey).toEqual(['user_id', 'purpose']);
  });

  test('a table without any primary key still fails', () => {
    expect(() => parse('CREATE TABLE loose (id UUID, CHECK (id IS NOT NULL));')).toThrow('no primary key found');
  });

  test('reads inline REFERENCES as foreign keys with their delete action', () => {
    const { tables } = parse(usersSql, 'CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT);');
    expect(tables.get('notes').foreignKeys).toEqual([expect.objectContaining({
      columns: ['author_id'], referencedTable: 'users', referencedColumns: ['id'], onDelete: 'restrict',
    })]);
  });

  test('inline REFERENCES without ON DELETE still fails', () => {
    expect(() => parse(usersSql, 'CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID REFERENCES users(id));'))
      .toThrow('explicit ON DELETE action is required');
  });

  test('reads foreign keys added by ALTER TABLE ADD CONSTRAINT', () => {
    const { tables } = parse(usersSql, 'CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID);', 'ALTER TABLE notes ADD CONSTRAINT notes_author_fk FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE SET NULL;');
    expect(tables.get('notes').foreignKeys[0]).toMatchObject({ constraintName: 'notes_author_fk', referencedTable: 'users', onDelete: 'set null' });
  });

  test('reads indexes written with or without a space before the column list', () => {
    const { indexes } = parse(usersSql, 'CREATE INDEX users_email_idx ON users(email); CREATE INDEX users_email_id_idx ON users (email, id);');
    expect(indexes.get('users_email_idx')).toEqual({ firstColumn: 'email', tableName: 'users' });
    expect(indexes.get('users_email_id_idx')).toEqual({ firstColumn: 'email', tableName: 'users' });
  });

  test('an index on a missing table still fails', () => {
    expect(() => parse(usersSql, 'CREATE INDEX ghost_idx ON ghosts(id);')).toThrow('index references missing table ghosts');
  });

  test('reads CREATE FUNCTION as well as CREATE OR REPLACE FUNCTION', () => {
    const { sqlSources, tables } = parse(
      campaignSql,
      'CREATE FUNCTION audit_users() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;',
      'CREATE TRIGGER users_audit AFTER UPDATE ON users FOR EACH ROW EXECUTE FUNCTION audit_users();',
      usersSql,
    );
    expect(validateRoutinesAndTriggers(sqlSources, tables)).toEqual({ functionCount: 2, triggerCount: 4 });
  });

  test('a trigger calling a missing function still fails', () => {
    const { sqlSources, tables } = parse(campaignSql, usersSql, 'CREATE TRIGGER users_audit AFTER UPDATE ON users FOR EACH ROW EXECUTE FUNCTION missing_fn();');
    expect(() => validateRoutinesAndTriggers(sqlSources, tables)).toThrow('trigger function does not exist: missing_fn');
  });
});

describe('static checker relationship rules', () => {
  test('accepts an indexed foreign key to an existing table', () => {
    const { tables, indexes } = parse(usersSql, 'CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID REFERENCES users(id) ON DELETE CASCADE); CREATE INDEX notes_author_idx ON notes(author_id);');
    expect(() => validateForeignKeys(tables, indexes)).not.toThrow();
  });

  test('a foreign key without a leading index fails', () => {
    const { tables, indexes } = parse(usersSql, 'CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID REFERENCES users(id) ON DELETE CASCADE);');
    expect(() => validateForeignKeys(tables, indexes)).toThrow('notes.author_id has no leading index');
  });

  test('a foreign key to a missing table fails', () => {
    const { tables, indexes } = parse('CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID REFERENCES users(id) ON DELETE CASCADE);');
    expect(() => validateForeignKeys(tables, indexes)).toThrow('missing referenced table users');
  });

  test('a foreign key to a table created later fails', () => {
    const { tables, indexes } = parse('CREATE TABLE notes (id UUID PRIMARY KEY, author_id UUID REFERENCES users(id) ON DELETE CASCADE); CREATE INDEX notes_author_idx ON notes(author_id);', usersSql);
    expect(() => validateForeignKeys(tables, indexes)).toThrow('referenced table is created after notes');
  });

  test('a foreign key with a mismatched type fails', () => {
    const { tables, indexes } = parse(usersSql, 'CREATE TABLE notes (id UUID PRIMARY KEY, author_id TEXT REFERENCES users(id) ON DELETE CASCADE); CREATE INDEX notes_author_idx ON notes(author_id);');
    expect(() => validateForeignKeys(tables, indexes)).toThrow('type mismatch TEXT -> UUID');
  });
});

describe('static checker JSONB policy', () => {
  test('allows the approved Pricing JSONB columns', () => {
    const { tables } = parse('CREATE TABLE pricing_declarations (id UUID PRIMARY KEY, details JSONB NOT NULL);');
    expect(() => validateJsonbColumns(tables)).not.toThrow();
  });

  test('rejects an unapproved JSONB column', () => {
    const { tables } = parse('CREATE TABLE pricing_declarations (id UUID PRIMARY KEY, extra JSONB);');
    expect(() => validateJsonbColumns(tables)).toThrow('Unapproved JSONB column pricing_declarations.extra');
  });
});
