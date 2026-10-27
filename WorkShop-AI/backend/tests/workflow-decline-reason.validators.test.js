const { updateProviderResponseBodySchema } = require('../src/validators/workflow.validators');

describe('provider decline reason validation', () => {
  test('accepts a note-only decline from an older client', () => {
    const result = updateProviderResponseBodySchema.safeParse({ status: 'declined', note: 'Fully booked.' });
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty('reason');
  });

  test.each(['unavailable_time', 'service_area', 'service_scope', 'agreement', 'other'])(
    'accepts the %s reason code',
    (reason) => {
      expect(updateProviderResponseBodySchema.safeParse({ status: 'declined', reason }).success).toBe(true);
    },
  );

  test('rejects an unknown reason code', () => {
    expect(updateProviderResponseBodySchema.safeParse({ status: 'declined', reason: 'too_busy' }).success).toBe(false);
  });

  test('rejects a reason code on a pending response', () => {
    expect(updateProviderResponseBodySchema.safeParse({ status: 'pending', reason: 'other' }).success).toBe(false);
  });
});
