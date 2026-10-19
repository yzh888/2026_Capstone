const { getPushConfig, isPushEnabled } = require('../src/config/env');
const { getPushReceipts, sendPushMessages } = require('../src/services/expo-push-client.service');
const { buildPushData, buildPushMessage } = require('../src/services/push-content.service');
const { maskPushToken } = require('../src/services/push-device.service');
const { retryDelayMs } = require('../src/services/push-delivery.service');

const TOKEN = 'ExponentPushToken[syntheticToken123456]';
const OPTIONS = { accessToken: null, timeoutMs: 1000 };
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('push configuration', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  test('push is off unless explicitly enabled', () => {
    delete process.env.PUSH_NOTIFICATIONS_ENABLED;
    expect(isPushEnabled()).toBe(false);
    process.env.PUSH_NOTIFICATIONS_ENABLED = 'TRUE';
    expect(isPushEnabled()).toBe(false);
    process.env.PUSH_NOTIFICATIONS_ENABLED = 'true';
    expect(isPushEnabled()).toBe(true);
  });

  test('defaults are bounded and the lease must outlast the timeout', () => {
    for (const key of Object.keys(process.env)) if (key.startsWith('PUSH_') || key === 'EXPO_ACCESS_TOKEN') delete process.env[key];
    expect(getPushConfig()).toMatchObject({
      accessToken: null,
      timeoutMs: 10_000,
      batchSize: 50,
      maxAttempts: 5,
      receiptDelayMs: 900_000,
    });

    process.env.PUSH_REQUEST_TIMEOUT_MS = '20000';
    process.env.PUSH_LEASE_MS = '20000';
    expect(() => getPushConfig()).toThrow(/PUSH_LEASE_MS/);

    process.env.PUSH_LEASE_MS = '60000';
    process.env.PUSH_BATCH_SIZE = '500';
    expect(() => getPushConfig()).toThrow(/PUSH_BATCH_SIZE/);
  });
});

describe('push content', () => {
  test('uses generic lock-screen text instead of the stored notification text', () => {
    const message = buildPushMessage(TOKEN, {
      id: ID,
      type: 'message_received',
      title: 'Message from Synthetic Person',
      body: 'Synthetic private text',
      metadata: { conversationId: ID, messageId: ID },
    });
    expect(message).toEqual({
      to: TOKEN,
      title: 'New message',
      body: 'You have a new message. Open WorkShop AI to read it.',
      sound: 'default',
      data: { v: 1, notificationId: ID, type: 'message_received', target: 'conversation', conversationId: ID },
    });
  });

  test('copies only allow-listed UUID ids from metadata', () => {
    const data = buildPushData({
      id: ID,
      type: 'quote_received',
      metadata: {
        requestId: ID.toUpperCase(),
        quoteId: 'javascript:alert(1)',
        providerId: ID,
        url: 'https://evil.example',
        deepLink: 'workshopai://admin',
        amountMinor: 5000,
        nested: { bookingId: ID },
      },
    });
    expect(data).toEqual({ v: 1, notificationId: ID, type: 'quote_received', target: 'service_request', requestId: ID });
  });

  test('falls back to the notification list when the target id is missing or the type is unknown', () => {
    expect(buildPushData({ id: ID, type: 'booking_confirmed', metadata: null }).target).toBe('notifications');
    const unknown = buildPushMessage(TOKEN, { id: ID, type: 'something_new', metadata: { bookingId: ID } });
    expect(unknown.title).toBe('WorkShop AI');
    expect(unknown.data.target).toBe('notifications');
  });

  test('payment pushes never include the amount', () => {
    const message = buildPushMessage(TOKEN, { id: ID, type: 'payment_succeeded', metadata: { bookingId: ID, amountMinor: 125000 } });
    expect(JSON.stringify(message)).not.toMatch(/1250|125000/);
  });
});

