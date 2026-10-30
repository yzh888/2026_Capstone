process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'ai-v3-unit-test-access-secret-32-characters-min';
process.env.JWT_REFRESH_SECRET = 'ai-v3-unit-test-refresh-secret-different-32-min';
// Keep the module disabled even if a local .env enables it.
process.env.AI_V3_ENABLED = 'false';

const request = require('supertest');
const { app } = require('../src/app');
const { createAiV3Runtime } = require('../src/ai-v3');
const { getAiV3RuntimeConfig } = require('../src/ai-v3/config/env');
const { createResponsesClient } = require('../src/ai-v3/llm/responses-client');
const { createConversationService } = require('../src/ai-v3/services/conversation.service');
const { createTokenPair } = require('../src/services/token.service');
const userRepository = require('../src/repositories/user.repository');

const TEST_USER_ID = '7d0c5a1e-4b2f-4c3d-9e8f-0a1b2c3d4e5f';
const REFERENCE_SECRET = 'ab'.repeat(32);
const enabledValues = {
  AI_V3_ENABLED: 'true',
  AI_V3_MODEL: 'gpt-6-luna',
  AI_V3_REFERENCE_SECRET: REFERENCE_SECRET,
  AI_V3_API_KEY: 'test-key-never-sent',
};

function authHeader(roles) {
  const { accessToken } = createTokenPair({ id: TEST_USER_ID, roles }).response;
  return { Authorization: `Bearer ${accessToken}` };
}

describe('AI V3 configuration', () => {
  test('is disabled by default and builds no runtime', () => {
    const config = getAiV3RuntimeConfig({});
    expect(config).toEqual({ enabled: false, valid: true });
    expect(createAiV3Runtime(config)).toBeNull();
  });

  test('marks an enabled module without a model or secret as invalid', () => {
    expect(getAiV3RuntimeConfig({ AI_V3_ENABLED: 'true' })).toEqual({
      enabled: true, valid: false, errorCode: 'AI_V3_INVALID_CONFIG',
    });
    expect(getAiV3RuntimeConfig({ ...enabledValues, AI_V3_REFERENCE_SECRET: 'short' }).valid).toBe(false);
    expect(getAiV3RuntimeConfig({ ...enabledValues, AI_V3_API_KEY: '' }).valid).toBe(false);
  });

  test('rejects an unknown base URL', () => {
    const config = getAiV3RuntimeConfig({ ...enabledValues, AI_V3_BASE_URL: 'https://example.test/v1' });
    expect(config.valid).toBe(false);
  });

  test('accepts a complete configuration with the handoff defaults', () => {
    const config = getAiV3RuntimeConfig(enabledValues);
    expect(config).toMatchObject({
      enabled: true, valid: true, provider: 'openai', model: 'gpt-6-luna', reasoningEffort: 'medium',
      timeoutMs: 45000, maxToolRounds: 8, maxToolCalls: 20, maxOutputTokens: 2048,
    });
  });

  test.each(['low', 'medium'])('preserves the explicit %s override through the Responses adapter', async effort => {
    const config = getAiV3RuntimeConfig({ ...enabledValues, AI_V3_REASONING_EFFORT: effort });
    expect(config).toMatchObject({ valid: true, model: 'gpt-6-luna', reasoningEffort: effort,
      timeoutMs: 45000, maxOutputTokens: 2048, maxToolRounds: 8, maxToolCalls: 20 });
    const create = jest.fn().mockResolvedValue({ status: 'completed', output: [] });
    await createResponsesClient(config, { sdk: { responses: { create } } }).createResponse({
      input: [], tools: [], outputSchema: {}, instructions: 'test',
      signal: new AbortController().signal, remainingMs: config.timeoutMs,
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({ model: 'gpt-6-luna', reasoning: { effort },
      max_output_tokens: 2048, parallel_tool_calls: false, store: false });
    expect(create.mock.calls[0][1]).toMatchObject({ timeout: 45000, maxRetries: 0 });
  });

  test('keeps invalid efforts and incompatible reference-provider defaults fail-closed', () => {
    expect(getAiV3RuntimeConfig({ ...enabledValues, AI_V3_REASONING_EFFORT: 'unbounded' }).valid).toBe(false);
    const reference = { AI_V3_ENABLED: 'true', AI_V3_PROVIDER: 'groq', AI_V3_MODEL: 'openai/gpt-oss-120b',
      GROQ_API_KEY: 'synthetic-reference-key-never-sent', AI_V3_REFERENCE_SECRET: REFERENCE_SECRET };
    expect(getAiV3RuntimeConfig(reference).valid).toBe(false);
    expect(getAiV3RuntimeConfig({ ...reference, AI_V3_REASONING_EFFORT: 'low' })).toMatchObject({ valid: true, reasoningEffort: 'low' });
  });
});

describe('AI V3 initialisation', () => {
  test('a disabled module is not ready and reports no error', async () => {
    const service = createConversationService({ config: { enabled: false, valid: true } });
    await expect(service.initialize()).resolves.toEqual({ ready: false, interruptedTurns: 0, interruptedEvents: 0 });
  });

  test('invalid configuration resolves with a controlled error code', async () => {
    const service = createConversationService({ config: { enabled: true, valid: false } });
    await expect(service.initialize()).resolves.toEqual({ ready: false, error_code: 'AI_V3_UNAVAILABLE' });
  });

  test('a database failure during recovery resolves with a controlled error code', async () => {
    const transaction = jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED'));
    const service = createConversationService({ config: { enabled: true, valid: true }, transaction });
    await expect(service.initialize()).resolves.toEqual({ ready: false, error_code: 'AI_V3_UNAVAILABLE' });
    expect(service.isReady()).toBe(false);
  });
});

describe('AI V3 routes in the main app', () => {
  test('require a login', async () => {
    const response = await request(app).post('/api/v1/ai-v3/conversations').send({});
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED');
  });

  test('reject provider and admin accounts', async () => {
    const authLookup = jest.spyOn(userRepository, 'findAuthStateById')
      .mockResolvedValueOnce({
        id: TEST_USER_ID,
        accountStatus: 'active',
        authVersion: 0,
        roles: ['provider'],
      })
      .mockResolvedValueOnce({
        id: TEST_USER_ID,
        accountStatus: 'active',
        authVersion: 0,
        roles: ['admin'],
      });

    try {
      for (const roles of [['provider'], ['admin']]) {
        const response = await request(app)
          .get(`/api/v1/ai-v3/conversations/${TEST_USER_ID}`)
          .set(authHeader(roles));

        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe('FORBIDDEN');
      }

      expect(authLookup).toHaveBeenCalledTimes(2);
      expect(authLookup).toHaveBeenCalledWith(TEST_USER_ID);
    } finally {
      authLookup.mockRestore();
    }
  });

  test('return AI_V3_DISABLED to a customer while the module is off', async () => {
    const authLookup = jest.spyOn(userRepository, 'findAuthStateById')
      .mockResolvedValue({
        id: TEST_USER_ID,
        accountStatus: 'active',
        authVersion: 0,
        roles: ['customer'],
      });

    try {
      const response = await request(app)
        .post('/api/v1/ai-v3/conversations')
        .set(authHeader(['customer']))
        .send({ client_request_id: '5f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a' });

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        error: { code: 'AI_V3_DISABLED', message: 'AI V3 is disabled.' },
      });
      expect(authLookup).toHaveBeenCalledWith(TEST_USER_ID);
    } finally {
      authLookup.mockRestore();
    }
  });

  test('leave the other API routes unchanged', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    const unknown = await request(app).get('/api/v1/ai-v3-missing');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });
});

