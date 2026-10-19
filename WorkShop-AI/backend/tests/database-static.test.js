const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 37,
      foreignKeyCount: 73,
      functionCount: 11,
      indexCount: 93,
      migrationCount: 25,
      tableCount: 38,
      triggerCount: 30,
    });
  });
});
