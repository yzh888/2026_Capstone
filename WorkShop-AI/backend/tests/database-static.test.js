const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 22,
      foreignKeyCount: 49,
      functionCount: 7,
      indexCount: 55,
      migrationCount: 11,
      tableCount: 27,
      triggerCount: 21,
    });
  });
});
