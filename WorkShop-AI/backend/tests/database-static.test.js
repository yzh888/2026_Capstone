const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 24,
      foreignKeyCount: 55,
      functionCount: 9,
      indexCount: 67,
      migrationCount: 18,
      tableCount: 29,
      triggerCount: 25,
    });
  });
});