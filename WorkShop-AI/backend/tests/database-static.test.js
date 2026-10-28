const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 50,
      foreignKeyCount: 107,
      functionCount: 17,
      indexCount: 118,
      migrationCount: 32,
      tableCount: 51,
      triggerCount: 44,
    });
  });
});
