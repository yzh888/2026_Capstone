jest.mock('../src/repositories/search.repository', () => ({ search: jest.fn() }));
jest.mock('../src/repositories/marketplace.repository', () => ({
  listAvailableCategoryTerms: jest.fn(),
}));
jest.mock('../src/services/ai-recommendation-client.service', () => ({
  parseRequestWithAi: jest.fn(),
  scoreCandidateTexts: jest.fn(),
}));

const searchRepository = require('../src/repositories/search.repository');
const marketplaceRepository = require('../src/repositories/marketplace.repository');
const aiClient = require('../src/services/ai-recommendation-client.service');
const { previewRecommendations } = require('../src/services/semantic-preview.service');

const electrician = {
  serviceId: 'electric-1',
  categoryName: 'Electrician',
  title: 'Electrical Repair',
  description: 'Fix lights and wiring',
  ratingAverage: 4.5,
  distanceKm: null,
};
const plumber = {
  serviceId: 'plumbing-1',
  categoryName: 'Plumbing',
  title: 'Leak Repair',
  description: 'Fix leaking pipes',
  ratingAverage: 4.8,
  distanceKm: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  marketplaceRepository.listAvailableCategoryTerms.mockResolvedValue([
    { name: 'Electrician', slug: 'electrician' },
    { name: 'Plumbing', slug: 'plumbing' },
  ]);
  searchRepository.search.mockResolvedValue({ items: [electrician, plumber], total: 2 });
  aiClient.parseRequestWithAi.mockResolvedValue({ service_category: 'Electrical' });
  aiClient.scoreCandidateTexts.mockResolvedValue([0.4, 0.3]);
});

test('returns semantic matches without a location and does not label them nearby', async () => {
  const response = await previewRecommendations('The lights in my room keep flickering.', 5);
  expect(response.recommendationMethod).toBe('semantic_preview');
  expect(response.results.map((item) => item.serviceId)).toEqual(['electric-1']);
  expect(response.results[0].distanceKm).toBeNull();
  expect(response.message).toMatch(/choose a location/i);
});

test('matches a new category by its catalogue name when its slug differs', async () => {
  const petService = {
    serviceId: 'pet-1',
    categoryName: 'Pet Grooming',
    title: 'Dog Grooming',
    description: 'Wash and trim',
    ratingAverage: 4.6,
    distanceKm: null,
  };
  marketplaceRepository.listAvailableCategoryTerms.mockResolvedValue([
    { name: 'Pet Grooming', slug: 'pet-care' },
    { name: 'Plumbing', slug: 'plumbing' },
  ]);
  searchRepository.search.mockResolvedValue({ items: [plumber, petService], total: 2 });
  aiClient.scoreCandidateTexts.mockResolvedValue([0.9, 0.8]);

  const response = await previewRecommendations('Pet Grooming', 5);

  expect(aiClient.parseRequestWithAi).not.toHaveBeenCalled();
  expect(response.results.map((item) => item.serviceId)).toEqual(['pet-1']);
});

test('ignores an AI category absent from the available catalogue', async () => {
  marketplaceRepository.listAvailableCategoryTerms.mockResolvedValue([
    { name: 'Plumbing', slug: 'plumbing' },
  ]);
  searchRepository.search.mockResolvedValue({ items: [plumber], total: 1 });
  aiClient.scoreCandidateTexts.mockResolvedValue([0.3]);

  const response = await previewRecommendations('The lights keep flickering.', 5);

  expect(aiClient.parseRequestWithAi).toHaveBeenCalled();
  expect(response.results.map((item) => item.serviceId)).toEqual(['plumbing-1']);
});

test('asks for detail when semantic confidence is too low', async () => {
  aiClient.scoreCandidateTexts.mockResolvedValue([0.05, 0.03]);
  const response = await previewRecommendations('something odd at home', 5);
  expect(response.needsClarification).toBe(true);
  expect(response.results).toEqual([]);
});

test('returns an empty catalogue without calling the AI service', async () => {
  searchRepository.search.mockResolvedValue({ items: [], total: 0 });
  const response = await previewRecommendations('lights flicker', 5);
  expect(response.results).toEqual([]);
  expect(aiClient.scoreCandidateTexts).not.toHaveBeenCalled();
});
