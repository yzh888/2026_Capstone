const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 27,
      foreignKeyCount: 60,
      functionCount: 10,
      indexCount: 73,
      migrationCount: 19,
      tableCount: 32,
      triggerCount: 26,
    });
  });
});