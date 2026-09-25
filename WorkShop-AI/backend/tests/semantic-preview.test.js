jest.mock('../src/repositories/search.repository', () => ({ search: jest.fn() }));
jest.mock('../src/services/ai-recommendation-client.service', () => ({
  parseRequestWithAi: jest.fn(),
  scoreCandidateTexts: jest.fn(),
}));

const searchRepository = require('../src/repositories/search.repository');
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
