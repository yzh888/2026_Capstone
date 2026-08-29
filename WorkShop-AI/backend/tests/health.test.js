const request = require('supertest');
const { app } = require('../src/app');

describe('WorkShop AI API', () => {
  test('GET /api/v1/health returns the V1 process health response', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body).toEqual({
      status: 'ok',
      service: 'workshop-ai-api',
      apiVersion: 'v1',
    });
  });

  test('unknown routes return a structured 404 response', async () => {
    const response = await request(app).get('/api/v1/unknown');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /api/v1/unknown',
      },
    });
  });
});