describe('token masking and retry delay', () => {
  test('masks tokens down to the last four characters', () => {
    expect(maskPushToken(TOKEN)).toBe('ExponentPushToken[...3456]');
    expect(maskPushToken('ExpoPushToken[abcdefghij]')).toBe('ExpoPushToken[...ghij]');
    expect(maskPushToken('something else')).toBe('***');
  });

  test('backs off exponentially with a one-hour cap', () => {
    expect([1, 2, 3].map((n) => retryDelayMs(n, 30_000))).toEqual([30_000, 60_000, 120_000]);
    expect(retryDelayMs(20, 30_000)).toBe(60 * 60 * 1000);
  });
});

describe('Expo push client (fetch is mocked; nothing is sent)', () => {
  test('posts messages and returns tickets in order, adding the access token only when configured', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(200, { data: [{ status: 'ok', id: 'ticket-1' }] }));

    await expect(sendPushMessages([{ to: TOKEN }], OPTIONS)).resolves.toEqual([{ status: 'ok', id: 'ticket-1' }]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://exp.host/--/api/v2/push/send');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();

    fetchMock.mockResolvedValue(jsonResponse(200, { data: [{ status: 'ok', id: 'ticket-2' }] }));
    await sendPushMessages([{ to: TOKEN }], { ...OPTIONS, accessToken: 'synthetic-access-token' });
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer synthetic-access-token');
  });

  test.each([
    [429, 'PUSH_RATE_LIMITED', true],
    [503, 'PUSH_SERVICE_UNAVAILABLE', true],
    [400, 'PUSH_REQUEST_REJECTED', false],
    [401, 'PUSH_REQUEST_REJECTED', false],
  ])('HTTP %i becomes %s (retryable: %s) without echoing the body', async (status, code, retryable) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(status, { errors: [{ message: TOKEN }] }));
    const error = await sendPushMessages([{ to: TOKEN }], OPTIONS).catch((e) => e);
    expect(error).toMatchObject({ code, retryable });
    expect(error.message).not.toContain(TOKEN);
  });

  test('a hanging request times out as a retryable error', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    );
    await expect(sendPushMessages([{ to: TOKEN }], { ...OPTIONS, timeoutMs: 50 })).rejects.toMatchObject({
      code: 'PUSH_TIMEOUT',
      retryable: true,
    });
  });

  test('network failures and malformed responses are retryable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(sendPushMessages([{ to: TOKEN }], OPTIONS)).rejects.toMatchObject({ code: 'PUSH_NETWORK_ERROR', retryable: true });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not json', { status: 200 }));
    await expect(sendPushMessages([{ to: TOKEN }], OPTIONS)).rejects.toMatchObject({ code: 'PUSH_INVALID_RESPONSE' });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(200, { data: [] }));
    await expect(sendPushMessages([{ to: TOKEN }], OPTIONS)).rejects.toMatchObject({ code: 'PUSH_INVALID_RESPONSE' });
  });

  function hangingBody(signal) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"data":['));
        signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  test('a shutdown while the body is being read is a cancellation, not invalid JSON', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, { signal }) => hangingBody(signal));
    const shutdown = new AbortController();
    const pending = sendPushMessages([{ to: TOKEN }], { ...OPTIONS, timeoutMs: 5000, signal: shutdown.signal });
    setTimeout(() => shutdown.abort(), 20);
    await expect(pending).rejects.toMatchObject({ code: 'PUSH_CANCELLED', retryable: true });
  });

  test('a timeout while the body is being read is a timeout, not invalid JSON', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, { signal }) => hangingBody(signal));
    await expect(sendPushMessages([{ to: TOKEN }], { ...OPTIONS, timeoutMs: 50 })).rejects.toMatchObject({
      code: 'PUSH_TIMEOUT',
      retryable: true,
    });
  });

  test('receipts are requested by ticket id', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(200, { data: { 'ticket-1': { status: 'ok' } } }));
    await expect(getPushReceipts(['ticket-1'], OPTIONS)).resolves.toEqual({ 'ticket-1': { status: 'ok' } });
    expect(fetchMock.mock.calls[0][0]).toBe('https://exp.host/--/api/v2/push/getReceipts');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ids: ['ticket-1'] });
  });
});
