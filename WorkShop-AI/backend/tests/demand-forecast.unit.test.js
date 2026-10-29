describe('demand forecast AI client', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.resetModules();
    process.env.AI_SERVICE_URL = 'http://ai.test';
    process.env.AI_SERVICE_TIMEOUT_MS = '10000';
  });

  afterEach(() => { global.fetch = originalFetch; });

  test('requests a bounded forecast and accepts the explicit proxy response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        history: [{ date: '2025-12-31', actual: 2 }],
        forecast: [{ date: '2026-01-01', predicted: 3, low: 1, high: 4 }],
        model: { isProxy: true },
      }),
    });
    const service = require('../src/services/demand-forecast.service');
    const result = await service.getForecast({ category: 'plumbing', region: 'Şahinbey', days: 7 });
    expect(result.forecast).toHaveLength(1);
    expect(global.fetch.mock.calls[0][0]).toContain('category=plumbing');
    expect(global.fetch.mock.calls[0][0]).toContain('region=%C5%9Eahinbey');
    expect(global.fetch.mock.calls[0][0]).toContain('days=7');
  });

  test('rejects a response that hides its proxy status', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ history: [], forecast: [], model: { isProxy: false } }),
    });
    const service = require('../src/services/demand-forecast.service');
    await expect(service.getForecast({ category: 'plumbing', days: 7 }))
      .rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE', statusCode: 502 });
  });
});
