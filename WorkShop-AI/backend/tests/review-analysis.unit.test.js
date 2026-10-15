process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'unit-test-access-secret-with-32-characters-min';
process.env.JWT_REFRESH_SECRET = 'unit-test-refresh-secret-different-32-characters';

jest.mock('../src/repositories/review-analysis.repository');

const http = require('node:http');
const request = require('supertest');
const repository = require('../src/repositories/review-analysis.repository');
const { app } = require('../src/app');
const { getReviewAnalysisConfig } = require('../src/config/env');
const {
  MAX_RESPONSE_BYTES,
  parseRetryAfter,
  requestReviewAnalysis,
} = require('../src/services/ai-review-client.service');
const { createTokenPair } = require('../src/services/token.service');
const userRepository = require('../src/repositories/user.repository');
const service = require('../src/services/review-analysis.service');
const {
  createReviewAnalysisWorker,
  startReviewAnalysisWorker,
} = require('../src/jobs/review-analysis');
const { parseAnalysisResponse } = require('../src/validators/review-analysis.validators');

const REVIEW_ID = '5b0a2f3e-8c1d-4e5f-9a6b-7c8d9e0f1a2b';
const OTHER_ID = '6c1b3f4a-9d2e-4f60-8b7c-8d9e0f1a2b3c';
const PROVIDER_ID = '7d2c4a5b-0e3f-4a71-9c8d-9e0f1a2b3c4d';

const REVIEW_ANALYSIS_ENV = {
  REVIEW_ANALYSIS_ENABLED: 'true',
  REVIEW_ANALYSIS_SERVICE_URL: 'http://review-analysis.test/analyse',
  REVIEW_ANALYSIS_TIMEOUT_MS: '1000',
  REVIEW_ANALYSIS_RISK_THRESHOLD: '0.7',
  REVIEW_ANALYSIS_RISK_POLICY_VERSION: 'example-policy-1',
};

function validResponse(overrides = {}) {
  return {
    contractVersion: '1.0',
    reviewId: REVIEW_ID,
    sentiment: 'positive',
    sentimentScore: 0.91,
    complaints: [],
    strengths: ['punctuality', 'communication'],
    fakeRiskScore: 0.08,
    suspicious: false,
    suspiciousReasons: [],
    modelVersion: 'review-analysis-v1',
    ...overrides,
  };
}

function savedReview(overrides = {}) {
  return {
    id: REVIEW_ID,
    provider_id: PROVIDER_ID,
    review_text: 'Synthetic review: arrived on time and explained the work clearly.',
    overall_rating: 5,
    service_quality_rating: 5,
    communication_rating: 5,
    price_satisfaction_rating: 4,
    punctuality_rating: 5,
    created_at: new Date('2026-10-01T10:00:00Z'),
    reviewer_previous_review_count: 3,
    provider_reviews_last_24_hours: 2,
    ...overrides,
  };
}

function claimedTask(overrides = {}) {
  return {
    id: 'task-1',
    reviewId: REVIEW_ID,
    status: 'processing',
    claimToken: 'claim-1',
    attemptCount: 1,
    inputPayload: service.buildAnalysisInput(savedReview()),
    ...overrides,
  };
}

