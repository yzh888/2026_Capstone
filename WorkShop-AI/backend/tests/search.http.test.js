jest.mock('../src/services/search.service');

const request = require('supertest');
const searchService = require('../src/services/search.service');
const { app } = require('../src/app');

function fakeSearchResponse(results = []) {
  return { results, pagination: { page: 1, limit: 20, total: results.length, totalPages: results.length === 0 ? 0 : 1 } };
}

beforeEach(() => {
  searchService.search.mockReset();
});

describe('GET /api/v1/search', () => {
  test('returns 200 with the service result for a valid request', async () => {
    const fakeResult = fakeSearchResponse([{ id: 'service-1', title: 'Locksmith near you' }]);
    searchService.search.mockResolvedValue(fakeResult);

    const response = await request(app).get('/api/v1/search').query({ q: 'locksmith' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(fakeResult);
  });

  test('coerces numeric query strings before they reach the service', async () => {
    searchService.search.mockResolvedValue(fakeSearchResponse());

    await request(app).get('/api/v1/search').query({ lat: '-33.8', lng: '151.2', minRating: '4' });

    expect(searchService.search).toHaveBeenCalledWith(
      expect.objectContaining({ lat: -33.8, lng: 151.2, minRating: 4 }),
    );
  });

  test('returns the standard validation error for an invalid query', async () => {
    const response = await request(app).get('/api/v1/search').query({ lat: '91' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(searchService.search).not.toHaveBeenCalled();
  });

  test('calls the search service exactly once for a valid request', async () => {
    searchService.search.mockResolvedValue(fakeSearchResponse());

    await request(app).get('/api/v1/search');

    expect(searchService.search).toHaveBeenCalledTimes(1);
  });
});
