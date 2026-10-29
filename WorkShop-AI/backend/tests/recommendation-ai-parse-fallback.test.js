jest.mock(
  '../src/repositories/recommendation.repository',
  () => ({
    findRecommendationCandidates: jest.fn(),
  }),
);

jest.mock(
  '../src/repositories/marketplace.repository',
  () => ({
    listAvailableCategoryTerms: jest.fn(),
  }),
);

jest.mock(
  '../src/services/ai-recommendation-client.service',
  () => ({
    parseRequestWithAi: jest.fn(),
    requestAiRecommendations: jest.fn(),
  }),
);

const recommendationRepository = require(
  '../src/repositories/recommendation.repository'
);
const marketplaceRepository = require(
  '../src/repositories/marketplace.repository'
);
const {
  parseRequestWithAi,
  requestAiRecommendations,
} = require(
  '../src/services/ai-recommendation-client.service'
);
const {
  recommend,
} = require(
  '../src/services/recommendation.service'
);

const baseRequest = {
  text: 'My kitchen sink is leaking and I need someone urgently.',
  latitude: -33.815,
  longitude: 151.0011,
  radiusKm: 10,
  urgency: 'high',
  k: 5,
  requireAvailability: false,
};

describe('AI request-parsing fallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    recommendationRepository
      .findRecommendationCandidates
      .mockResolvedValue([]);
    marketplaceRepository
      .listAvailableCategoryTerms
      .mockResolvedValue([{ name: 'Plumbing', slug: 'plumbing' }]);
  });

  test('uses the Python AI category when Node rules cannot identify one', async () => {
    parseRequestWithAi.mockResolvedValue({
      service_category: 'Plumbing',
    });

    const result = await recommend(baseRequest);

    expect(parseRequestWithAi).toHaveBeenCalledWith(
      baseRequest.text,
    );
    expect(
      recommendationRepository.findRecommendationCandidates
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        categorySlug: 'plumbing',
      }),
    );
    expect(result.parsedRequest).toEqual(
      expect.objectContaining({
        categorySlug: 'plumbing',
        categoryMethod: 'ai_fallback',
      }),
    );
  });

  test('recognises a newly added available category without AI parsing', async () => {
    marketplaceRepository.listAvailableCategoryTerms.mockResolvedValue([
      { name: 'Pet Grooming', slug: 'pet-grooming' },
    ]);

    const result = await recommend({ ...baseRequest, text: 'I need Pet Grooming' });

    expect(marketplaceRepository.listAvailableCategoryTerms).toHaveBeenCalledTimes(1);
    expect(parseRequestWithAi).not.toHaveBeenCalled();
    expect(recommendationRepository.findRecommendationCandidates).toHaveBeenCalledWith(
      expect.objectContaining({ categorySlug: 'pet-grooming' }),
    );
    expect(result.parsedRequest).toEqual(expect.objectContaining({
      categorySlug: 'pet-grooming',
      categoryMethod: 'rule_or_explicit',
    }));
  });

  test('ignores an AI category that is absent from the available catalogue', async () => {
    marketplaceRepository.listAvailableCategoryTerms.mockResolvedValue([]);
    parseRequestWithAi.mockResolvedValue({ service_category: 'Plumbing' });

    const result = await recommend(baseRequest);

    expect(parseRequestWithAi).toHaveBeenCalledWith(baseRequest.text);
    expect(recommendationRepository.findRecommendationCandidates).toHaveBeenCalledWith(
      expect.objectContaining({ categorySlug: null }),
    );
    expect(result.parsedRequest).toEqual(expect.objectContaining({
      categorySlug: null,
      categoryMethod: 'semantic_global_fallback',
    }));
  });

  test('does not call the AI parser when an explicit category is supplied', async () => {
    const result = await recommend({
      ...baseRequest,
      categorySlug: 'plumbing',
    });

    expect(parseRequestWithAi).not.toHaveBeenCalled();
    expect(result.parsedRequest.categoryMethod).toBe(
      'rule_or_explicit'
    );
  });

  test('searches every category when neither parser can identify the request', async () => {
    parseRequestWithAi.mockResolvedValue({
      service_category: 'Other',
    });

    const result = await recommend({
      ...baseRequest,
      text: 'Something in my room is not right.',
    });

    expect(
      recommendationRepository.findRecommendationCandidates
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        categorySlug: null,
      }),
    );
    expect(requestAiRecommendations).not.toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({
        needsClarification: true,
        clarificationQuestion: expect.stringContaining(
          'What kind of help'
        ),
        suggestedQueries: expect.arrayContaining([
          expect.objectContaining({
            label: 'Electrical or power problem',
          }),
        ]),
        parsedRequest: expect.objectContaining({
          categorySlug: null,
          categoryMethod: 'semantic_global_fallback',
        }),
      }),
    );
  });

  test('a budget only ranks services in the budget currency', async () => {
    await recommend({
      ...baseRequest,
      budgetMaxMinor: 20000,
      currency: 'AUD',
    });

    expect(
      recommendationRepository.findRecommendationCandidates
    ).toHaveBeenCalledWith(
      expect.objectContaining({ currency: 'AUD' }),
    );
  });

  test('a budget without a currency is read as TRY', async () => {
    await recommend({ ...baseRequest, budgetMinMinor: 5000 });

    expect(
      recommendationRepository.findRecommendationCandidates
    ).toHaveBeenCalledWith(
      expect.objectContaining({ currency: 'TRY' }),
    );
  });

  test('without a budget, services in every currency are ranked', async () => {
    await recommend({
      ...baseRequest,
      budgetMinMinor: null,
      budgetMaxMinor: null,
      currency: 'AUD',
    });

    expect(
      recommendationRepository.findRecommendationCandidates
    ).toHaveBeenCalledWith(
      expect.objectContaining({ currency: null }),
    );
  });

  test('also falls back globally if category parsing is temporarily unavailable', async () => {
    parseRequestWithAi.mockRejectedValue(
      new Error('AI parser unavailable')
    );

    const result = await recommend({
      ...baseRequest,
      text: 'Please help me with something at home.',
    });

    expect(result.parsedRequest).toEqual(
      expect.objectContaining({
        categorySlug: null,
        categoryMethod: 'semantic_global_fallback',
      }),
    );
  });
});