function jsonResponse(status, body, headers = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function setEnv(values) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearReviewAnalysisEnv() {
  setEnv(Object.fromEntries(Object.keys(REVIEW_ANALYSIS_ENV).map((key) => [key, undefined])));
}

const processOptions = { riskThreshold: 0.7, riskPolicyVersion: 'example-policy-1' };

beforeEach(() => {
  clearReviewAnalysisEnv();
  jest.resetAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('analysis response validation', () => {
  test('accepts a valid response', () => {
    expect(parseAnalysisResponse(validResponse(), REVIEW_ID)).toEqual(validResponse());
  });

  test('rejects a response for a different review', () => {
    expect(() => parseAnalysisResponse(validResponse({ reviewId: OTHER_ID }), REVIEW_ID)).toThrow(
      expect.objectContaining({ code: 'REVIEW_ID_MISMATCH', retryable: false }),
    );
  });

  test.each([['2.0'], [1], [undefined]])('rejects unsupported contract version %p', (version) => {
    expect(() => parseAnalysisResponse(validResponse({ contractVersion: version }), REVIEW_ID)).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_CONTRACT_VERSION', retryable: false }),
    );
  });

  test.each([
    ['sentiment outside the allowed set', { sentiment: 'happy' }],
    ['sentimentScore above 1', { sentimentScore: 1.01 }],
    ['sentimentScore below 0', { sentimentScore: -0.1 }],
    ['fakeRiskScore above 1', { fakeRiskScore: 1.5 }],
    ['fakeRiskScore not finite', { fakeRiskScore: Number.NaN }],
    ['fakeRiskScore as a string', { fakeRiskScore: '0.2' }],
    ['suspicious as a string', { suspicious: 'false' }],
    ['complaints with a non-string item', { complaints: [42] }],
    ['complaints with an empty item', { complaints: ['  '] }],
    ['too many strengths', { strengths: Array.from({ length: 21 }, (_, index) => `s${index}`) }],
    ['an over-long reason', { suspiciousReasons: ['x'.repeat(301)] }],
    ['an empty modelVersion', { modelVersion: ' ' }],
    ['a missing field', { complaints: undefined }],
    ['an unexpected extra field', { customerEmail: 'someone@example.test' }],
  ])('rejects %s', (_label, overrides) => {
    expect(() => parseAnalysisResponse(validResponse(overrides), REVIEW_ID)).toThrow(
      expect.objectContaining({ code: 'INVALID_RESPONSE', retryable: false }),
    );
  });

  test.each([[null], [[]], ['text']])('rejects a non-object body %p', (body) => {
    expect(() => parseAnalysisResponse(body, REVIEW_ID)).toThrow(
      expect.objectContaining({ code: 'INVALID_RESPONSE' }),
    );
  });
});

describe('analysis service client', () => {
  const options = { serviceUrl: 'http://review-analysis.test/analyse', timeoutMs: 1000 };

  test('posts the payload and returns the parsed body', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(200, validResponse()));
    const payload = claimedTask().inputPayload;

    await expect(requestReviewAnalysis(payload, options)).resolves.toEqual(validResponse());
    expect(fetchMock).toHaveBeenCalledWith(
      options.serviceUrl,
      expect.objectContaining({ method: 'POST', body: JSON.stringify(payload) }),
    );
  });

  test('treats invalid JSON as retryable', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(200, '{not json'));
    await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({
      code: 'INVALID_JSON',
      retryable: true,
    });
  });

  test('treats temporary server failures as retryable and reads Retry-After seconds', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(503, {}, { 'Retry-After': '7' }));
    await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      retryable: true,
      retryAfterMs: 7000,
    });
  });

  test('treats rate limiting as retryable', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(429, {}));
    await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
      retryAfterMs: null,
    });
  });

  test('reads Retry-After as an HTTP date', () => {
    const now = Date.parse('2026-10-01T10:00:00Z');
    expect(parseRetryAfter('Thu, 01 Oct 2026 10:00:30 GMT', now)).toBe(30_000);
    expect(parseRetryAfter('not a date', now)).toBeNull();
  });

  test.each([
    [401, 'SERVICE_AUTH_FAILED'],
    [403, 'SERVICE_AUTH_FAILED'],
    [400, 'REQUEST_REJECTED'],
    [422, 'REQUEST_REJECTED'],
  ])('treats HTTP %i as a terminal %s error', async (status, code) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(status, {}));
    await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({ code, retryable: false });
  });

  test('times out a slow service as a retryable error', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    await expect(requestReviewAnalysis({}, { ...options, timeoutMs: 20 })).rejects.toMatchObject({
      code: 'TIMEOUT',
      retryable: true,
    });
  });

  test('reports network failures as retryable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true,
    });
  });

  test('reports a cancelled request separately from a timeout', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const controller = new AbortController();
    const pending = requestReviewAnalysis({}, { ...options, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  describe('unsuccessful responses', () => {
    const BODY_TEXT = 'synthetic service error detail';

    function errorResponse(status, { headers = {}, failCleanup = false } = {}) {
      const state = { cancelled: false };
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ detail: BODY_TEXT })));
        },
        cancel() {
          state.cancelled = true;
          if (failCleanup) throw new Error('cleanup failed');
        },
      });
      state.response = new Response(body, { status, headers });
      return state;
    }

    test.each([
      [503, { code: 'SERVICE_UNAVAILABLE', retryable: true, retryAfterMs: 7000 }],
      [429, { code: 'RATE_LIMITED', retryable: true, retryAfterMs: 7000 }],
      [401, { code: 'SERVICE_AUTH_FAILED', retryable: false }],
      [400, { code: 'REQUEST_REJECTED', retryable: false }],
    ])('cancels the body of an HTTP %i response and keeps the error', async (status, expected) => {
      const reply = errorResponse(status, { headers: { 'Retry-After': '7' } });
      jest.spyOn(global, 'fetch').mockResolvedValue(reply.response);
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

      const error = await requestReviewAnalysis({}, options).catch((caught) => caught);

      expect(error).toMatchObject(expected);
      expect(reply.cancelled).toBe(true);
      expect(reply.response.bodyUsed).toBe(true);
      expect(error.message).not.toContain(BODY_TEXT);
      expect(logged).not.toHaveBeenCalled();
    });

    test('keeps the original service error when cleanup fails', async () => {
      const reply = errorResponse(503, { headers: { 'Retry-After': '7' }, failCleanup: true });
      jest.spyOn(global, 'fetch').mockResolvedValue(reply.response);

      await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        retryable: true,
        retryAfterMs: 7000,
      });
      expect(reply.cancelled).toBe(true);
    });
  });

  describe('response size limit', () => {
    const CHUNK_BYTES = 16 * 1024;

    // Serves the given chunks, or 16 KiB chunks forever when `chunks` is null.
    function streamedResponse(chunks) {
      const state = { pulls: 0, cancelled: false };
      const body = new ReadableStream({
        pull(controller) {
          state.pulls += 1;
          if (chunks === null) {
            controller.enqueue(new Uint8Array(CHUNK_BYTES).fill(32));
          } else if (chunks.length > 0) {
            controller.enqueue(chunks.shift());
          } else {
            controller.close();
          }
        },
        cancel() {
          state.cancelled = true;
        },
      });
      state.response = new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
      return state;
    }

    function paddedBody(totalBytes) {
      const json = JSON.stringify(validResponse());
      return json + ' '.repeat(totalBytes - Buffer.byteLength(json));
    }

    test('accepts a body of exactly the limit', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(200, paddedBody(MAX_RESPONSE_BYTES)));
      await expect(requestReviewAnalysis({}, options)).resolves.toEqual(validResponse());
    });

    test('rejects a body one byte over the limit as a terminal error', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(200, paddedBody(MAX_RESPONSE_BYTES + 1)));
      await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({
        code: 'RESPONSE_TOO_LARGE',
        retryable: false,
      });
    });

    test('stops reading an endless body and cancels it', async () => {
      const reply = streamedResponse(null);
      jest.spyOn(global, 'fetch').mockResolvedValue(reply.response);

      await expect(requestReviewAnalysis({}, options)).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
      expect(reply.cancelled).toBe(true);
      expect(reply.pulls).toBeLessThanOrEqual(MAX_RESPONSE_BYTES / CHUNK_BYTES + 2);
    });

    test('decodes characters that are split across chunks', async () => {
      const expected = validResponse({ suspiciousReasons: ['Aynı gün çok sayıda yorum'] });
      const bytes = new TextEncoder().encode(JSON.stringify(expected));
      const splitAt = bytes.findIndex((byte) => byte >= 0xc0) + 1;
      const reply = streamedResponse([bytes.slice(0, splitAt), bytes.slice(splitAt)]);
      jest.spyOn(global, 'fetch').mockResolvedValue(reply.response);

      await expect(requestReviewAnalysis({}, options)).resolves.toEqual(expected);
    });
  });

  describe('against a local HTTP server', () => {
    const paths = [];
    let server;
    let baseUrl;

    beforeAll(async () => {
      server = http.createServer((request, response) => {
        paths.push(request.url);
        if (request.url === '/redirect') {
          response.writeHead(307, { Location: '/elsewhere' });
          response.end();
          return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(request.url === '/large' ? ' '.repeat(MAX_RESPONSE_BYTES + 1) : JSON.stringify(validResponse()));
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    afterAll(async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    });

    test('reads a normal response', async () => {
      await expect(
        requestReviewAnalysis({}, { serviceUrl: `${baseUrl}/analyse`, timeoutMs: 2000 }),
      ).resolves.toEqual(validResponse());
    });

    test('refuses a redirect as a terminal error without sending the text elsewhere', async () => {
      await expect(
        requestReviewAnalysis({ reviewText: 'Synthetic text' }, { serviceUrl: `${baseUrl}/redirect`, timeoutMs: 2000 }),
      ).rejects.toMatchObject({ code: 'REDIRECT_NOT_ALLOWED', retryable: false });
      expect(paths).toContain('/redirect');
      expect(paths).not.toContain('/elsewhere');
    });

    test('rejects an oversized response', async () => {
      await expect(
        requestReviewAnalysis({}, { serviceUrl: `${baseUrl}/large`, timeoutMs: 2000 }),
      ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE', retryable: false });
    });
  });

  test('refuses to run without a configured endpoint', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await expect(requestReviewAnalysis({}, { timeoutMs: 1000 })).rejects.toMatchObject({
      code: 'SERVICE_NOT_CONFIGURED',
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('configuration', () => {
  test('is disabled unless explicitly enabled', async () => {
    await expect(service.enqueueReviewAnalysis(REVIEW_ID, {})).resolves.toEqual({
      outcome: 'disabled',
      analysis: null,
    });
    expect(repository.findAnalysisByReviewId).not.toHaveBeenCalled();
    expect(repository.insertAnalysisTask).not.toHaveBeenCalled();
    expect(startReviewAnalysisWorker()).toBeNull();
  });

  test.each([['ftp://review-analysis.test/analyse'], ['file:///tmp/analyse'], ['localhost:8000/analyse']])(
    'rejects the non-http service URL %p',
    (url) => {
      setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_SERVICE_URL: url });
      expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_SERVICE_URL: Use an http or https URL/);
    },
  );

  test('accepts an https service URL', () => {
    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_SERVICE_URL: 'https://review-analysis.test/analyse' });
    expect(getReviewAnalysisConfig().serviceUrl).toBe('https://review-analysis.test/analyse');
  });

  test('requires the endpoint, threshold and policy version when enabled', () => {
    setEnv({ REVIEW_ANALYSIS_ENABLED: 'true' });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_SERVICE_URL/);

    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_RISK_THRESHOLD: '' });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_RISK_THRESHOLD/);

    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_RISK_THRESHOLD: '1.2' });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_RISK_THRESHOLD/);

    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_RISK_POLICY_VERSION: undefined });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_RISK_POLICY_VERSION/);
  });

  test.each([
    ['missing', undefined],
    ['empty', ''],
    ['space-only', '   '],
    ['tab-only', '\t'],
    ['mixed-whitespace', ' \n '],
    ['non-numeric', 'abc'],
    ['negative', '-0.1'],
    ['greater-than-one', '1.01'],
  ])('rejects a %s risk threshold', (_label, value) => {
    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_RISK_THRESHOLD: value });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_RISK_THRESHOLD/);
  });

  test('trims a valid risk threshold and keeps its precision', () => {
    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_RISK_THRESHOLD: ' 0.70005 ' });
    expect(getReviewAnalysisConfig().riskThreshold).toBe(0.70005);
  });

  test('rejects a whitespace-only risk policy version', () => {
    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_RISK_POLICY_VERSION: '   ' });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_RISK_POLICY_VERSION/);
  });

  test('requires the lease to outlast the request timeout', () => {
    setEnv({ ...REVIEW_ANALYSIS_ENV, REVIEW_ANALYSIS_TIMEOUT_MS: '10000', REVIEW_ANALYSIS_LEASE_MS: '12000' });
    expect(() => getReviewAnalysisConfig()).toThrow(/REVIEW_ANALYSIS_LEASE_MS/);
  });

  test('reads a complete configuration', () => {
    setEnv(REVIEW_ANALYSIS_ENV);
    expect(getReviewAnalysisConfig()).toMatchObject({
      serviceUrl: 'http://review-analysis.test/analyse',
      timeoutMs: 1000,
      riskThreshold: 0.7,
      riskPolicyVersion: 'example-policy-1',
      batchSize: 5,
    });
  });
});

