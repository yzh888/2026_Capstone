const request = require('supertest');
const { app } = require('../src/app');

describe('POST /api/v1/recommendations/guide', () => {
  test.each(['hi', 'Hello!', 'good morning', '你好', 'How are you?'])('greets %s without recommending providers', async (text) => {
    const response = await request(app)
      .post('/api/v1/recommendations/guide')
      .send({ text });

    expect(response.status).toBe(200);
    expect(response.body.intent).toBe('greeting');
    expect(response.body.suggestedQueries.length).toBeGreaterThan(0);
  });

  test('redirects an unrelated question to the service-search task', async () => {
    const response = await request(app)
      .post('/api/v1/recommendations/guide')
      .send({ text: 'What is the weather tomorrow?' });

    expect(response.status).toBe(200);
    expect(response.body.intent).toBe('out_of_scope');
  });

  test('does not mistake a general factual question for a service request', async () => {
    const response = await request(app)
      .post('/api/v1/recommendations/guide')
      .send({ text: 'What is 2 + 2?' });

    expect(response.body.intent).toBe('out_of_scope');
  });

  test('asks for a detail when the request is empty of service information', async () => {
    const response = await request(app)
      .post('/api/v1/recommendations/guide')
      .send({ text: 'Something is wrong at home.' });

    expect(response.status).toBe(200);
    expect(response.body.intent).toBe('needs_detail');
  });

  test('asks for detail on an unknown single word', async () => {
    const response = await request(app)
      .post('/api/v1/recommendations/guide')
      .send({ text: 'asdfghjkl' });

    expect(response.body.intent).toBe('needs_detail');
  });

  test.each([
    'There is water dripping under my kitchen sink.',
    'My office is covered in dust.',
    'Hi, my lights keep flickering.',
    'I need my air conditioner fixed before the hot weather.',
    'What can I do about a leaking pipe?',
  ])('passes service request through: %s', async (text) => {
    const response = await request(app)
      .post('/api/v1/recommendations/guide')
      .send({ text });

    expect(response.status).toBe(200);
    expect(response.body.intent).toBe('service_request');
  });
});
