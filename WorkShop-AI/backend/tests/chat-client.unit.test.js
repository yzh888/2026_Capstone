const {
  createChatClient,
  createConversationIndex,
  createMessageStore,
  createReadScheduler,
  decodeTokenExpiry,
  isTokenExpired,
  runDiscoveryPass,
  runRecoveryPass,
} = require('../../chat-client');
const {
  apiError,
  createFakeApi,
  createFakeSocket,
  makeToken,
} = require('./helpers/chat-client-fakes');

function message(id, conversationId, sentAt, extra = {}) {
  return {
    id,
    conversationId,
    senderId: 'sender',
    body: `body ${id}`,
    sentAt,
    readAt: null,
    ...extra,
  };
}

function conversation(id, updatedAt, extra = {}) {
  return {
    id,
    customerId: 'customer-1',
    providerId: 'provider-1',
    serviceRequestId: null,
    bookingId: null,
    createdAt: updatedAt,
    updatedAt,
    ...extra,
  };
}

async function flush(times = 5) {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

describe('message store', () => {
  test('keeps one copy per id, ordered by sentAt then id, for the selected conversation only', () => {
    const store = createMessageStore();
    store.reset('ABCDEF');

    expect(store.add(message('B', 'abcdef', '2026-09-24T00:00:01.000Z'))).toBe('added');
    expect(store.add(message('A', 'ABCDEF', '2026-09-24T00:00:01.000Z'))).toBe('added');
    expect(store.add(message('C', 'abcdef', '2026-09-24T00:00:00.000Z'))).toBe('added');
    expect(store.add(message('a', 'abcdef', '2026-09-24T00:00:05.000Z'))).toBe('duplicate');
    expect(store.add(message('D', 'other', '2026-09-24T00:00:00.000Z'))).toBe('rejected');
    expect(store.getLastRejection()).toMatch(/another conversation/);
    expect(store.add({ id: 'E', conversationId: 'abcdef' })).toBe('rejected');
    expect(store.add(message('F', 'abcdef', 'not a date'))).toBe('rejected');

    expect(store.count()).toBe(3);
    expect(store.has('a')).toBe(true);
    expect(store.snapshot().map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
    expect(store.snapshot()[0].conversationId).toBe('abcdef');
  });

  test('returns the same snapshot reference until something changes and clears on reset', () => {
    const store = createMessageStore();
    store.reset('c1');
    store.add(message('m1', 'c1', '2026-09-24T00:00:00.000Z'));
    const first = store.snapshot();
    expect(store.snapshot()).toBe(first);
    store.add(message('m2', 'c1', '2026-09-24T00:00:01.000Z'));
    expect(store.snapshot()).not.toBe(first);
    expect(store.snapshot()).toHaveLength(2);

    store.reset(null);
    expect(store.count()).toBe(0);
    expect(store.snapshot()).toEqual([]);
    expect(store.add(message('m3', 'c1', '2026-09-24T00:00:02.000Z'))).toBe('rejected');
  });

  test('protects message snapshots from changes made by the consumer', () => {
    const store = createMessageStore();
    store.reset('c1');
    store.add(message('m1', 'c1', '2026-09-24T00:00:00.000Z'));
    const snapshot = store.snapshot();
    expect(Reflect.set(snapshot[0], 'body', 'changed')).toBe(false);
    expect(() => snapshot.pop()).toThrow(TypeError);
    expect(store.count()).toBe(1);
    expect(store.snapshot()[0].body).toBe('body m1');
  });
});

describe('conversation index', () => {
  test('orders by updatedAt desc, keeps the newest copy and bumps updatedAt on touch', () => {
    const index = createConversationIndex();
    expect(index.upsert(conversation('A1', '2026-09-24T00:00:01.000Z'))).toBe('added');
    expect(index.upsert(conversation('B2', '2026-09-24T00:00:02.000Z'))).toBe('added');
    expect(index.upsert(conversation('a1', '2026-09-24T00:00:00.000Z'))).toBe('unchanged');
    expect(index.upsert(conversation('a1', '2026-09-24T00:00:03.000Z'))).toBe('updated');
    expect(index.upsert({ id: 'bad' })).toBe('rejected');

    expect(index.count()).toBe(2);
    expect(index.snapshot().map((entry) => entry.id)).toEqual(['a1', 'b2']);
    expect(index.touch('b2', '2026-09-24T00:00:04.000Z')).toBe(true);
    expect(index.touch('b2', '2026-09-24T00:00:01.000Z')).toBe(false);
    expect(index.touch('zz', '2026-09-24T00:00:09.000Z')).toBe(false);
    expect(index.snapshot().map((entry) => entry.id)).toEqual(['b2', 'a1']);
    expect(index.get('B2').updatedAt).toBe('2026-09-24T00:00:04.000Z');
  });

  test('protects conversation snapshots and publishes fields filled in at the same timestamp', () => {
    const index = createConversationIndex();
    const entry = conversation('a1', '2026-09-24T00:00:00.000Z');
    index.upsert(entry);
    const before = index.snapshot();
    expect(Reflect.set(index.get('a1'), 'updatedAt', 'changed')).toBe(false);
    expect(() => before.pop()).toThrow(TypeError);
    expect(index.upsert({ ...entry, serviceRequestId: 'request-1' })).toBe('updated');
    expect(index.snapshot()).not.toBe(before);
    expect(index.snapshot()[0].serviceRequestId).toBe('request-1');
    expect(before[0].serviceRequestId).toBeNull();
  });
});

describe('token helpers', () => {
  test('reads the expiry claim without verifying and tolerates garbage', () => {
    const now = Date.parse('2026-09-24T00:00:00.000Z');
    const token = makeToken(60, now);
    expect(decodeTokenExpiry(token)).toBe(now + 60 * 1000);
    expect(isTokenExpired(token, 0, now)).toBe(false);
    expect(isTokenExpired(token, 61 * 1000, now)).toBe(true);
    expect(isTokenExpired(token, 0, now + 60 * 1000)).toBe(true);
    expect(decodeTokenExpiry('not.a.jwt')).toBeNull();
    expect(decodeTokenExpiry(null)).toBeNull();
    expect(isTokenExpired('no-expiry', 0, now)).toBe(false);
  });
});

describe('read scheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: Date.parse('2026-09-24T00:00:00.000Z') });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('runs reads one at a time, in order', async () => {
    const scheduler = createReadScheduler({ maxReadsPerWindow: 10, windowMs: 1000 });
    const order = [];
    let release;
    const first = scheduler.run(() => new Promise((resolve) => {
      release = () => resolve('first');
    }));
    const second = scheduler.run(async () => {
      order.push('second-ran');
      return 'second';
    });
    await flush();
    expect(order).toEqual([]);
    expect(scheduler.getState().running).toBe(true);
    expect(scheduler.getState().queued).toBe(1);
    release();
    expect(await first).toBe('first');
    expect(await second).toBe('second');
    expect(order).toEqual(['second-ran']);
  });

  test('pauses when the window budget is spent and resumes when the oldest read leaves the window', async () => {
    const scheduler = createReadScheduler({ maxReadsPerWindow: 2, windowMs: 10_000 });
    const started = [];
    const task = (name) => async () => {
      started.push(name);
      return name;
    };
    await scheduler.run(task('a'));
    jest.advanceTimersByTime(1000);
    await scheduler.run(task('b'));
    const third = scheduler.run(task('c'));
    await flush();
    expect(started).toEqual(['a', 'b']);
    const state = scheduler.getState();
    expect(state.paused).toBe(true);
    expect(state.resumeAt).toBe(Date.parse('2026-09-24T00:00:10.000Z'));

    // 'a' started at 0 ms and leaves the window at 10 000 ms; the clock is
    // at 1 000 ms now.
    await jest.advanceTimersByTimeAsync(8_999);
    expect(started).toEqual(['a', 'b']);
    await jest.advanceTimersByTimeAsync(1);
    expect(await third).toBe('c');
    expect(started).toEqual(['a', 'b', 'c']);
  });

  test('retries a 429 after Retry-After while holding every other read, then gives up after the bounded retries', async () => {
    const scheduler = createReadScheduler({
      maxReadsPerWindow: 100,
      windowMs: 60_000,
      retryAfterDefaultMs: 5_000,
      maxRateLimitRetries: 1,
    });
    let attempts = 0;
    const limited = scheduler.run(async () => {
      attempts += 1;
      if (attempts === 1) throw apiError(429, 'RATE_LIMITED', { retryAfterMs: 2_000 });
      return 'ok';
    });
    const otherStarted = [];
    const other = scheduler.run(async () => {
      otherStarted.push(Date.now());
      return 'other';
    });
    await flush();
    expect(attempts).toBe(1);
    expect(scheduler.getState().paused).toBe(true);
    expect(scheduler.getState().rateLimitedUntil).toBe(Date.parse('2026-09-24T00:00:02.000Z'));
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await limited).toBe('ok');
    expect(await other).toBe('other');
    expect(otherStarted).toEqual([Date.parse('2026-09-24T00:00:02.000Z')]);
    expect(attempts).toBe(2);

    const alwaysLimited = scheduler.run(async () => {
      throw apiError(429, 'RATE_LIMITED');
    });
    const rejection = expect(alwaysLimited).rejects.toMatchObject({ status: 429 });
    await jest.advanceTimersByTimeAsync(5_000);
    await rejection;
  });

  test('rejects queued and running reads with AbortError when their signal aborts', async () => {
    const scheduler = createReadScheduler({ maxReadsPerWindow: 10, windowMs: 1000 });
    const controller = new AbortController();
    let taskSignal;
    const running = scheduler.run((signal) => new Promise((resolve, reject) => {
      taskSignal = signal;
      signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }), { signal: controller.signal });
    const queued = scheduler.run(async () => 'never', { signal: controller.signal });
    await flush();
    expect(taskSignal).toBe(controller.signal);
    controller.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    await expect(scheduler.run(async () => 'x', { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(await scheduler.run(async () => 'still works')).toBe('still works');
  });
});

describe('message recovery pass', () => {
  const pageLimit = 5;

  function setup(messageCount) {
    const api = createFakeApi();
    const conv = api.addConversation();
    for (let i = 0; i < messageCount; i += 1) api.addMessage(conv.id);
    const store = createMessageStore();
    store.reset(conv.id);
    const cursor = {};
    const run = (overrides = {}) => runRecoveryPass({
      conversationId: conv.id,
      store,
      read: (path, signal) => api.get(path, { signal }),
      pageLimit,
      maxPagesPerPass: 20,
      cursor,
      ...overrides,
    });
    return { api, conv, store, cursor, run };
  }

  test('an empty conversation is synced by one read', async () => {
    const { api, run, store } = setup(0);
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 0, reads: 1, nextPage: null });
    expect(api.requests).toEqual([`/conversations/${store.getConversationId()}/messages?page=1&limit=5`]);
  });

  test('a history that fits on the first page is synced by one read, in server order', async () => {
    const { api, run, store } = setup(4);
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 4, reads: 1 });
    expect(store.snapshot().map((entry) => entry.id)).toEqual(api.messagesOf(store.getConversationId()).map((entry) => entry.id));
  });

  test('a longer history is read page by page and verified by a captured count', async () => {
    const { api, run, store, conv } = setup(13);
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 13, reads: 4 });
    expect(api.requests).toEqual([
      `/conversations/${conv.id}/messages?page=1&limit=5`,
      `/conversations/${conv.id}/messages?page=2&limit=5`,
      `/conversations/${conv.id}/messages?page=3&limit=5`,
      `/conversations/${conv.id}/messages?page=1&limit=1`,
    ]);
    expect(store.count()).toBe(13);
  });

  test('a complete store is confirmed by a single minimal read', async () => {
    const { api, run } = setup(13);
    await run();
    api.requests.length = 0;
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 13, reads: 1 });
    expect(api.requests).toEqual([expect.stringMatching(/page=1&limit=1$/)]);
  });

  test('messages missed at the tail are recovered from the page holding the first unknown position', async () => {
    const { api, run, store, conv } = setup(13);
    await run();
    api.addMessage(conv.id);
    api.addMessage(conv.id);
    api.requests.length = 0;
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 15, reads: 3 });
    expect(api.requests).toEqual([
      `/conversations/${conv.id}/messages?page=1&limit=1`,
      `/conversations/${conv.id}/messages?page=3&limit=5`,
      `/conversations/${conv.id}/messages?page=1&limit=1`,
    ]);
    expect(store.count()).toBe(15);
  });

  test('a message committed during the scan is picked up before the pass reports synced', async () => {
    const { api, run, store, conv } = setup(13);
    api.setBeforeRead((path) => {
      if (path.includes('page=3&limit=5')) api.addMessage(conv.id, { body: 'arrived mid-scan' });
    });
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 14 });
    expect(store.count()).toBe(14);
    expect(store.snapshot()[13].body).toBe('arrived mid-scan');
  });

  test('a late commit with an earlier sentAt (landing on an earlier page) forces a rescan from page 1', async () => {
    const { api, run, store, conv } = setup(13);
    await run();
    // A transaction that started before the first message but committed now.
    api.addMessage(conv.id, { sentAt: '2026-09-24T00:00:00.500Z', body: 'held transaction' });
    api.requests.length = 0;
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 14 });
    // The minimal first read returns position 1, which is the late message
    // itself here; the count captured before the next page read then
    // matches the total.
    expect(api.requests).toEqual([
      `/conversations/${conv.id}/messages?page=1&limit=1`,
      `/conversations/${conv.id}/messages?page=3&limit=5`,
    ]);
    expect(store.count()).toBe(14);
    expect(store.snapshot()[0].body).toBe('held transaction');
  });

  test('a late commit landing in the middle of the history forces a rescan from page 1', async () => {
    const { api, run, store, conv } = setup(13);
    await run();
    const [, , , fourth] = api.messagesOf(conv.id);
    const heldAt = new Date(Date.parse(fourth.sentAt) + 1).toISOString();
    api.addMessage(conv.id, { sentAt: heldAt, body: 'held transaction' });
    api.requests.length = 0;
    const result = await run();
    expect(result).toMatchObject({ status: 'synced', total: 14 });
    expect(api.requests).toEqual([
      `/conversations/${conv.id}/messages?page=1&limit=1`,
      `/conversations/${conv.id}/messages?page=3&limit=5`,
      `/conversations/${conv.id}/messages?page=1&limit=1`,
      `/conversations/${conv.id}/messages?page=1&limit=5`,
      `/conversations/${conv.id}/messages?page=2&limit=5`,
    ]);
    expect(store.count()).toBe(14);
    expect(store.snapshot()[4].body).toBe('held transaction');
  });

  test('the page budget ends a pass as incomplete with a cursor and the next pass continues from it', async () => {
    const { api, run, store, cursor } = setup(13);
    const first = await run({ maxPagesPerPass: 2 });
    expect(first).toMatchObject({ status: 'incomplete', total: 13, reads: 2, nextPage: 3 });
    expect(store.count()).toBe(10);
    cursor.nextPage = first.nextPage;
    api.requests.length = 0;

    const second = await run({ maxPagesPerPass: 2 });
    expect(second).toMatchObject({ status: 'synced', total: 13, reads: 2, nextPage: null });
    expect(api.requests).toEqual([
      expect.stringMatching(/page=3&limit=5$/),
      expect.stringMatching(/page=1&limit=1$/),
    ]);
    expect(store.count()).toBe(13);
    cursor.nextPage = second.nextPage;

    const third = await run({ maxPagesPerPass: 2 });
    expect(third).toMatchObject({ status: 'synced', total: 13, reads: 1, nextPage: null });
  });

  test('continues through history with a budget of one read per batch', async () => {
    const { run, store } = setup(13);
    const counts = [];
    let result;
    for (let i = 0; i < 4; i += 1) {
      result = await run({ maxPagesPerPass: 1 });
      expect(result.reads).toBe(1);
      counts.push(store.count());
    }
    expect(counts).toEqual([5, 10, 13, 13]);
    expect(result).toMatchObject({ status: 'synced', total: 13 });
  });

  test('resumes at the failed page after earlier pages succeeded', async () => {
    const { api, run, store, cursor } = setup(13);
    api.setBeforeRead((path) => {
      if (path.includes('page=3&limit=5')) throw apiError(503, 'UNAVAILABLE');
    });
    await expect(run()).rejects.toMatchObject({ status: 503 });
    expect(store.count()).toBe(10);
    expect(cursor.nextPage).toBe(3);
    api.setBeforeRead(null);
    api.requests.length = 0;
    expect(await run()).toMatchObject({ status: 'synced', total: 13 });
    expect(api.requests[0]).toMatch(/page=3&limit=5$/);
  });

  test('uses a fresh first-page total after an empty out-of-range page', async () => {
    const { api, run, cursor, store } = setup(13);
    await run();
    Object.assign(cursor, { nextPage: 99, total: 500 });
    api.requests.length = 0;
    expect(await run()).toMatchObject({ status: 'synced', total: 13 });
    expect(store.count()).toBe(13);
    expect(api.requests).toEqual([
      expect.stringMatching(/page=99&limit=5$/),
      expect.stringMatching(/page=1&limit=1$/),
    ]);
  });

  test('does not mistake a live arrival for the message missing before a count request', async () => {
    const { api, run, store, conv } = setup(6);
    const all = api.messagesOf(conv.id);
    all.filter((_, i) => i !== 2).forEach((entry) => store.add(entry));
    let first = true;
    const read = async (path) => {
      const response = await api.get(path);
      if (first) {
        first = false;
        store.add(api.addMessage(conv.id));
      }
      return response;
    };
    expect(await run({ read })).toMatchObject({ status: 'synced', total: 7 });
    expect(store.has(all[2].id)).toBe(true);
    expect(store.count()).toBe(7);
  });

  test('a local count above the server total is reported as inconsistent and nothing is dropped', async () => {
    const { run, store, conv } = setup(3);
    store.add(message('phantom', conv.id, '2026-09-24T00:00:00.100Z'));
    await run();
    store.add(message('phantom2', conv.id, '2026-09-24T00:00:00.200Z'));
    const result = await run();
    expect(result).toMatchObject({ status: 'inconsistent', reason: 'local_count_above_total', total: 3 });
    expect(store.count()).toBe(5);
  });

  test('an unknown id on the first page while the counts match is reported as inconsistent', async () => {
    const { api, run, store, conv } = setup(3);
    const [first, second] = api.messagesOf(conv.id);
    store.add(first);
    store.add(second);
    store.add(message('phantom', conv.id, '2026-09-24T00:00:00.100Z'));
    const result = await run();
    expect(result).toMatchObject({ status: 'inconsistent', reason: 'unknown_ids_at_matching_count' });
    expect(store.count()).toBe(4);
  });

  test('a page with an unusable item fails the pass instead of looping', async () => {
    const { api, run, conv } = setup(2);
    api.messagesOf(conv.id);
    const broken = api.addMessage(conv.id);
    delete broken.sentAt;
    await expect(run()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  test('HTTP errors propagate and an aborted signal stops the pass', async () => {
    const { api, run } = setup(13);
    api.failNextWith(apiError(403, 'FORBIDDEN'));
    await expect(run()).rejects.toMatchObject({ status: 403 });

    const controller = new AbortController();
    api.setDeferReads(true);
    const pending = run({ signal: controller.signal });
    await flush();
    expect(api.deferred).toHaveLength(1);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('conversation discovery pass', () => {
  test('lists conversations by recency first and completes small scopes with one read', async () => {
    const api = createFakeApi();
    const older = api.addConversation();
    const newer = api.addConversation();
    api.addMessage(older.id);
    const index = createConversationIndex();
    const result = await runDiscoveryPass({
      index,
      read: (path) => api.get(path),
      pageLimit: 5,
      maxPagesPerPass: 20,
      cursor: {},
    });
    expect(result).toMatchObject({ status: 'synced', total: 2, reads: 1 });
    expect(api.requests).toEqual(['/conversations?sort=recent&page=1&limit=5']);
    expect(index.snapshot().map((entry) => entry.id)).toEqual([older.id, newer.id]);
  });

  test('scans larger scopes in created order and finds conversations created later', async () => {
    const api = createFakeApi();
    for (let i = 0; i < 7; i += 1) api.addConversation();
    const index = createConversationIndex();
    const cursor = {};
    const read = (path) => api.get(path);
    const first = await runDiscoveryPass({ index, read, pageLimit: 3, maxPagesPerPass: 20, cursor });
    expect(first).toMatchObject({ status: 'synced', total: 7 });
    expect(api.requests).toEqual([
      '/conversations?sort=recent&page=1&limit=3',
      '/conversations?sort=created&page=1&limit=3',
      '/conversations?sort=created&page=2&limit=3',
      '/conversations?sort=created&page=3&limit=3',
      '/conversations?sort=created&page=1&limit=1',
    ]);
    expect(index.count()).toBe(7);

    const created = api.addConversation();
    api.requests.length = 0;
    const second = await runDiscoveryPass({ index, read, pageLimit: 3, maxPagesPerPass: 20, cursor });
    expect(second).toMatchObject({ status: 'synced', total: 8 });
    expect(api.requests).toEqual([
      '/conversations?sort=recent&page=1&limit=3',
      '/conversations?sort=created&page=1&limit=3',
      '/conversations?sort=created&page=2&limit=3',
      '/conversations?sort=created&page=3&limit=3',
      '/conversations?sort=created&page=1&limit=1',
    ]);
    expect(index.has(created.id)).toBe(true);
  });

  test('refreshes offline activity on every known conversation even when the total is unchanged', async () => {
    const api = createFakeApi();
    const entries = Array.from({ length: 7 }, () => api.addConversation());
    const index = createConversationIndex();
    const cursor = {};
    const run = () => runDiscoveryPass({ index, read: (path) => api.get(path), pageLimit: 3, maxPagesPerPass: 20, cursor });
    await run();
    api.addMessage(entries[0].id);
    api.addMessage(entries[1].id);
    expect(await run()).toMatchObject({ status: 'synced', total: 7 });
    const server = await api.get('/conversations?sort=recent&page=1&limit=100');
    expect(index.snapshot()).toEqual(server.conversations);
  });

  test('continues discovery and metadata refresh with one read per batch', async () => {
    const api = createFakeApi();
    const entries = Array.from({ length: 7 }, () => api.addConversation());
    const index = createConversationIndex();
    const cursor = {};
    const run = () => runDiscoveryPass({ index, read: (path) => api.get(path), pageLimit: 3, maxPagesPerPass: 1, cursor });
    let result;
    for (let i = 0; i < 5; i += 1) {
      result = await run();
      expect(result.reads).toBe(1);
    }
    expect(result).toMatchObject({ status: 'synced', total: 7 });
    api.addMessage(entries[0].id);
    api.addMessage(entries[1].id);
    for (let i = 0; i < 5; i += 1) result = await run();
    expect(result.status).toBe('synced');
    expect(index.snapshot()).toEqual((await api.get('/conversations?sort=recent&page=1&limit=100')).conversations);
  });
});

describe('chat client', () => {
  const NOW = Date.parse('2026-09-24T10:00:00.000Z');

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'], now: NOW });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Lets every pending promise chain (the sync passes run on resolved
  // promises) finish without moving the fake clock.
  async function settle(turns = 4) {
    for (let i = 0; i < turns; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  async function advance(ms) {
    await jest.advanceTimersByTimeAsync(ms);
    await settle();
  }

  function createHarness({ token = makeToken(900), options = {} } = {}) {
    const api = createFakeApi();
    const sockets = [];
    let currentToken = token;
    const events = { connection: [], conversations: [], messages: [], activity: [], errors: [] };
    const refreshSession = jest.fn(async () => {
      currentToken = makeToken(900);
    });
    const client = createChatClient({
      socketUrl: 'http://api.test',
      createSocket: (url, socketOptions) => {
        const socket = createFakeSocket(url, socketOptions);
        sockets.push(socket);
        return socket;
      },
      getAccessToken: () => currentToken,
      refreshSession,
      http: { get: (path, init) => api.get(path, init) },
      onConnectionState: (event) => events.connection.push(event),
      onConversations: (event) => events.conversations.push(event),
      onMessages: (event) => events.messages.push(event),
      onActivity: (event) => events.activity.push(event),
      onError: (event) => events.errors.push(event),
      options: {
        pageLimit: 5,
        maxPagesPerPass: 20,
        batchDelayMs: 1000,
        checkIntervalMs: 90_000,
        discoveryIntervalMs: 180_000,
        ackTimeoutMs: 5000,
        retryDelaysMs: [2000, 5000],
        maxReadsPerWindow: 100,
        windowMs: 900_000,
        ...options,
      },
    });
    return {
      api,
      client,
      events,
      refreshSession,
      socket: () => sockets[sockets.length - 1],
      sockets,
      setToken: (value) => {
        currentToken = value;
      },
      lastMessages: () => events.messages[events.messages.length - 1],
      lastConversations: () => events.conversations[events.conversations.length - 1],
      lastConnection: () => events.connection[events.connection.length - 1],
      errorCodes: () => events.errors.map((entry) => entry.code),
    };
  }

  // Answers the latest subscribe with a success acknowledgement.
  function ackSubscribe(socket, reply) {
    const emitted = socket.lastEmitted('conversation:subscribe');
    expect(emitted).not.toBeNull();
    emitted.ack(reply || { ok: true, conversationId: emitted.payload.conversationId });
    return emitted;
  }

  test('validates its configuration', () => {
    expect(() => createChatClient({})).toThrow(/socketUrl/);
    expect(() => createChatClient({ socketUrl: 'x', createSocket: () => ({}) })).toThrow(/getAccessToken/);
    expect(() => createChatClient({
      socketUrl: 'x',
      createSocket: () => ({}),
      getAccessToken: () => null,
      refreshSession: async () => {},
      http: {},
    })).toThrow(/http\.get/);
    expect(() => createChatClient({
      socketUrl: 'x',
      createSocket: () => ({}),
      getAccessToken: () => null,
      refreshSession: async () => {},
      http: { get: async () => ({}) },
      options: { pageLimit: 500 },
    })).toThrow(/pageLimit/);
  });

  test('start creates one socket with a handshake token function, connects, and lists conversations', async () => {
    const harness = createHarness();
    const { api, client, events } = harness;
    const older = api.addConversation();
    const newer = api.addConversation();
    api.addMessage(older.id);

    client.start({ userId: 'user-1', generation: 7 });
    expect(harness.sockets).toHaveLength(1);
    const socket = harness.socket();
    expect(socket.url).toBe('http://api.test');
    expect(socket.options).toMatchObject({ autoConnect: false, forceNew: true, reconnection: true });
    expect(await socket.resolveAuth()).toEqual({ token: expect.any(String) });
    expect(socket.connectCalls).toBe(1);
    expect(harness.lastConnection()).toEqual({ status: 'connecting', reason: 'start' });
    expect(client.getState().session).toEqual({ generation: 7, userId: 'user-1' });

    await settle();
    expect(api.requests).toEqual(['/conversations?sort=recent&page=1&limit=5']);
    expect(harness.lastConversations().conversations.map((entry) => entry.id)).toEqual([older.id, newer.id]);
    expect(harness.lastConversations().sync).toMatchObject({ status: 'synced', total: 2 });

    socket.serverConnect();
    expect(harness.lastConnection()).toEqual({ status: 'connected', reason: 'connected' });
    await settle();
    // The connection closes the gap with one more discovery pass.
    expect(api.requests).toHaveLength(2);
    expect(socket.listenerCount('message:new')).toBe(1);
    expect(socket.listenerCount('conversation:created')).toBe(1);
    expect(events.errors).toEqual([]);
  });

  test('selecting a conversation subscribes first and reads the history after the acknowledgement', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    for (let i = 0; i < 7; i += 1) api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    await settle();
    api.requests.length = 0;

    client.selectConversation(conv.id.toUpperCase());
    expect(client.getState().selectedConversationId).toBe(conv.id);
    expect(harness.lastMessages()).toMatchObject({ conversationId: conv.id, messages: [] });
    expect(harness.lastMessages().sync.status).toBe('idle');
    const emitted = harness.socket().lastEmitted('conversation:subscribe');
    expect(emitted.payload).toEqual({ conversationId: conv.id });
    await settle();
    expect(api.requests).toEqual([]);

    emitted.ack({ ok: true, conversationId: conv.id });
    await settle();
    expect(api.requests).toEqual([
      `/conversations/${conv.id}/messages?page=1&limit=5`,
      `/conversations/${conv.id}/messages?page=2&limit=5`,
      `/conversations/${conv.id}/messages?page=1&limit=1`,
    ]);
    const last = harness.lastMessages();
    expect(last.messages.map((entry) => entry.id)).toEqual(api.messagesOf(conv.id).map((entry) => entry.id));
    expect(last.sync).toMatchObject({ status: 'synced', total: 7, subscribed: true });
    expect(client.getState().messages).toMatchObject({ status: 'synced', count: 7, total: 7 });
  });

  test('a selection made while disconnected reads over HTTP at once and subscribes when the socket connects', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    client.selectConversation(conv.id);
    await settle();
    expect(api.requests).toContain(`/conversations/${conv.id}/messages?page=1&limit=5`);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', total: 1, subscribed: false });
    expect(harness.socket().emittedOf('conversation:subscribe')).toHaveLength(0);

    harness.socket().serverConnect();
    api.requests.length = 0;
    ackSubscribe(harness.socket());
    await settle();
    // Connecting closes the gap for both lists: discovery (the personal room
    // was joined by the server) and, after the acknowledgement, the history.
    expect(api.requests).toEqual([
      '/conversations?sort=recent&page=1&limit=5',
      `/conversations/${conv.id}/messages?page=1&limit=5`,
    ]);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', subscribed: true });
  });

  test('live messages for the selected conversation are stored in order and reported as activity', async () => {
    const harness = createHarness();
    const { api, client, events } = harness;
    const conv = api.addConversation({ serviceRequestId: 'sr-1' });
    const existing = api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();

    const live = api.addMessage(conv.id, { body: 'live' });
    harness.socket().serverEvent('message:new', { conversationId: conv.id.toUpperCase(), message: live });
    expect(harness.lastMessages().messages.map((entry) => entry.id)).toEqual([existing.id, live.id]);
    expect(events.activity).toEqual([
      { kind: 'message', conversationId: conv.id, serviceRequestId: 'sr-1', message: live },
    ]);
    expect(harness.lastConversations().conversations[0].updatedAt).toBe(live.sentAt);

    // The same event twice changes nothing.
    const snapshotsBefore = events.messages.length;
    harness.socket().serverEvent('message:new', { conversationId: conv.id, message: live });
    expect(events.messages).toHaveLength(snapshotsBefore);

    // A malformed event is reported and ignored.
    harness.socket().serverEvent('message:new', { conversationId: conv.id, message: { id: 'x' } });
    expect(harness.errorCodes()).toEqual(['INVALID_EVENT']);
    expect(harness.lastMessages().messages).toHaveLength(2);
  });

  test('a message sent by the host appears immediately and the live echo is de-duplicated', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();

    const sent = api.addMessage(conv.id, { body: 'from host' });
    client.messageSent(conv.id, sent);
    expect(harness.lastMessages().messages.map((entry) => entry.id)).toEqual([sent.id]);
    harness.socket().serverEvent('message:new', { conversationId: conv.id, message: sent });
    expect(harness.lastMessages().messages).toHaveLength(1);

    // The periodic check confirms the count captured before the read.
    api.requests.length = 0;
    await advance(90_000);
    expect(api.requests).toEqual([`/conversations/${conv.id}/messages?page=1&limit=5`]);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', total: 1 });
  });

  test('a live message for an unknown conversation triggers discovery; conversation:created is indexed directly', async () => {
    const harness = createHarness();
    const { api, client, events } = harness;
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    await settle();
    expect(harness.lastConversations().conversations).toEqual([]);
    api.requests.length = 0;

    const conv = api.addConversation({ serviceRequestId: 'sr-9' });
    const first = api.addMessage(conv.id);
    harness.socket().serverEvent('message:new', { conversationId: conv.id, message: first });
    expect(events.activity[0]).toMatchObject({ kind: 'message', conversationId: conv.id, serviceRequestId: null });
    await settle();
    expect(api.requests).toEqual(['/conversations?sort=recent&page=1&limit=5']);
    expect(harness.lastConversations().conversations.map((entry) => entry.id)).toEqual([conv.id]);

    const created = api.addConversation({ serviceRequestId: 'sr-10' });
    harness.socket().serverEvent('conversation:created', { conversation: created });
    expect(harness.lastConversations().conversations.map((entry) => entry.id)).toEqual([created.id, conv.id]);
    expect(events.activity[1]).toEqual({
      kind: 'created', conversationId: created.id, serviceRequestId: 'sr-10', message: null,
    });
    await settle();
    expect(api.requests).toHaveLength(1);
  });

  test('switching conversations unsubscribes, resets the store and ignores the previous read', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const first = api.addConversation();
    const second = api.addConversation();
    api.addMessage(first.id, { body: 'first conversation' });
    api.addMessage(second.id, { body: 'second conversation' });
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    await settle();

    api.setDeferReads(true);
    client.selectConversation(first.id);
    ackSubscribe(harness.socket());
    await settle();
    expect(api.deferred).toHaveLength(1);
    expect(harness.lastMessages().sync.status).toBe('syncing');

    client.selectConversation(second.id);
    expect(harness.socket().lastEmitted('conversation:unsubscribe').payload).toEqual({ conversationId: first.id });
    expect(harness.lastMessages()).toMatchObject({ conversationId: second.id, messages: [] });
    ackSubscribe(harness.socket());
    await settle();
    api.setDeferReads(false);
    // The first conversation's read finishes late and must not surface.
    api.releaseDeferred();
    await settle();
    expect(harness.lastMessages().conversationId).toBe(second.id);
    expect(harness.lastMessages().messages.map((entry) => entry.body)).toEqual(['second conversation']);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', total: 1 });

    client.selectConversation(null);
    expect(harness.socket().lastEmitted('conversation:unsubscribe').payload).toEqual({ conversationId: second.id });
    expect(harness.lastMessages()).toMatchObject({ conversationId: null, messages: [] });
    expect(harness.lastMessages().sync.status).toBe('idle');
  });

  test('a refused subscription marks the conversation unavailable without reading it', async () => {
    const harness = createHarness();
    const { api, client, events } = harness;
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    await settle();
    api.requests.length = 0;

    client.selectConversation('11111111-1111-4111-8111-111111111111');
    ackSubscribe(harness.socket(), { ok: false, error: { code: 'FORBIDDEN', message: 'nope' } });
    await settle();
    expect(harness.lastMessages().sync).toMatchObject({ status: 'unavailable' });
    expect(harness.lastMessages().sync.error).toMatchObject({ code: 'FORBIDDEN' });
    expect(harness.errorCodes()).toEqual(['CONVERSATION_UNAVAILABLE']);
    expect(events.errors[0]).toMatchObject({ serverCode: 'FORBIDDEN' });
    // Discovery ran for the unknown id; no history read was attempted.
    expect(api.requests.filter((path) => path.includes('/messages'))).toEqual([]);
    await advance(200_000);
    expect(api.requests.filter((path) => path.includes('/messages'))).toEqual([]);
  });

  test('a subscribe acknowledgement that never arrives still lets history sync over HTTP and is retried', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    await settle();
    client.selectConversation(conv.id);
    expect(harness.socket().emittedOf('conversation:subscribe')).toHaveLength(1);

    await advance(5000);
    expect(harness.errorCodes()).toEqual(['SUBSCRIBE_TIMEOUT']);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', total: 1, subscribed: false });
    await advance(2000);
    expect(harness.socket().emittedOf('conversation:subscribe')).toHaveLength(2);
    ackSubscribe(harness.socket());
    await settle();
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', subscribed: true });
  });

  test('a rejected handshake token is refreshed once through the shared refresh and the connection retried', async () => {
    const harness = createHarness({ token: makeToken(-10, NOW) });
    const { client, refreshSession } = harness;
    client.start({ userId: 'user-1' });
    // The token is already expired: refresh before the first connect.
    expect(harness.socket().connectCalls).toBe(0);
    expect(harness.lastConnection()).toEqual({ status: 'connecting', reason: 'token_expired' });
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(harness.socket().connectCalls).toBe(1);
    expect(await harness.socket().resolveAuth()).toEqual({ token: expect.any(String) });

    // The server rejects the token anyway: one more refresh, then connect.
    harness.socket().serverConnectError('INVALID_ACCESS_TOKEN');
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(2);
    expect(harness.socket().connectCalls).toBe(2);
    harness.socket().serverConnect();
    expect(harness.lastConnection()).toEqual({ status: 'connected', reason: 'connected' });

    // Rejections after a successful connection start a fresh count.
    harness.socket().serverDisconnect('transport close');
    expect(harness.lastConnection()).toEqual({ status: 'connecting', reason: 'transport close' });
    harness.socket().serverConnectError('INVALID_ACCESS_TOKEN');
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(3);
    harness.socket().serverConnectError('INVALID_ACCESS_TOKEN');
    await settle();
    expect(harness.lastConnection()).toEqual({ status: 'auth_failed', reason: 'socket_rejected_after_refresh' });
    expect(client.getState().session).toBeNull();
    expect(harness.errorCodes()).toContain('AUTH_FAILED');
  });

  test('a connection refused by a non-authentication middleware is retried with the client\'s own backoff', async () => {
    const harness = createHarness();
    const { client } = harness;
    client.start({ userId: 'user-1' });
    const socket = harness.socket();
    expect(socket.connectCalls).toBe(1);

    // socket.io-client does not reconnect after a namespace-level refusal.
    socket.active = false;
    socket.serverConnectError('MAINTENANCE');
    expect(harness.lastConnection()).toEqual({ status: 'disconnected', reason: 'connect_error' });
    expect(harness.errorCodes()).toEqual(['SOCKET_CONNECT_ERROR']);
    await advance(2000);
    expect(socket.connectCalls).toBe(2);
    socket.serverConnectError('MAINTENANCE');
    await advance(5000);
    expect(socket.connectCalls).toBe(3);
    // Only the first refusal of a row is reported.
    expect(harness.errorCodes()).toEqual(['SOCKET_CONNECT_ERROR']);
    socket.serverConnect();
    expect(harness.lastConnection()).toEqual({ status: 'connected', reason: 'connected' });
    expect(harness.refreshSession).not.toHaveBeenCalled();
  });

  test('a refresh rejected with 401 ends the session and clears all data', async () => {
    const harness = createHarness();
    const { api, client, refreshSession } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();
    expect(harness.lastMessages().messages).toHaveLength(1);

    refreshSession.mockImplementationOnce(async () => {
      throw apiError(401, 'INVALID_REFRESH_TOKEN');
    });
    harness.socket().serverConnectError('INVALID_ACCESS_TOKEN');
    await settle();
    expect(harness.lastConnection()).toEqual({ status: 'auth_failed', reason: 'refresh_rejected' });
    expect(harness.socket().disconnectCalls).toBe(1);
    expect(harness.lastMessages()).toMatchObject({ conversationId: null, messages: [] });
    expect(harness.lastConversations().conversations).toEqual([]);
    expect(client.getState()).toMatchObject({
      session: null,
      selectedConversationId: null,
      messages: { count: 0 },
      conversations: { count: 0 },
    });

    // Late events from the old socket are ignored.
    harness.socket().serverEvent('message:new', { conversationId: conv.id, message: api.addMessage(conv.id) });
    expect(harness.lastMessages().messages).toEqual([]);
  });

  test('a 401 from the HTTP adapter is terminal too', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    api.addConversation();
    api.failNextWith(apiError(401, 'INVALID_ACCESS_TOKEN'));
    client.start({ userId: 'user-1' });
    await settle();
    expect(harness.lastConnection()).toEqual({ status: 'auth_failed', reason: 'http_unauthorized' });
    expect(client.getState().session).toBeNull();
    expect(harness.socket().disconnectCalls).toBe(1);
  });

  test('a transient refresh failure is retried with backoff', async () => {
    const harness = createHarness({ token: makeToken(-10, NOW) });
    const { client, refreshSession } = harness;
    refreshSession.mockImplementationOnce(async () => {
      throw new Error('network down');
    });
    client.start({ userId: 'user-1' });
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(harness.lastConnection()).toEqual({ status: 'disconnected', reason: 'refresh_failed' });
    expect(harness.errorCodes()).toEqual(['REFRESH_FAILED']);
    await advance(2000);
    expect(refreshSession).toHaveBeenCalledTimes(2);
    expect(harness.socket().connectCalls).toBe(1);
  });

  test('a server-side disconnect at token expiry refreshes and reconnects; with a valid token it waits for the host', async () => {
    const harness = createHarness({ token: makeToken(30, NOW) });
    const { client, refreshSession } = harness;
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    await settle();

    jest.setSystemTime(NOW + 31_000);
    harness.socket().serverDisconnect('io server disconnect');
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(harness.socket().connectCalls).toBe(2);
    harness.socket().serverConnect();
    expect(harness.lastConnection()).toEqual({ status: 'connected', reason: 'connected' });

    harness.socket().serverDisconnect('io server disconnect');
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(harness.socket().connectCalls).toBe(2);
    expect(harness.lastConnection()).toEqual({ status: 'disconnected', reason: 'server_disconnect' });

    client.refresh();
    expect(harness.socket().connectCalls).toBe(3);
    expect(harness.lastConnection()).toEqual({ status: 'connecting', reason: 'refresh' });
  });

  test('while the socket is down, history keeps syncing over HTTP on the check interval and the socket comes back', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();
    expect(harness.lastMessages().messages).toHaveLength(1);

    harness.socket().serverDisconnect('transport close');
    expect(harness.lastConnection()).toEqual({ status: 'connecting', reason: 'transport close' });
    api.addMessage(conv.id, { body: 'missed while offline' });
    api.requests.length = 0;
    await advance(90_000);
    expect(api.requests).toEqual([`/conversations/${conv.id}/messages?page=1&limit=5`]);
    expect(harness.lastMessages().messages.map((entry) => entry.body)).toContain('missed while offline');

    api.addMessage(conv.id, { body: 'missed too' });
    api.requests.length = 0;
    harness.socket().serverConnect();
    ackSubscribe(harness.socket());
    await settle();
    expect(api.requests).toEqual([
      '/conversations?sort=recent&page=1&limit=5',
      `/conversations/${conv.id}/messages?page=1&limit=5`,
    ]);
    expect(harness.lastMessages().messages).toHaveLength(3);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', total: 3, subscribed: true });
  });

  test('more than one page missed while disconnected is recovered in batches', async () => {
    const harness = createHarness({ options: { maxPagesPerPass: 2 } });
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();

    harness.socket().serverDisconnect('transport close');
    for (let i = 0; i < 12; i += 1) api.addMessage(conv.id);
    api.requests.length = 0;
    harness.socket().serverConnect();
    ackSubscribe(harness.socket());
    await settle();
    expect(harness.lastMessages().sync.status).toBe('incomplete');
    expect(api.requests).toEqual([
      '/conversations?sort=recent&page=1&limit=5',
      `/conversations/${conv.id}/messages?page=1&limit=5`,
      `/conversations/${conv.id}/messages?page=2&limit=5`,
    ]);
    await advance(1000);
    expect(api.requests).toHaveLength(5);
    expect(harness.lastMessages().sync.status).toBe('synced');
    await advance(1000);
    expect(api.requests).toHaveLength(5);
    expect(harness.lastMessages().sync).toMatchObject({ status: 'synced', total: 13 });
    expect(harness.lastMessages().messages).toHaveLength(13);
  });

  test('a rate-limited read pauses with a resume time and completes after Retry-After', async () => {
    const harness = createHarness({ options: { maxRateLimitRetries: 0, retryAfterDefaultMs: 30_000 } });
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    api.failNextWith(apiError(429, 'RATE_LIMITED', { retryAfterMs: 10_000 }));
    client.start({ userId: 'user-1' });
    await settle();
    expect(harness.lastConversations().sync).toMatchObject({ status: 'paused', resumeAt: NOW + 10_000 });
    expect(harness.errorCodes()).toEqual(['RATE_LIMITED']);
    expect(client.getState().reads.paused).toBe(true);
    await advance(10_000);
    expect(harness.lastConversations().sync).toMatchObject({ status: 'synced', total: 1 });
  });

  test('read failures are retried with backoff and reported', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    api.addConversation();
    api.failNextWith(apiError(503, 'SERVICE_UNAVAILABLE'));
    client.start({ userId: 'user-1' });
    await settle();
    expect(harness.lastConversations().sync).toMatchObject({ status: 'error' });
    expect(harness.lastConversations().sync.error).toMatchObject({ code: 'SERVICE_UNAVAILABLE', status: 503 });
    await advance(2000);
    expect(harness.lastConversations().sync).toMatchObject({ status: 'synced', total: 1 });
  });

  test('inactivity pauses the timers and activity resumes them', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();

    client.setActive(false);
    api.requests.length = 0;
    await advance(400_000);
    expect(api.requests).toEqual([]);

    harness.socket().serverDisconnect('io server disconnect');
    client.setActive(true);
    expect(harness.socket().connectCalls).toBe(2);
    await settle();
    expect(api.requests).toEqual([
      '/conversations?sort=recent&page=1&limit=5',
      `/conversations/${conv.id}/messages?page=1&limit=5`,
    ]);
  });

  test('stop disconnects, drops all data and ignores late events; a new start for another user begins clean', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1', generation: 1 });
    const firstSocket = harness.socket();
    firstSocket.serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(firstSocket);
    await settle();
    expect(harness.lastMessages().messages).toHaveLength(1);

    client.stop();
    expect(firstSocket.disconnectCalls).toBe(1);
    expect(firstSocket.listenerCount('message:new')).toBe(0);
    expect(harness.lastConnection()).toEqual({ status: 'disconnected', reason: 'stopped' });
    expect(harness.lastMessages()).toMatchObject({ conversationId: null, messages: [] });
    expect(harness.lastConversations().conversations).toEqual([]);
    expect(client.getState().session).toBeNull();
    await advance(400_000);

    client.start({ userId: 'user-2', generation: 2 });
    expect(harness.sockets).toHaveLength(2);
    expect(harness.socket()).not.toBe(firstSocket);
    expect(client.getState().session).toEqual({ generation: 2, userId: 'user-2' });
    api.requests.length = 0;
    harness.socket().serverConnect();
    await settle();
    expect(client.getState().selectedConversationId).toBeNull();
    expect(harness.lastMessages()).toMatchObject({ conversationId: null, messages: [] });
    expect(harness.socket().emittedOf('conversation:subscribe')).toEqual([]);
    expect(api.requests.filter((path) => path.includes('/messages'))).toEqual([]);
  });

  test.each([403, 404])('clears cached messages after HTTP %i and blocks late writes', async (status) => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();
    expect(harness.lastMessages().messages).toHaveLength(1);
    const originalGet = api.get;
    api.get = (path, init) => path.includes('/messages')
      ? Promise.reject(apiError(status, status === 403 ? 'FORBIDDEN' : 'CONVERSATION_NOT_FOUND'))
      : originalGet(path, init);
    client.refresh();
    await settle();
    expect(harness.lastMessages()).toMatchObject({ messages: [], sync: { status: 'unavailable', subscribed: false } });
    expect(harness.lastMessages().sync.error.status).toBe(status);
    const late = api.addMessage(conv.id);
    harness.socket().serverEvent('message:new', { conversationId: conv.id, message: late });
    client.messageSent(conv.id, late);
    const subscriptions = harness.socket().emittedOf('conversation:subscribe').length;
    harness.socket().serverDisconnect('transport close');
    harness.socket().serverConnect();
    expect(harness.socket().emittedOf('conversation:subscribe')).toHaveLength(subscriptions);
    expect(client.getState().messages.count).toBe(0);
    client.stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  test('clears cached history when a later subscription is forbidden', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    client.start({ userId: 'user-1' });
    client.selectConversation(conv.id);
    await settle();
    expect(harness.lastMessages().messages).toHaveLength(1);
    harness.socket().serverConnect();
    ackSubscribe(harness.socket(), { ok: false, error: { code: 'FORBIDDEN', message: 'No access' } });
    expect(harness.lastMessages()).toMatchObject({ messages: [], sync: { status: 'unavailable', subscribed: false } });
    client.stop();
  });

  test('cancels a pending history read when subscription fails and ignores its late response', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    api.addMessage(conv.id);
    const originalGet = api.get;
    let release;
    let readSignal;
    api.get = (path, init) => {
      if (!path.includes('/messages')) return originalGet(path, init);
      readSignal = init.signal;
      return new Promise((resolve) => { release = () => originalGet(path).then(resolve); });
    };
    client.start({ userId: 'user-1' });
    client.selectConversation(conv.id);
    await settle();
    harness.socket().serverConnect();
    ackSubscribe(harness.socket(), { ok: false, error: { code: 'FORBIDDEN' } });
    expect(readSignal.aborted).toBe(true);
    await release();
    await settle();
    expect(client.getState().messages).toMatchObject({ count: 0, status: 'unavailable' });
    expect(harness.lastMessages().messages).toEqual([]);
    client.stop();
  });

  test('clears pending acknowledgement timers on selection change and stop', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    client.start({ userId: 'user-1', generation: 1 });
    harness.socket().serverConnect();
    await settle();
    client.selectConversation(conv.id);
    const oldAck = harness.socket().lastEmitted('conversation:subscribe').ack;
    client.selectConversation(null);
    expect(jest.getTimerCount()).toBe(1);
    client.selectConversation(conv.id);
    client.stop();
    await settle();
    expect(jest.getTimerCount()).toBe(0);
    client.start({ userId: 'user-2', generation: 1 });
    oldAck({ ok: true, conversationId: conv.id });
    await settle();
    expect(client.getState().selectedConversationId).toBeNull();
    expect(client.getState().messages).toMatchObject({ count: 0, subscribed: false });
    client.stop();
    expect(jest.getTimerCount()).toBe(0);
  });

  test('resuming after a short pause checks for missed messages immediately', async () => {
    const harness = createHarness();
    const { api, client } = harness;
    const conv = api.addConversation();
    client.start({ userId: 'user-1' });
    harness.socket().serverConnect();
    client.selectConversation(conv.id);
    ackSubscribe(harness.socket());
    await settle();
    client.setActive(false);
    const missed = api.addMessage(conv.id);
    await advance(1000);
    expect(harness.lastMessages().messages).toEqual([]);
    client.setActive(true);
    await settle();
    expect(harness.lastMessages().messages.map((entry) => entry.id)).toEqual([missed.id]);
    client.stop();
  });
});
