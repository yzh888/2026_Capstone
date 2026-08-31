const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 22,
      foreignKeyCount: 47,
      functionCount: 7,
      indexCount: 48,
      migrationCount: 8,
      tableCount: 26,
      triggerCount: 21,
    });
  });
});