describe('building the analysis input', () => {
  test('uses saved data only and keeps the missing completion signal null', () => {
    const input = service.buildAnalysisInput(
      savedReview({ customer_id: 'customer-x', booking_id: 'booking-x', customer_email: 'x@example.test' }),
    );

    expect(input).toEqual({
      contractVersion: '1.0',
      reviewId: REVIEW_ID,
      reviewText: 'Synthetic review: arrived on time and explained the work clearly.',
      ratings: { overall: 5, serviceQuality: 5, communication: 5, priceSatisfaction: 4, punctuality: 5 },
      signals: {
        minutesAfterBookingCompletion: null,
        reviewerPreviousReviewCount: 3,
        providerReviewsLast24Hours: 2,
      },
    });
  });
});

describe('enqueueing', () => {
  beforeEach(() => setEnv(REVIEW_ANALYSIS_ENV));

  test('creates a pending task with the stored input', async () => {
    const client = { query: jest.fn() };
    repository.findAnalysisByReviewId.mockResolvedValue(null);
    repository.findReviewForAnalysis.mockResolvedValue(savedReview());
    repository.insertAnalysisTask.mockImplementation(async (task) => ({ ...task, id: 'task-1' }));

    const result = await service.enqueueReviewAnalysis(REVIEW_ID, client);

    expect(result.outcome).toBe('created');
    expect(repository.insertAnalysisTask).toHaveBeenCalledWith(
      {
        reviewId: REVIEW_ID,
        contractVersion: '1.0',
        status: 'pending',
        skipReason: null,
        inputPayload: service.buildAnalysisInput(savedReview()),
      },
      client,
    );
  });

  test('skips a rating-only review without inventing a result', async () => {
    repository.findAnalysisByReviewId.mockResolvedValue(null);
    repository.findReviewForAnalysis.mockResolvedValue(savedReview({ review_text: null }));
    repository.insertAnalysisTask.mockImplementation(async (task) => task);

    const result = await service.enqueueReviewAnalysis(REVIEW_ID, {});

    expect(result.analysis).toEqual({
      reviewId: REVIEW_ID,
      contractVersion: '1.0',
      status: 'skipped',
      skipReason: 'NO_REVIEW_TEXT',
      inputPayload: null,
    });
  });

  test('keeps an existing task untouched', async () => {
    const existing = { reviewId: REVIEW_ID, status: 'completed' };
    repository.findAnalysisByReviewId.mockResolvedValue(existing);

    await expect(service.enqueueReviewAnalysis(REVIEW_ID, {})).resolves.toEqual({
      outcome: 'existing',
      analysis: existing,
    });
    expect(repository.insertAnalysisTask).not.toHaveBeenCalled();
  });

  test('lets database errors reach the caller so the transaction rolls back', async () => {
    const failure = Object.assign(new Error('relation "review_analyses" does not exist'), { code: '42P01' });
    repository.findAnalysisByReviewId.mockRejectedValue(failure);

    await expect(service.enqueueReviewAnalysis(REVIEW_ID, {})).rejects.toBe(failure);
  });
});

