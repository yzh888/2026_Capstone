const { validateDatabaseArtifacts } = require('../database/scripts/validate');

describe('Database V1 repository artifacts', () => {
  test('migrations, ERD, seeds, constraints, indexes, and commands remain consistent', () => {
    expect(validateDatabaseArtifacts()).toEqual({
      businessTableCount: 40,
      foreignKeyCount: 78,
      functionCount: 12,
      indexCount: 98,
      migrationCount: 27,
      tableCount: 41,
      triggerCount: 36,
    });
  });
});
