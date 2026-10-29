jest.mock('../src/services/search.service');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'search-http-test-access-secret-32-characters-minimum';
process.env.JWT_REFRESH_SECRET = 'search-http-test-refresh-secret-different-32-minimum';

const request = require('supertest');
const searchService = require('../src/services/search.service');
const userRepository = require('../src/repositories/user.repository');
const { createTokenPair } = require('../src/services/token.service');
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
      null,
    );
  });

  test('normalises a supported currency before it reaches the service', async () => {
    searchService.search.mockResolvedValue(fakeSearchResponse());

    await request(app).get('/api/v1/search').query({ minPrice: '1000', currency: 'aud' });

    expect(searchService.search).toHaveBeenCalledWith(
      expect.objectContaining({ minPrice: 1000, currency: 'AUD' }),
      null,
    );
  });

  test('rejects an unsupported currency', async () => {
    const response = await request(app).get('/api/v1/search').query({ currency: 'XYZ' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(searchService.search).not.toHaveBeenCalled();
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

describe('GET /api/v1/search authentication', () => {
  const authenticatedUserId = '7c3f1a4e-2b6d-4f8a-9c1e-5d0b3a7e6f21';

  function accessTokenFor(userId) {
    return createTokenPair({ id: userId, roles: ['customer'] }).response.accessToken;
  }

  test('an anonymous search still succeeds and carries no user', async () => {
    searchService.search.mockResolvedValue(fakeSearchResponse());

    const response = await request(app).get('/api/v1/search');

    expect(response.status).toBe(200);
    expect(searchService.search).toHaveBeenCalledWith(expect.any(Object), null);
  });

  test('an authenticated search passes the userId taken from the access token', async () => {
    searchService.search.mockResolvedValue(fakeSearchResponse());

    const authLookup = jest.spyOn(userRepository, 'findAuthStateById').mockResolvedValue({
      id: authenticatedUserId,
      accountStatus: 'active',
      authVersion: 0,
      roles: ['customer'],
    });

    try {
      const response = await request(app)
        .get('/api/v1/search')
        .set('Authorization', `Bearer ${accessTokenFor(authenticatedUserId)}`);

      expect(response.status).toBe(200);
      expect(authLookup).toHaveBeenCalledWith(authenticatedUserId);
      expect(searchService.search).toHaveBeenCalledWith(expect.any(Object), authenticatedUserId);
    } finally {
      authLookup.mockRestore();
    }
  });

  test('a userId supplied in the query string is rejected rather than trusted', async () => {
    const response = await request(app)
      .get('/api/v1/search')
      .query({ userId: '7c3f1a4e-2b6d-4f8a-9c1e-5d0b3a7e6f21' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(searchService.search).not.toHaveBeenCalled();
  });

  test('an invalid bearer token is rejected instead of being treated as anonymous', async () => {
    const response = await request(app)
      .get('/api/v1/search')
      .set('Authorization', 'Bearer not-a-valid-jwt');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_ACCESS_TOKEN');
    expect(searchService.search).not.toHaveBeenCalled();
  });
});