describe('processing a claimed task', () => {
  test('saves a valid result and decides suspicion from the configured threshold', async () => {
    repository.completeTask.mockResolvedValue(true);
    const analyze = jest.fn().mockResolvedValue(
      validResponse({ fakeRiskScore: 0.65, suspicious: true, suspiciousReasons: ['burst of reviews'] }),
    );

    const outcome = await service.processClaimedTask(claimedTask(), { ...processOptions, analyze });

    expect(outcome).toBe('completed');
    expect(analyze).toHaveBeenCalledWith(claimedTask().inputPayload, { signal: undefined });
    expect(repository.completeTask).toHaveBeenCalledWith('task-1', 'claim-1', {
      sentiment: 'positive',
      sentimentScore: 0.91,
      complaints: [],
      strengths: ['punctuality', 'communication'],
      fakeRiskScore: 0.65,
      isSuspicious: false,
      serviceReportedSuspicious: true,
      suspiciousReasons: ['burst of reviews'],
      modelVersion: 'review-analysis-v1',
      riskThreshold: 0.7,
      riskPolicyVersion: 'example-policy-1',
    });
  });

  test('marks a score at the threshold as suspicious', async () => {
    repository.completeTask.mockResolvedValue(true);
    const analyze = jest.fn().mockResolvedValue(validResponse({ fakeRiskScore: 0.7 }));

    await service.processClaimedTask(claimedTask(), { ...processOptions, analyze });

    expect(repository.completeTask.mock.calls[0][2].isSuspicious).toBe(true);
  });

  test.each([
    [0.70004, false],
    [0.70005, true],
    [0.700051, true],
  ])('passes the unrounded score %p and a five-decimal threshold to storage', async (score, suspicious) => {
    repository.completeTask.mockResolvedValue(true);
    const analyze = jest.fn().mockResolvedValue(validResponse({ fakeRiskScore: score, sentimentScore: 0.123456789 }));

    await service.processClaimedTask(claimedTask(), {
      analyze,
      riskThreshold: 0.70005,
      riskPolicyVersion: 'example-policy-precision',
    });

    expect(repository.completeTask.mock.calls[0][2]).toMatchObject({
      fakeRiskScore: score,
      sentimentScore: 0.123456789,
      riskThreshold: 0.70005,
      isSuspicious: suspicious,
    });
  });

  test('schedules a retry after a retryable failure', async () => {
    repository.scheduleRetry.mockResolvedValue(true);
    const analyze = jest.fn().mockRejectedValue(Object.assign(new Error('timeout'), { code: 'TIMEOUT', retryable: true }));

    await expect(service.processClaimedTask(claimedTask(), { ...processOptions, analyze })).resolves.toBe('retry');
    expect(repository.scheduleRetry).toHaveBeenCalledWith('task-1', 'claim-1', 'TIMEOUT', 30_000);
  });

  test('honours Retry-After within the maximum delay', async () => {
    repository.scheduleRetry.mockResolvedValue(true);
    const rateLimited = (retryAfterMs) =>
      jest.fn().mockRejectedValue(Object.assign(new Error('429'), { code: 'RATE_LIMITED', retryable: true, retryAfterMs }));

    await service.processClaimedTask(claimedTask(), { ...processOptions, analyze: rateLimited(45_000) });
    await service.processClaimedTask(claimedTask({ attemptCount: 2 }), {
      ...processOptions,
      analyze: rateLimited(24 * 3600 * 1000),
    });

    expect(repository.scheduleRetry.mock.calls[0][3]).toBe(45_000);
    expect(repository.scheduleRetry.mock.calls[1][3]).toBe(10 * 60_000);
  });

  test('fails the task once three attempts are used', async () => {
    repository.failTask.mockResolvedValue(true);
    const analyze = jest.fn().mockRejectedValue(Object.assign(new Error('503'), { code: 'SERVICE_UNAVAILABLE', retryable: true }));

    const outcome = await service.processClaimedTask(claimedTask({ attemptCount: 3 }), { ...processOptions, analyze });

    expect(outcome).toBe('failed');
    expect(repository.failTask).toHaveBeenCalledWith('task-1', 'claim-1', 'SERVICE_UNAVAILABLE');
    expect(repository.scheduleRetry).not.toHaveBeenCalled();
  });

  test.each([
    ['an invalid field', validResponse({ fakeRiskScore: 3 }), 'INVALID_RESPONSE'],
    ['a different review', validResponse({ reviewId: OTHER_ID }), 'REVIEW_ID_MISMATCH'],
    ['an unsupported version', validResponse({ contractVersion: '9.9' }), 'UNSUPPORTED_CONTRACT_VERSION'],
  ])('fails immediately on %s', async (_label, body, code) => {
    repository.failTask.mockResolvedValue(true);
    const analyze = jest.fn().mockResolvedValue(body);

    await expect(service.processClaimedTask(claimedTask(), { ...processOptions, analyze })).resolves.toBe('failed');
    expect(repository.failTask).toHaveBeenCalledWith('task-1', 'claim-1', code);
    expect(repository.completeTask).not.toHaveBeenCalled();
  });

  test.each([['SERVICE_AUTH_FAILED'], ['REDIRECT_NOT_ALLOWED'], ['RESPONSE_TOO_LARGE']])(
    'fails immediately on a terminal %s error',
    async (code) => {
      repository.failTask.mockResolvedValue(true);
      const analyze = jest.fn().mockRejectedValue(Object.assign(new Error(code), { code, retryable: false }));

      await expect(service.processClaimedTask(claimedTask(), { ...processOptions, analyze })).resolves.toBe('failed');
      expect(repository.failTask).toHaveBeenCalledWith('task-1', 'claim-1', code);
      expect(repository.scheduleRetry).not.toHaveBeenCalled();
    },
  );

  test('reports a stale response when the claim is no longer current', async () => {
    repository.completeTask.mockResolvedValue(false);
    const analyze = jest.fn().mockResolvedValue(validResponse());

    await expect(service.processClaimedTask(claimedTask(), { ...processOptions, analyze })).resolves.toBe('stale');
  });

  test('releases the task when the worker cancels the request', async () => {
    repository.releaseTask.mockResolvedValue(true);
    const controller = new AbortController();
    controller.abort();
    const analyze = jest.fn().mockRejectedValue(Object.assign(new Error('cancelled'), { code: 'CANCELLED', retryable: true }));

    const outcome = await service.processClaimedTask(claimedTask(), {
      ...processOptions,
      analyze,
      signal: controller.signal,
    });

    expect(outcome).toBe('released');
    expect(repository.releaseTask).toHaveBeenCalledWith('task-1', 'claim-1');
  });
});

