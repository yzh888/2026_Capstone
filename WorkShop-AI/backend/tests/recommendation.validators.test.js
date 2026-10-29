const { recommendationBodySchema } = require('../src/validators/recommendation.validators');

const baseRequest = {
  text: 'I need help with a service.',
  latitude: -33.8688,
  longitude: 151.2093,
};

describe('recommendation categorySlug validation', () => {
  test.each(['plumbing', 'pet-grooming', 'a'.repeat(120)])(
    'accepts a well-formed category slug: %s',
    (categorySlug) => {
      const result = recommendationBodySchema.safeParse({ ...baseRequest, categorySlug });
      expect(result.success).toBe(true);
      expect(result.data.categorySlug).toBe(categorySlug);
    },
  );

  test('keeps categorySlug optional', () => {
    const result = recommendationBodySchema.safeParse(baseRequest);
    expect(result.success).toBe(true);
    expect(result.data.categorySlug).toBeUndefined();
  });

  test.each(['', 'Pet Grooming', 'pet_grooming', '-pet', 'pet-', 'pet--grooming', 'a'.repeat(121)])(
    'rejects a malformed or oversized category slug: %s',
    (categorySlug) => {
      const result = recommendationBodySchema.safeParse({ ...baseRequest, categorySlug });
      expect(result.success).toBe(false);
      expect(result.error.issues.some((issue) => issue.path.join('.') === 'categorySlug')).toBe(true);
    },
  );
});

describe('recommendation budget currency validation', () => {
  test('keeps currency optional', () => {
    const result = recommendationBodySchema.safeParse(baseRequest);
    expect(result.success).toBe(true);
    expect(result.data.currency).toBeUndefined();
  });

  test('accepts a supported currency in any case', () => {
    const result = recommendationBodySchema.safeParse({ ...baseRequest, budgetMaxMinor: 20000, currency: 'aud' });
    expect(result.success).toBe(true);
    expect(result.data.currency).toBe('AUD');
  });

  test('rejects an unsupported currency', () => {
    const result = recommendationBodySchema.safeParse({ ...baseRequest, currency: 'XYZ' });
    expect(result.success).toBe(false);
    expect(result.error.issues.some((issue) => issue.path.join('.') === 'currency')).toBe(true);
  });
});
