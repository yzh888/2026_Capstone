const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 27,
      foreignKeyCount: 67,
      functionCount: 10,
      indexCount: 82,
      migrationCount: 23,
      tableCount: 35,
      triggerCount: 26,
    });
  });
});