describe('provider summary', () => {
  function counts(overrides = {}) {
    return {
      total_review_count: 0,
      completed_count: 0,
      pending_count: 0,
      processing_count: 0,
      failed_count: 0,
      skipped_count: 0,
      not_queued_count: 0,
      positive_count: 0,
      negative_count: 0,
      neutral_count: 0,
      mixed_count: 0,
      suspicious_count: 0,
      average_fake_risk_score: null,
      ...overrides,
    };
  }

  beforeEach(() => {
    setEnv(REVIEW_ANALYSIS_ENV);
    repository.providerExists.mockResolvedValue(true);
    repository.listProviderAnalysisVersions.mockResolvedValue([]);
  });

  test('returns null ratios when nothing has been analysed', async () => {
    repository.getProviderAnalysisCounts.mockResolvedValue(
      counts({ total_review_count: 3, pending_count: 1, skipped_count: 1, not_queued_count: 1 }),
    );

    const summary = await service.getProviderAnalysisSummary(PROVIDER_ID);

    expect(summary).toMatchObject({
      totalReviewCount: 3,
      completedCount: 0,
      pendingCount: 1,
      skippedCount: 1,
      notQueuedCount: 1,
      analysisCoverage: 0,
      suspiciousCount: 0,
      suspiciousRatio: null,
      averageFakeRiskScore: null,
      sentimentRatios: { positive: null, negative: null, neutral: null, mixed: null },
    });
  });

  test('uses completed analyses as the denominator', async () => {
    repository.getProviderAnalysisCounts.mockResolvedValue(
      counts({
        total_review_count: 8,
        completed_count: 4,
        failed_count: 2,
        not_queued_count: 2,
        positive_count: 3,
        negative_count: 1,
        suspicious_count: 1,
        average_fake_risk_score: '0.2750000000',
      }),
    );

    const summary = await service.getProviderAnalysisSummary(PROVIDER_ID);

    expect(summary).toMatchObject({
      analysisCoverage: 0.5,
      suspiciousRatio: 0.25,
      averageFakeRiskScore: 0.275,
      sentimentCounts: { positive: 3, negative: 1, neutral: 0, mixed: 0 },
      sentimentRatios: { positive: 0.75, negative: 0.25, neutral: 0, mixed: 0 },
      ratioDenominator: 'completedCount',
    });
  });

  test('reports an unknown provider', async () => {
    repository.providerExists.mockResolvedValue(false);
    await expect(service.getProviderAnalysisSummary(PROVIDER_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: 'PROVIDER_NOT_FOUND',
    });
  });

  test('is unavailable while the feature is disabled', async () => {
    clearReviewAnalysisEnv();
    await expect(service.getProviderAnalysisSummary(PROVIDER_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: 'REVIEW_ANALYSIS_DISABLED',
    });
    expect(repository.getProviderAnalysisCounts).not.toHaveBeenCalled();
  });
});

