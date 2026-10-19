const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 35,
      foreignKeyCount: 69,
      functionCount: 11,
      indexCount: 87,
      migrationCount: 24,
      tableCount: 36,
      triggerCount: 28,
    });
  });
});