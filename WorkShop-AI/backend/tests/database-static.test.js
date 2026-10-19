const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 29,
      foreignKeyCount: 64,
      functionCount: 10,
      indexCount: 79,
      migrationCount: 20,
      tableCount: 34,
      triggerCount: 28,
    });
  });
});