jest.mock(
  '../src/repositories/recommendation.repository',
  () => ({
    findRecommendationCandidates: jest.fn(),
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