describe('AI V3 model client', () => {
  const config = getAiV3RuntimeConfig(enabledValues);
  const turnInput = {
    input: [], tools: [], outputSchema: { type: 'object' }, instructions: 'test',
    signal: new AbortController().signal, remainingMs: 5000,
  };

  test('sends serial, unstored requests without SDK retries', async () => {
    const create = jest.fn().mockResolvedValue({ status: 'completed', output: [] });
    const client = createResponsesClient(config, { sdk: { responses: { create } } });
    await client.createResponse(turnInput);

    const [body, options] = create.mock.calls[0];
    expect(body).toMatchObject({ model: 'gpt-6-luna', reasoning: { effort: 'medium' }, max_output_tokens: 2048, parallel_tool_calls: false, store: false });
    expect(options).toMatchObject({ maxRetries: 0 });
  });

  test('hides provider error details', async () => {
    const create = jest.fn().mockRejectedValue(new Error('401 invalid key test-key-never-sent'));
    const client = createResponsesClient(config, { sdk: { responses: { create } } });
    const failure = client.createResponse(turnInput);
    await expect(failure).rejects.toMatchObject({ statusCode: 503, code: 'AI_V3_MODEL_UNAVAILABLE' });
    await expect(failure).rejects.not.toHaveProperty('message', expect.stringContaining('test-key'));
  });
});

describe('server startup', () => {
  function startServer(initializeAiV3) {
    const listen = jest.fn((_port, callback) => {
      callback();
      return {};
    });
    const closePool = jest.fn().mockResolvedValue();
    const startJobs = jest.fn();
    jest.isolateModules(() => {
      jest.doMock('../src/app', () => ({ app: { listen } }));
      jest.doMock('../src/ai-v3', () => ({ initializeAiV3 }));
      jest.doMock('../src/config/database', () => ({ closePool }));
      jest.doMock('../src/realtime/realtime.server', () => ({ attachRealtime: jest.fn(), closeRealtime: jest.fn() }));
      jest.doMock('../src/jobs/notification-reminders', () => ({
        startNotificationJobs: startJobs, stopNotificationJobs: jest.fn(),
      }));
      jest.doMock('../src/jobs/review-analysis', () => ({
        startReviewAnalysisWorker: jest.fn(), stopReviewAnalysisWorker: jest.fn(),
      }));
      require('../src/server');
    });
    return { listen, closePool, startJobs };
  }

  let exit;
  let warn;
  let error;
  let on;

  beforeEach(() => {
    exit = jest.spyOn(process, 'exit').mockImplementation(() => {});
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    on = jest.spyOn(process, 'on').mockImplementation(() => process);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('waits for AI V3 initialisation before listening', async () => {
    let finish;
    const initializeAiV3 = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    const { listen, startJobs } = startServer(initializeAiV3);

    expect(initializeAiV3).toHaveBeenCalledTimes(1);
    expect(listen).not.toHaveBeenCalled();
    finish({ ready: true, interruptedTurns: 0, interruptedEvents: 0 });
    await new Promise(setImmediate);
    expect(listen).toHaveBeenCalledTimes(1);
    expect(startJobs).toHaveBeenCalledTimes(1);
    expect(on).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
  });

  test('still listens when initialisation returns a controlled error code', async () => {
    const { listen } = startServer(jest.fn().mockResolvedValue({ ready: false, error_code: 'AI_V3_UNAVAILABLE' }));
    await new Promise(setImmediate);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('AI_V3_UNAVAILABLE'));
    expect(listen).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
  });

  test('does not listen when initialisation throws unexpectedly', async () => {
    const { listen, closePool } = startServer(jest.fn().mockRejectedValue(new Error('unexpected')));
    await new Promise(setImmediate);
    await new Promise(setImmediate);
    expect(listen).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('Startup failed', expect.any(Error));
    expect(closePool).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
