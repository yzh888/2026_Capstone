const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 23,
      foreignKeyCount: 54,
      functionCount: 9,
      indexCount: 62,
      migrationCount: 15,
      tableCount: 28,
      triggerCount: 24,
    });
  });
});