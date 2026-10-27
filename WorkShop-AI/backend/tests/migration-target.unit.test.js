const { verifyMigrationTarget } = require('../database/scripts/migrate');

function fakeClient(row) {
  return { query: jest.fn(async () => ({ rows: [row] })) };
}

describe('migration target check', () => {
  test('rejects a missing requested schema', async () => {
    const client = fakeClient({ current_schema: 'public', target_exists: false });
    await expect(verifyMigrationTarget(client, 'workshop_ai_test_x')).rejects.toThrow('does not exist');
  });

  test('rejects a connection that resolves to another schema', async () => {
    const client = fakeClient({ current_schema: 'public', target_exists: true });
    await expect(verifyMigrationTarget(client, 'workshop_ai_test_x')).rejects.toThrow('resolves to "public"');
  });

  test('rejects a connection with no usable schema', async () => {
    const client = fakeClient({ current_schema: null, target_exists: true });
    await expect(verifyMigrationTarget(client, 'workshop_ai_test_x')).rejects.toThrow('resolves to "null"');
  });

  test('accepts an existing schema the connection resolves to', async () => {
    await expect(verifyMigrationTarget(fakeClient({ current_schema: 'workshop_ai_test_x', target_exists: true }), 'workshop_ai_test_x')).resolves.toBeUndefined();
  });

  test('accepts public when public is the intended target', async () => {
    await expect(verifyMigrationTarget(fakeClient({ current_schema: 'public', target_exists: true }), 'public')).resolves.toBeUndefined();
  });

  test('the check runs as a single read query', async () => {
    const client = fakeClient({ current_schema: 'public', target_exists: true });
    await verifyMigrationTarget(client, 'public');
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).toMatch(/^SELECT /);
  });
});