describe('worker', () => {
  const config = {
    batchSize: 5,
    leaseMs: 60_000,
    pollIntervalMs: 30_000,
    riskThreshold: 0.7,
    riskPolicyVersion: 'example-policy-1',
  };
  const quietLogger = { error: jest.fn() };

  function cancellableAnalyze() {
    return jest.fn(
      (_payload, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED', retryable: true })),
          );
        }),
    );
  }

  test('claims a bounded batch and processes each task', async () => {
    repository.failExhaustedExpiredTasks.mockResolvedValue(0);
    repository.claimDueTasks.mockResolvedValue([claimedTask(), claimedTask({ id: 'task-2', claimToken: 'claim-2' })]);
    repository.completeTask.mockResolvedValue(true);
    const analyze = jest.fn().mockResolvedValue(validResponse());
    const worker = createReviewAnalysisWorker({ config, analyze, logger: quietLogger });

    await expect(worker.runOnce()).resolves.toEqual({ claimed: 2, outcomes: ['completed', 'completed'] });
    expect(repository.failExhaustedExpiredTasks).toHaveBeenCalledWith(3);
    expect(repository.claimDueTasks).toHaveBeenCalledWith({ limit: 5, leaseMs: 60_000, maxAttempts: 3 });
  });

  test('runs on its timer and leaves no timer behind after stop', async () => {
    jest.useFakeTimers();
    repository.failExhaustedExpiredTasks.mockResolvedValue(0);
    repository.claimDueTasks.mockResolvedValue([]);
    const worker = createReviewAnalysisWorker({ config, analyze: jest.fn(), logger: quietLogger });

    worker.start();
    expect(worker.hasScheduledRun()).toBe(true);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(repository.claimDueTasks).toHaveBeenCalledTimes(1);
    expect(worker.hasScheduledRun()).toBe(true);

    await worker.stop();
    expect(worker.hasScheduledRun()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);

    await jest.advanceTimersByTimeAsync(120_000);
    expect(repository.claimDueTasks).toHaveBeenCalledTimes(1);
  });

  test('cancels in-flight requests on stop and waits for them before resolving', async () => {
    repository.failExhaustedExpiredTasks.mockResolvedValue(0);
    repository.claimDueTasks.mockResolvedValue([claimedTask()]);
    repository.releaseTask.mockResolvedValue(true);
    const analyze = cancellableAnalyze();
    const worker = createReviewAnalysisWorker({ config, analyze, logger: quietLogger });

    const run = worker.runOnce();
    await new Promise((resolve) => setImmediate(resolve));
    expect(analyze).toHaveBeenCalledTimes(1);

    await worker.stop();

    expect(repository.releaseTask).toHaveBeenCalledWith('task-1', 'claim-1');
    await expect(run).resolves.toEqual({ claimed: 1, outcomes: ['released'] });
    await expect(worker.runOnce()).resolves.toEqual({ claimed: 0, outcomes: [] });
    expect(repository.claimDueTasks).toHaveBeenCalledTimes(1);
  });

  test('keeps running after a database error in one batch', async () => {
    const failure = new Error('connection refused');
    repository.failExhaustedExpiredTasks.mockRejectedValue(failure);
    const worker = createReviewAnalysisWorker({ config, analyze: jest.fn(), logger: quietLogger });

    await expect(worker.runOnce()).resolves.toMatchObject({ claimed: 0, error: failure });
    expect(quietLogger.error).toHaveBeenCalled();
  });
});

