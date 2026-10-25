jest.mock('../src/repositories/recommendation.repository', () => ({
  findRecommendationCandidates: jest.fn(),
}));
jest.mock('../src/repositories/search.repository', () => ({ search: jest.fn() }));
// Category lookups read the database, so the six seeded categories are returned here.
jest.mock('../src/repositories/marketplace.repository', () => ({
  listAvailableCategoryTerms: jest.fn(async () => [
    { name: 'Cleaning', slug: 'cleaning' },
    { name: 'Electrician', slug: 'electrician' },
    { name: 'Plumbing', slug: 'plumbing' },
    { name: 'Locksmith', slug: 'locksmith' },
    { name: 'Air-conditioner Maintenance', slug: 'air-conditioner-maintenance' },
    { name: 'Home Appliance Repair', slug: 'home-appliance-repair' },
  ]),
}));
jest.mock('../src/services/ai-recommendation-client.service', () => ({
  parseRequestWithAi: jest.fn(),
  requestAiRecommendations: jest.fn(),
  scoreCandidateTexts: jest.fn(),
}));

const recommendationRepository = require('../src/repositories/recommendation.repository');
const searchRepository = require('../src/repositories/search.repository');
const aiClient = require('../src/services/ai-recommendation-client.service');
const { guideRequest } = require('../src/services/assistant-guidance.service');
const { previewRecommendations } = require('../src/services/semantic-preview.service');
const { recommend, rankingReasonCode } = require('../src/services/recommendation.service');

const baseRequest = {
  text: 'Something in my room is not right.',
  latitude: -33.815,
  longitude: 151.0011,
  urgency: 'normal',
  k: 5,
  requireAvailability: false,
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('guidance codes', () => {
  test.each([
    ['hi', 'greeting'],
    ['What is the weather tomorrow?', 'outOfScope'],
    ['Something is wrong at home.', 'needsDetail'],
    ['My kitchen sink is leaking.', null],
  ])('%s -> %s', (text, messageCode) => {
    expect(guideRequest(text).messageCode).toBe(messageCode);
  });

  test('keeps the English message and labels next to the codes', () => {
    const response = guideRequest('hi');
    expect(response.message).toMatch(/^Hi! Tell me what you need help with/);
    expect(response.suggestedQueries.map(({ code }) => code)).toEqual(['plumbing', 'electrical', 'cleaning']);
    expect(response.suggestedQueries[0]).toEqual({
      code: 'plumbing',
      label: 'Water leak or plumbing',
      query: 'Water is leaking under my kitchen sink.',
    });
  });
});

describe('recommendation clarification codes', () => {
  test('returns codes for an unclear request with no candidates', async () => {
    aiClient.parseRequestWithAi.mockResolvedValue({ service_category: 'Other' });
    recommendationRepository.findRecommendationCandidates.mockResolvedValue([]);
    const response = await recommend(baseRequest);
    expect(response.messageCode).toBe('serviceUnclear');
    expect(response.message).toBe('I could not confidently understand the requested service.');
    expect(response.clarificationQuestionCode).toBe('whatKindOfHelp');
    expect(response.suggestedQueries.map(({ code }) => code)).toEqual(['plumbing', 'electrical', 'cleaning', 'locksmith']);
  });

  test('returns the none-nearby code when the category is known', async () => {
    recommendationRepository.findRecommendationCandidates.mockResolvedValue([]);
    const response = await recommend({ ...baseRequest, categorySlug: 'plumbing' });
    expect(response.messageCode).toBe('noneNearby');
    expect(response.clarificationQuestionCode).toBeNull();
    expect(response.suggestedQueries).toEqual([]);
  });
});

describe('ranking reason codes', () => {
  test.each([
    ['High semantic relevance', 'highSemanticRelevance', {}],
    ['Relevant semantic match', 'relevantSemanticMatch', {}],
    ['Within service area (2.5 km away)', 'withinServiceArea', { distanceKm: 2.5 }],
    ['Available at the requested time', 'availableAtRequestedTime', {}],
    ['Partially available during the requested time (50% overlap)', 'partiallyAvailable', { overlapPercent: 50 }],
    ['Provider reports general availability', 'reportsGeneralAvailability', {}],
    ['Provider reports availability', 'reportsAvailability', {}],
    ['Price closely fits the requested budget', 'priceCloselyFits', {}],
    ['Price partially fits the requested budget', 'pricePartiallyFits', {}],
    ['Highly rated and verified provider', 'highlyRatedAndVerified', {}],
    ['Highly rated provider', 'highlyRated', {}],
    ['Verified provider', 'verified', {}],
  ])('%s', (reason, code, params) => {
    expect(rankingReasonCode(reason)).toEqual({ code, params });
  });

  test('an unknown reason has no code so clients show the original text', () => {
    expect(rankingReasonCode('Some new reason')).toEqual({ code: null, params: {} });
  });
});

describe('semantic preview codes', () => {
  const service = {
    serviceId: 'electric-1',
    categoryName: 'Electrician',
    title: 'Electrical Repair',
    description: 'Fix lights',
    ratingAverage: 4.5,
  };

  test('matches carry message and reason codes', async () => {
    searchRepository.search.mockResolvedValue({ items: [service], total: 1 });
    aiClient.parseRequestWithAi.mockResolvedValue({ service_category: 'Electrical' });
    aiClient.scoreCandidateTexts.mockResolvedValue([0.5]);
    const response = await previewRecommendations('lights flicker', 5);
    expect(response.messageCode).toBe('matchesChooseLocation');
    expect(response.results[0].rankingReasonCodes.map(({ code }) => code)).toEqual(['semanticallyRelevant', 'locationNotSelected']);
  });

  test('low confidence asks for detail', async () => {
    searchRepository.search.mockResolvedValue({ items: [service], total: 1 });
    aiClient.parseRequestWithAi.mockResolvedValue({ service_category: 'Electrical' });
    aiClient.scoreCandidateTexts.mockResolvedValue([0.01]);
    expect((await previewRecommendations('hmm', 5)).messageCode).toBe('needsDetail');
  });

  test('an empty catalogue has its own code', async () => {
    searchRepository.search.mockResolvedValue({ items: [], total: 0 });
    expect((await previewRecommendations('hmm', 5)).messageCode).toBe('noServices');
  });
});
