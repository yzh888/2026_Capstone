const crypto = require('node:crypto');
const { dropTestSchema, installTestSchema, testSchema } = require('./helpers/test-schema');

process.env.PUSH_NOTIFICATIONS_ENABLED = 'false';
process.env.AI_V3_ENABLED = 'false';
process.env.GEOAPIFY_API_KEY = '';

jest.mock('../src/services/ai-recommendation-client.service', () => ({
  parseRequestWithAi: jest.fn(),
  requestAiRecommendations: jest.fn(),
  scoreCandidateTexts: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const { createAiV3Runtime } = require('../src/ai-v3');
const { getAiV3RuntimeConfig } = require('../src/ai-v3/config/env');
const { createRouter } = require('../src/ai-v3/http/routes');
const { createConversationService } = require('../src/ai-v3/services/conversation.service');
const aiClient = require('../src/services/ai-recommendation-client.service');
const { createNotification } = require('../src/services/notification.service');
const { createTokenPair } = require('../src/services/token.service');

jest.setTimeout(60_000);

const S = `"${testSchema}"`;

let db;
let sequence = 0;

function adminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function insertUser(name, role = 'customer') {
  sequence += 1;
  const result = await db.query(
    `INSERT INTO ${S}.users (email, display_name) VALUES ($1, $2) RETURNING id`,
    [`${name.toLowerCase().replace(/\s/g, '.')}.${sequence}@i18n.test`, name],
  );
  await db.query(
    `INSERT INTO ${S}.user_roles (user_id, role_id) SELECT $1, id FROM ${S}.roles WHERE code = $2`,
    [result.rows[0].id, role],
  );
  return { id: result.rows[0].id, role };
}

async function categoryId(slug) {
  return (await db.query(`SELECT id FROM ${S}.categories WHERE slug = $1`, [slug])).rows[0].id;
}

async function notificationRow(id) {
  return (await db.query(`SELECT * FROM ${S}.notifications WHERE id = $1`, [id])).rows[0];
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(adminDatabaseConfig());
  await db.connect();

  const resolved = await getPool().query(
    `SELECT n.nspname AS schema_name
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.oid = to_regclass('notifications')`,
  );
  if (resolved.rows[0]?.schema_name !== testSchema) {
    throw new Error('notifications did not resolve to the temporary test schema.');
  }
});

afterAll(async () => {
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
});

describe('notification template params', () => {
  let recipient;

  beforeAll(async () => {
    recipient = await insertUser('Notified Customer');
  });

  test('quote_received stores exactly its template values and keeps the English text', async () => {
    const quoteId = crypto.randomUUID();
    const created = await createNotification(recipient.id, 'quote_received', {
      providerName: 'Bright Sparks',
      amountMinor: 12000,
      currency: 'AUD',
      customerName: 'not used by this template',
      metadata: { quoteId },
    });

    const row = await notificationRow(created.id);
    expect(row.type).toBe('quote_received');
    expect(row.title).toBe('New quote received');
    expect(row.body).toBe('Bright Sparks sent you a quote of 120.00 AUD.');
    expect(row.metadata).toEqual({
      quoteId,
      params: { providerName: 'Bright Sparks', amountMinor: 12000, currency: 'AUD' },
    });
  });

  test('quote_received without a currency stores the TRY default used by the body', async () => {
    const created = await createNotification(recipient.id, 'quote_received', {
      providerName: 'Bright Sparks',
      amountMinor: 5050,
    });

    const row = await notificationRow(created.id);
    expect(row.body).toBe('Bright Sparks sent you a quote of 50.50 TRY.');
    expect(row.metadata).toEqual({
      params: { providerName: 'Bright Sparks', amountMinor: 5050, currency: 'TRY' },
    });
  });

  test('booking_confirmed stores startsAt as an ISO timestamp', async () => {
    const bookingId = crypto.randomUUID();
    const created = await createNotification(recipient.id, 'booking_confirmed', {
      startsAt: '2030-01-14T10:00:00+11:00',
      metadata: { bookingId },
    });

    const row = await notificationRow(created.id);
    expect(row.title).toBe('Booking confirmed');
    expect(row.body).toBe('Your booking on 2030-01-13 23:00 UTC has been confirmed.');
    expect(row.metadata).toEqual({
      bookingId,
      params: { startsAt: '2030-01-13T23:00:00.000Z' },
    });
  });

  test('a type without template inputs stores no params', async () => {
    const bookingId = crypto.randomUUID();
    const created = await createNotification(recipient.id, 'review_reminder', {
      providerName: 'ignored',
      metadata: { bookingId },
    });

    const row = await notificationRow(created.id);
    expect(row.title).toBe('How was your service?');
    expect(row.body).toBe('Your booking is complete. Leave a review to help other customers.');
    expect(row.metadata).toEqual({ bookingId });
  });

  test('a booking type with no start time and no metadata stores no params', async () => {
    const created = await createNotification(recipient.id, 'booking_confirmed', {});

    const row = await notificationRow(created.id);
    expect(row.body).toBe('Your booking on the scheduled time has been confirmed.');
    expect(row.metadata).toBeNull();
  });

  test('an explicit body is stored without params', async () => {
    const created = await createNotification(recipient.id, 'quote_received', {
      providerName: 'Bright Sparks',
      amountMinor: 12000,
      currency: 'AUD',
      body: 'Custom text.',
      metadata: { quoteId: 'q-1' },
    });

    const row = await notificationRow(created.id);
    expect(row.body).toBe('Custom text.');
    expect(row.metadata).toEqual({ quoteId: 'q-1' });
  });
});

describe('booking status notification', () => {
  const actors = {};
  let location;

  function authorization(actor) {
    return { Authorization: `Bearer ${actor.accessToken}` };
  }

  async function registerActor(key, name) {
    const response = await request(app).post('/api/v1/auth/register').send({
      name,
      email: `${key}@i18n-booking.test`,
      password: `${key}-Secure-Password-42`,
    });
    expect(response.status).toBe(201);
    actors[key] = {
      accessToken: response.body.tokens.accessToken,
      refreshToken: response.body.tokens.refreshToken,
      user: response.body.user,
    };
  }

  async function makeProvider(key, businessName) {
    const creation = await request(app)
      .post('/api/v1/providers')
      .set(authorization(actors[key]))
      .send({ businessName, experienceYears: 5 });
    expect(creation.status).toBe(201);
    actors[key].provider = creation.body.provider;

    const refresh = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: actors[key].refreshToken,
    });
    expect(refresh.status).toBe(200);
    actors[key].accessToken = refresh.body.tokens.accessToken;
  }

  beforeAll(async () => {
    await registerActor('customer', 'Booking Customer');
    await registerActor('provider', 'Booking Provider');
    await makeProvider('provider', 'Localized Electrical');

    location = (await db.query(
      `INSERT INTO ${S}.locations (country_code, city, district, address, latitude, longitude)
       VALUES ('AU', 'Sydney', 'Newtown', '1 King St', -33.8969, 151.1793) RETURNING id`,
    )).rows[0];
    await db.query(
      `INSERT INTO ${S}.availability (provider_id, day_of_week, start_time, end_time, timezone)
       VALUES ($1, 1, '09:00', '16:00', 'Australia/Sydney')`,
      [actors.provider.provider.id],
    );
  });

  test('provider confirmation stores bookingId and status as params with the English body', async () => {
    const serviceRequest = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.customer))
      .send({
        rawQuery: 'Fix a faulty power point',
        categoryId: await categoryId('electrician'),
        locationId: location.id,
        providerId: actors.provider.provider.id,
        currency: 'AUD',
        urgency: 'normal',
      });
    expect(serviceRequest.status).toBe(201);

    const quote = await request(app)
      .post(`/api/v1/service-requests/${serviceRequest.body.serviceRequest.id}/quotes`)
      .set(authorization(actors.provider))
      .send({ amountMinor: 12000, currency: 'AUD', message: 'Standard call-out.' });
    expect(quote.status).toBe(201);

    const accepted = await request(app)
      .patch(`/api/v1/quotes/${quote.body.quote.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'accepted' });
    expect(accepted.status).toBe(200);

    const booked = await request(app)
      .post('/api/v1/bookings')
      .set(authorization(actors.customer))
      .send({
        quoteId: quote.body.quote.id,
        locationId: location.id,
        startsAt: '2030-01-14T10:00:00+11:00',
        endsAt: '2030-01-14T12:00:00+11:00',
      });
    expect(booked.status).toBe(201);
    const bookingId = booked.body.booking.id;

    const confirmed = await request(app)
      .patch(`/api/v1/bookings/${bookingId}`)
      .set(authorization(actors.provider))
      .send({ status: 'confirmed' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.booking.status).toBe('confirmed');

    const rows = (await db.query(
      `SELECT * FROM ${S}.notifications WHERE user_id = $1 AND type = 'booking_confirmed'`,
      [actors.customer.user.id],
    )).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Booking confirmed');
    expect(rows[0].body).toBe(`Booking ${bookingId} is now confirmed.`);
    expect(rows[0].metadata).toEqual({
      bookingId,
      status: 'confirmed',
      params: { bookingId, status: 'confirmed' },
    });

    const providerRows = await db.query(
      `SELECT id FROM ${S}.notifications WHERE user_id = $1 AND type = 'booking_confirmed'`,
      [actors.provider.user.id],
    );
    expect(providerRows.rowCount).toBe(0);
  });
});

describe('search message codes', () => {
  const services = {};
  const providers = {};
  const SYDNEY = { latitude: -33.8688, longitude: 151.2093 };

  async function insertProviderWithService(key, slug, title) {
    const user = await insertUser(`${key} Owner`, 'provider');
    const provider = await db.query(
      `INSERT INTO ${S}.providers (user_id, business_name, verification_status, rating_average, rating_count)
       VALUES ($1, $2, 'verified', 4.8, 12) RETURNING id`,
      [user.id, `${key} Services`],
    );
    providers[key] = provider.rows[0].id;
    const service = await db.query(
      `INSERT INTO ${S}.services (provider_id, category_id, title, description, price_minor, currency, status)
       VALUES ($1, $2, $3, $4, 15000, 'AUD', 'active') RETURNING id`,
      [providers[key], await categoryId(slug), title, `${title} for homes`],
    );
    services[key] = service.rows[0].id;
    const area = await db.query(
      `INSERT INTO ${S}.locations (country_code, city, district, latitude, longitude)
       VALUES ('AU', 'Sydney', 'CBD', $1, $2) RETURNING id`,
      [SYDNEY.latitude, SYDNEY.longitude],
    );
    await db.query(
      `INSERT INTO ${S}.provider_service_areas (provider_id, location_id, radius_km) VALUES ($1, $2, 25)`,
      [providers[key], area.rows[0].id],
    );
  }

  function ranking(key, rank, semantic, reasons) {
    return {
      provider_id: providers[key],
      rank,
      final_score: semantic,
      distance_km: 0,
      factor_scores: { semantic },
      ranking_reasons: reasons,
    };
  }

  const MESSAGES = {
    matchesChooseLocation: 'These services match your description. Choose a location to see nearby providers.',
    needsDetail: 'Please add a little more detail about the service you need.',
    found: 'Suitable services were found.',
    noConfidentMatch: 'I found no confident semantic match. Please add one more detail.',
    serviceUnclear: 'I could not confidently understand the requested service.',
    noneNearby: 'No suitable services were found nearby.',
  };
  const QUESTION = 'What kind of help do you need? Please describe the problem or choose an example below.';

  function expectClarification(body) {
    expect(body.clarificationQuestionCode).toBe('whatKindOfHelp');
    expect(body.clarificationQuestion).toBe(QUESTION);
    expect(body.suggestedQueries.map((item) => item.code)).toEqual(['plumbing', 'electrical', 'cleaning', 'locksmith']);
    for (const item of body.suggestedQueries) {
      expect(item.label).toEqual(expect.any(String));
      expect(item.query).toEqual(expect.any(String));
    }
  }

  beforeAll(async () => {
    await insertProviderWithService('Pipe', 'plumbing', 'Leak repair');
    await insertProviderWithService('Spark', 'electrician', 'Power point repair');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    aiClient.parseRequestWithAi.mockRejectedValue(new Error('offline'));
  });

  test('preview with a seeded category returns matched codes beside the English text', async () => {
    aiClient.scoreCandidateTexts.mockImplementation(async (_text, texts) => texts.map(() => 0.8));

    const response = await request(app)
      .post('/api/v1/recommendations/preview')
      .send({ text: 'I need a plumber', k: 5 });

    expect(response.status).toBe(200);
    expect(response.body.messageCode).toBe('matchesChooseLocation');
    expect(response.body.message).toBe(MESSAGES.matchesChooseLocation);
    expect(response.body.needsClarification).toBe(false);
    expect(response.body.results.map((item) => item.serviceId)).toEqual([services.Pipe]);
    const [result] = response.body.results;
    expect(result.rankingReasons).toEqual(['Semantically relevant to your description', 'Location has not been selected']);
    expect(result.rankingReasonCodes).toEqual([
      { code: 'semanticallyRelevant', params: {} },
      { code: 'locationNotSelected', params: {} },
    ]);
    expect(aiClient.parseRequestWithAi).not.toHaveBeenCalled();
  });

  test('preview with a weak match asks for more detail', async () => {
    aiClient.scoreCandidateTexts.mockImplementation(async (_text, texts) => texts.map(() => 0.05));

    const response = await request(app)
      .post('/api/v1/recommendations/preview')
      .send({ text: 'something odd at home' });

    expect(response.status).toBe(200);
    expect(response.body.needsClarification).toBe(true);
    expect(response.body.messageCode).toBe('needsDetail');
    expect(response.body.message).toBe(MESSAGES.needsDetail);
    expect(response.body.results).toEqual([]);
  });

  test('recommendations for a seeded category code each ranking reason', async () => {
    aiClient.requestAiRecommendations.mockResolvedValue([
      ranking('Pipe', 1, 0.9, [
        'High semantic relevance',
        'Within service area (2.5 km away)',
        'Partially available during the requested time (40% overlap)',
        'Highly rated and verified provider',
        'Some reason the client does not know',
      ]),
    ]);

    const response = await request(app)
      .post('/api/v1/recommendations')
      .send({ text: 'I need a plumber', ...SYDNEY });

    expect(response.status).toBe(200);
    expect(response.body.parsedRequest.categorySlug).toBe('plumbing');
    expect(response.body.messageCode).toBe('found');
    expect(response.body.message).toBe(MESSAGES.found);
    expect(response.body.clarificationQuestionCode).toBeNull();
    expect(response.body.clarificationQuestion).toBeNull();
    expect(response.body.suggestedQueries).toEqual([]);

    const candidates = aiClient.requestAiRecommendations.mock.calls[0][0].provider_candidates;
    expect(candidates.map((candidate) => candidate.provider_id)).toEqual([providers.Pipe]);

    const [result] = response.body.results;
    expect(result.serviceId).toBe(services.Pipe);
    expect(result.rankingReasonCodes).toHaveLength(result.rankingReasons.length);
    expect(result.rankingReasonCodes).toEqual([
      { code: 'highSemanticRelevance', params: {} },
      { code: 'withinServiceArea', params: { distanceKm: 2.5 } },
      { code: 'partiallyAvailable', params: { overlapPercent: 40 } },
      { code: 'highlyRatedAndVerified', params: {} },
      { code: null, params: {} },
    ]);
  });

  test('an unclear request with a weak match returns clarification codes', async () => {
    aiClient.requestAiRecommendations.mockResolvedValue([
      ranking('Pipe', 1, 0.1, ['Relevant semantic match']),
      ranking('Spark', 2, 0.05, ['Verified provider']),
    ]);

    const response = await request(app)
      .post('/api/v1/recommendations')
      .send({ text: 'something is wrong at home', ...SYDNEY });

    expect(response.status).toBe(200);
    expect(response.body.parsedRequest.categorySlug).toBeNull();
    const candidates = aiClient.requestAiRecommendations.mock.calls[0][0].provider_candidates;
    expect(candidates.map((candidate) => candidate.provider_id).sort()).toEqual([providers.Pipe, providers.Spark].sort());
    expect(response.body.needsClarification).toBe(true);
    expect(response.body.messageCode).toBe('noConfidentMatch');
    expect(response.body.message).toBe(MESSAGES.noConfidentMatch);
    expectClarification(response.body);
    expect(response.body.results).toEqual([]);
  });

  test('an unclear request with nothing nearby returns serviceUnclear and clarification codes', async () => {
    const response = await request(app)
      .post('/api/v1/recommendations')
      .send({ text: 'something is wrong at home', latitude: 41.0, longitude: 29.0 });

    expect(response.status).toBe(200);
    expect(response.body.messageCode).toBe('serviceUnclear');
    expect(response.body.message).toBe(MESSAGES.serviceUnclear);
    expectClarification(response.body);
    expect(aiClient.requestAiRecommendations).not.toHaveBeenCalled();
  });

  test('a clear category with nothing nearby returns noneNearby without clarification', async () => {
    const response = await request(app)
      .post('/api/v1/recommendations')
      .send({ text: 'I need an electrician', latitude: 41.0, longitude: 29.0 });

    expect(response.status).toBe(200);
    expect(response.body.parsedRequest.categorySlug).toBe('electrician');
    expect(response.body.messageCode).toBe('noneNearby');
    expect(response.body.message).toBe(MESSAGES.noneNearby);
    expect(response.body.clarificationQuestionCode).toBeNull();
    expect(response.body.suggestedQueries).toEqual([]);
  });

  test('both request schemas still reject a locale field', async () => {
    const preview = await request(app)
      .post('/api/v1/recommendations/preview')
      .send({ text: 'I need a plumber', locale: 'tr' });
    expect(preview.status).toBe(400);
    expect(preview.body.error.code).toBe('VALIDATION_ERROR');

    const recommend = await request(app)
      .post('/api/v1/recommendations')
      .send({ text: 'I need a plumber', ...SYDNEY, locale: 'tr' });
    expect(recommend.status).toBe(400);
    expect(recommend.body.error.code).toBe('VALIDATION_ERROR');

    expect(aiClient.scoreCandidateTexts).not.toHaveBeenCalled();
    expect(aiClient.requestAiRecommendations).not.toHaveBeenCalled();
  });
});

describe('AI V3 conversation locale', () => {
  const settings = {
    AI_V3_ENABLED: 'true',
    AI_V3_MODEL: 'gpt-6-luna',
    AI_V3_REFERENCE_SECRET: 'cd'.repeat(32),
    AI_V3_API_KEY: 'test-key-never-sent',
  };
  const askForService = {
    status: 'clarification',
    clarification: { missing_fields: ['category_ids'], question: 'What type of local service do you need?', options: [] },
  };
  let customer;

  function authHeader(user) {
    const { accessToken } = createTokenPair({ id: user.id, roles: [user.role] }).response;
    return { Authorization: `Bearer ${accessToken}` };
  }

  function textOutput(decision) {
    return {
      status: 'completed',
      output: [{ type: 'message', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(decision) }] }],
      usage: { input_tokens: 20, output_tokens: 10 },
    };
  }

  function mockModel(steps) {
    const calls = [];
    return {
      calls,
      async createResponse(input) {
        calls.push(input);
        const step = steps[Math.min(calls.length - 1, steps.length - 1)];
        return typeof step === 'function' ? step(input) : structuredClone(step);
      },
    };
  }

  async function buildApp(model) {
    const config = getAiV3RuntimeConfig(settings);
    const runtime = createAiV3Runtime(config, { responsesClient: model, logger: () => {} });
    const service = createConversationService({ config, runtime });
    await service.initialize();
    const aiApp = express();
    aiApp.use(express.json());
    aiApp.use('/api/v1/ai-v3', createRouter(service));
    return aiApp;
  }

  async function startConversation(aiApp, extra) {
    const response = await request(aiApp)
      .post('/api/v1/ai-v3/conversations')
      .set(authHeader(customer))
      .send({ client_request_id: crypto.randomUUID(), timezone: 'Europe/Istanbul', ...extra });
    expect(response.status).toBe(201);
    return response.body.data;
  }

  async function sendMessage(aiApp, conversation, text) {
    const response = await request(aiApp)
      .post(`/api/v1/ai-v3/conversations/${conversation.id}/messages`)
      .set(authHeader(customer))
      .send({ client_request_id: crypto.randomUUID(), expected_revision: conversation.state_revision, text });
    expect(response.status).toBe(200);
    return response.body.data;
  }

  function serverContexts(call) {
    return call.input
      .filter((item) => item.role === 'user' && typeof item.content === 'string' && item.content.includes('server_context'))
      .map((item) => JSON.parse(item.content).server_context);
  }

  async function storedLocale(conversationId) {
    const result = await db.query(
      `SELECT task_state #>> '{metadata,locale}' AS locale FROM ${S}.ai_conversations WHERE id = $1`,
      [conversationId],
    );
    return result.rows[0].locale;
  }

  beforeAll(async () => {
    customer = await insertUser('Locale Customer', 'customer');
  });

  test('a tr-TR conversation keeps its locale and asks the model for Turkish', async () => {
    const model = mockModel([textOutput(askForService)]);
    const aiApp = await buildApp(model);
    const conversation = await startConversation(aiApp, { locale: 'tr-TR' });
    expect(await storedLocale(conversation.id)).toBe('tr-TR');

    const turn = await sendMessage(aiApp, conversation, 'Evde bir sorun var.');
    expect(turn.status).toBe('completed');
    expect(model.calls.length).toBeGreaterThanOrEqual(1);

    const contexts = serverContexts(model.calls[0]);
    expect(contexts).toHaveLength(1);
    expect(contexts[0].output_language).toEqual({ code: 'tr', name: 'Turkish' });
    expect(await storedLocale(conversation.id)).toBe('tr-TR');
  });

  test('a conversation without a locale stores none and asks the model for English', async () => {
    const model = mockModel([textOutput(askForService)]);
    const aiApp = await buildApp(model);
    const conversation = await startConversation(aiApp, {});
    expect(await storedLocale(conversation.id)).toBeNull();

    const turn = await sendMessage(aiApp, conversation, 'Can you help me?');
    expect(turn.status).toBe('completed');

    const contexts = serverContexts(model.calls[0]);
    expect(contexts).toHaveLength(1);
    expect(contexts[0].output_language).toEqual({ code: 'en', name: 'English' });
  });
});
