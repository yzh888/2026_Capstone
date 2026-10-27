const { randomUUID } = require('node:crypto');
const { createResponsesClient } = require('../src/ai-v3/llm/responses-client');
const { getAiV3RuntimeConfig } = require('../src/ai-v3/config/env');
const { initialTaskState, executionUpdateSchema } = require('../src/ai-v3/orchestration/conversation-state');
const { createReasoningLoop } = require('../src/ai-v3/orchestration/reasoning-loop');
const { createEvents } = require('../src/ai-v3/observability/events');
const { APIConnectionError, APIConnectionTimeoutError } = require('openai');
const config = getAiV3RuntimeConfig({ AI_V3_ENABLED: 'true', AI_V3_MODEL: 'gpt-6-luna',
  AI_V3_REASONING_EFFORT: 'low', AI_V3_API_KEY: 'synthetic-key-never-sent', AI_V3_REFERENCE_SECRET: 'ab'.repeat(32) });
const input = () => ({ input: [], tools: [], outputSchema: {}, instructions: 'synthetic-private-prompt',
  signal: new AbortController().signal, remainingMs: 1000 });
const sdk = error => ({ responses: { create: jest.fn().mockRejectedValue(error) } });

test.each([[401, 'authentication'], [403, 'permission'], [429, 'rate_limit'], [400, 'invalid_request'], [503, 'upstream']])(
  'classifies SDK status %i without retaining any provider text', async (status, category) => {
    const client = createResponsesClient(config, { sdk: sdk(Object.assign(new Error('secret-provider-payload'), {
      status, headers: { authorization: 'secret-key' }, error: { prompt: 'private' }, request_id: 'private-id',
    })) });
    const failure = await client.createResponse(input()).catch(e => e);
    expect(failure).toMatchObject({ statusCode: 503, code: 'AI_V3_MODEL_UNAVAILABLE', sdkFailure: { category, http_status: status, timeout: false } });
    expect(JSON.stringify(failure)).not.toMatch(/secret|private/);
    expect(failure.cause).toBeUndefined();
  });

test.each([['APIConnectionError', 'connection', false], ['APIConnectionTimeoutError', 'timeout', true], ['unknown-private-name', 'unknown', false]])(
  'classifies transport %s using a fixed enum only', async (name, category, timeout) => {
    const client = createResponsesClient(config, { sdk: sdk({ name, status: 'private-status', message: 'private-body' }) });
    const failure = await client.createResponse(input()).catch(e => e);
    expect(failure.sdkFailure).toEqual({ category, http_status: null, timeout });
  });

test('retains only validated diagnostics through runtime metadata and internal events', async () => {
  const client = createResponsesClient(config, { sdk: sdk({ status: 429, message: 'private-body' }) });
  const updates = [], logs = [];
  const run = createReasoningLoop({ config, client, dispatcher: { dispatch: jest.fn() },
    getContext: async () => ({ state: initialTaskState(), modelContext: {}, turn: { body: 'synthetic question' } }),
    emit: createEvents(e => logs.push(e)),
  });
  await expect(run({ scope: { conversation_id: randomUUID(), turn_id: randomUUID(), task_revision: 0 },
    deadline: new Date(Date.now() + 5000), signal: new AbortController().signal,
    onMetadata: async value => updates.push(executionUpdateSchema.parse(structuredClone(value))),
  })).rejects.toMatchObject({ code: 'AI_V3_MODEL_UNAVAILABLE' });
  expect(updates.at(-1).sdk_failure).toEqual({ category: 'rate_limit', http_status: 429, timeout: false });
  expect(logs.find(e => e.event === 'ai_v3.turn_failed').sdk_failure.category).toBe('rate_limit');
  expect(JSON.stringify({ updates, logs })).not.toMatch(/private-body|synthetic-private-prompt/);
});

test.each([[new APIConnectionError({ cause: new Error('private-network-details') }), 'connection', false],
  [new APIConnectionTimeoutError(), 'timeout', true]])('recognizes the actual SDK error classes', async (error, category, timeout) => {
  const failure = await createResponsesClient(config, { sdk: sdk(error) }).createResponse(input()).catch(e => e);
  expect(failure.sdkFailure).toEqual({ category, http_status: null, timeout });
  expect(failure.cause).toBeUndefined();
});