describe('analysis endpoints - access control', () => {
  function bearer(roles) {
    const { accessToken } = createTokenPair({ id: OTHER_ID, roles }).response;
    return { Authorization: `Bearer ${accessToken}` };
  }

  beforeEach(() => {
    jest.spyOn(userRepository, 'findAuthStateById').mockResolvedValue({
      id: OTHER_ID,
      accountStatus: 'active',
      authVersion: 0,
      roles: ['admin'],
    });
  });

  test('requires authentication', async () => {
    const response = await request(app).get(`/api/v1/review-analyses/reviews/${REVIEW_ID}`);
    expect(response.status).toBe(401);
  });

  test.each([[['customer']], [['provider']], [['customer', 'provider']]])('refuses role %p', async (roles) => {
    const responses = await Promise.all([
      request(app).get(`/api/v1/review-analyses/reviews/${REVIEW_ID}`).set(bearer(roles)),
      request(app).get(`/api/v1/review-analyses/providers/${PROVIDER_ID}/summary`).set(bearer(roles)),
    ]);
    expect(responses.map((response) => response.status)).toEqual([403, 403]);
    expect(repository.findAnalysisByReviewId).not.toHaveBeenCalled();
  });

  test('validates ids for admins', async () => {
    const response = await request(app).get('/api/v1/review-analyses/reviews/not-a-uuid').set(bearer(['admin']));
    expect(response.status).toBe(400);
  });

  test('reports the disabled feature to admins', async () => {
    const response = await request(app).get(`/api/v1/review-analyses/reviews/${REVIEW_ID}`).set(bearer(['admin']));
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('REVIEW_ANALYSIS_DISABLED');
  });

  test('returns the analysis to admins without the stored input or claim token', async () => {
    setEnv(REVIEW_ANALYSIS_ENV);
    repository.findAnalysisByReviewId.mockResolvedValue({
      reviewId: REVIEW_ID,
      status: 'completed',
      inputPayload: { reviewText: 'Synthetic text' },
      claimToken: null,
      fakeRiskScore: 0.1,
      isSuspicious: false,
    });

    const response = await request(app).get(`/api/v1/review-analyses/reviews/${REVIEW_ID}`).set(bearer(['admin']));

    expect(response.status).toBe(200);
    expect(response.body.analysis).toMatchObject({ reviewId: REVIEW_ID, status: 'completed', fakeRiskScore: 0.1 });
    expect(response.body.analysis).not.toHaveProperty('inputPayload');
    expect(response.body.analysis).not.toHaveProperty('claimToken');
  });
});
