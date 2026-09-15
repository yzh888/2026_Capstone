const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 22,
      foreignKeyCount: 47,
      functionCount: 7,
      indexCount: 53,
      migrationCount: 10,
      tableCount: 26,
      triggerCount: 21,
    });
  });
});
