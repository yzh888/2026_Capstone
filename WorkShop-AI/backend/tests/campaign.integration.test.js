const { randomUUID } = require('node:crypto');
const request = require('supertest');
const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

jest.mock('../src/services/google.service', () => ({
  buildAuthorizationUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth'),
  createState: jest.fn(() => 'test-oauth-state'),
  exchangeCodeForProfile: jest.fn(),
  verifyGoogleIdToken: jest.fn(),
}));

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');

jest.setTimeout(60_000);

const adminPath = '/api/v1/admin/campaigns';
const publicPath = '/api/v1/campaigns';
const password = 'Campaign-Test-Password-42';
let sequence = 0;
let admin;
let customer;
let providerActor;
let cleaningId;
let electricianId;
let baseServiceId;

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

function timeFromNow(minutes) {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function campaignBody(field, ids, options = {}) {
  sequence += 1;
  return {
    title: `Campaign fixture ${sequence}`,
    description: 'Promotes eligible local Services.',
    startsAt: timeFromNow(-60),
    endsAt: timeFromNow(60),
    [field]: ids,
    ...options,
  };
}

async function registerActor(name) {
  sequence += 1;
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email: `campaign-${sequence}@example.test`, password });
  expect(response.status).toBe(201);
  return {
    id: response.body.user.id,
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
  };
}

async function refreshActor(actor) {
  const response = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: actor.refreshToken });
  expect(response.status).toBe(200);
  return {
    ...actor,
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
  };
}

async function grantRole(userId, code) {
  await getPool().query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = $2
     ON CONFLICT DO NOTHING`,
    [userId, code],
  );
}

async function insertCategory(label, parentId = null) {
  sequence += 1;
  const result = await getPool().query(
    `INSERT INTO categories (parent_id, name, slug)
     VALUES ($1, $2, $3) RETURNING id, name, slug`,
    [parentId, `Campaign ${label} ${sequence}`, `campaign-${label.toLowerCase()}-${sequence}`],
  );
  return result.rows[0];
}

async function insertProvider(verificationStatus = 'unverified') {
  sequence += 1;
  const user = await getPool().query(
    `INSERT INTO users (email, display_name)
     VALUES ($1, $2) RETURNING id`,
    [`campaign-provider-${sequence}@example.test`, `Campaign Provider ${sequence}`],
  );
  await grantRole(user.rows[0].id, 'provider');
  const provider = await getPool().query(
    `INSERT INTO providers (user_id, business_name, verification_status)
     VALUES ($1, $2, $3) RETURNING id`,
    [user.rows[0].id, `Campaign Business ${sequence}`, verificationStatus],
  );
  return { userId: user.rows[0].id, providerId: provider.rows[0].id };
}

async function insertService(providerId, categoryId, title = 'Campaign Service') {
  sequence += 1;
  const result = await getPool().query(
    `INSERT INTO services
       (provider_id, category_id, title, description, price_minor, currency, status)
     VALUES ($1, $2, $3, $4, $5, 'AUD', 'active') RETURNING id`,
    [providerId, categoryId, `${title} ${sequence}`, 'Eligible Campaign card.', 12000 + sequence],
  );
  return result.rows[0].id;
}

async function createCampaign(body) {
  const response = await request(app).post(adminPath).set(bearer(admin)).send(body);
  expect(response.status).toBe(201);
  return response.body.campaign;
}

async function publish(campaignId) {
  const response = await request(app)
    .patch(`${adminPath}/${campaignId}`)
    .set(bearer(admin))
    .send({ isPublished: true });
  expect(response.status).toBe(200);
  return response.body.campaign;
}

beforeAll(async () => {
  await installTestSchema();
  const categories = await getPool().query(
    "SELECT id, slug FROM categories WHERE slug IN ('cleaning', 'electrician')",
  );
  cleaningId = categories.rows.find((row) => row.slug === 'cleaning').id;
  electricianId = categories.rows.find((row) => row.slug === 'electrician').id;

  admin = await registerActor('Campaign Admin');
  await grantRole(admin.id, 'admin');
  admin = await refreshActor(admin);
  customer = await registerActor('Campaign Customer');
  providerActor = await registerActor('Campaign Provider Actor');
  const profile = await request(app)
    .post('/api/v1/providers')
    .set(bearer(providerActor))
    .send({ businessName: 'Campaign Actor Business' });
  expect(profile.status).toBe(201);
  providerActor = await refreshActor(providerActor);
  baseServiceId = await insertService(profile.body.provider.id, cleaningId);
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('admin access, creation, target switch, publication and cancellation', async () => {
  for (const [method, path, body] of [
    ['get', adminPath],
    ['post', adminPath, campaignBody('serviceIds', [baseServiceId])],
    ['patch', `${adminPath}/${randomUUID()}`, { isPublished: true }],
  ]) {
    expect((await request(app)[method](path).send(body)).status).toBe(401);
    expect((await request(app)[method](path).set(bearer(customer)).send(body)).status).toBe(403);
    expect((await request(app)[method](path).set(bearer(providerActor)).send(body)).status).toBe(403);
  }

  const created = await createCampaign(campaignBody('serviceIds', [baseServiceId]));
  expect(created).toMatchObject({
    targetType: 'service',
    categoryIds: [],
    serviceIds: [baseServiceId],
    isPublished: false,
    createdBy: admin.id,
  });
  expect((await request(app).get(`${publicPath}/${created.id}`)).status).toBe(404);

  const listed = await request(app).get(adminPath).set(bearer(admin)).query({ page: 1, limit: 1 });
  expect(listed.status).toBe(200);
  expect(listed.body.pagination).toMatchObject({ page: 1, limit: 1, total: 1, totalPages: 1 });
  expect(listed.body.campaigns[0].id).toBe(created.id);

  const changed = await request(app)
    .patch(`${adminPath}/${created.id}`)
    .set(bearer(admin))
    .send({ title: '  Spring Cleaning Week  ', categoryIds: [cleaningId], isPublished: true });
  expect(changed.status).toBe(200);
  expect(changed.body.campaign).toMatchObject({
    title: 'Spring Cleaning Week',
    targetType: 'category',
    categoryIds: [cleaningId],
    serviceIds: [],
    isPublished: true,
  });
  expect((await request(app).get(`${publicPath}/${created.id}`)).status).toBe(200);

  const repeated = await request(app)
    .patch(`${adminPath}/${created.id}`)
    .set(bearer(admin))
    .send({ title: 'Spring Cleaning Week', categoryIds: [cleaningId], isPublished: true });
  expect(repeated.status).toBe(200);
  expect(repeated.body.campaign.updatedAt).toBe(changed.body.campaign.updatedAt);

  const unpublished = await request(app)
    .patch(`${adminPath}/${created.id}`)
    .set(bearer(admin))
    .send({ isPublished: false });
  expect(unpublished.status).toBe(200);
  expect((await request(app).get(`${publicPath}/${created.id}`)).status).toBe(404);

  const revokedAdmin = await registerActor('Former Campaign Admin');
  await grantRole(revokedAdmin.id, 'admin');
  const oldToken = await refreshActor(revokedAdmin);
  await getPool().query(
    `DELETE FROM user_roles WHERE user_id = $1
     AND role_id = (SELECT id FROM roles WHERE code = 'admin')`,
    [revokedAdmin.id],
  );
  expect((await request(app).get(adminPath).set(bearer(oldToken))).status).toBe(403);
});

test('invalid time, target selection and missing targets are rejected', async () => {
  const valid = campaignBody('categoryIds', [cleaningId]);
  const invalidBodies = [
    { ...valid, categoryIds: undefined },
    { ...valid, serviceIds: [baseServiceId] },
    { ...valid, categoryIds: [] },
    { ...valid, categoryIds: [cleaningId, cleaningId] },
    { ...valid, endsAt: valid.startsAt },
    { ...valid, unexpected: true },
  ];
  for (const body of invalidBodies) {
    const response = await request(app).post(adminPath).set(bearer(admin)).send(body);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  }
  for (const field of ['categoryIds', 'serviceIds']) {
    const response = await request(app)
      .post(adminPath)
      .set(bearer(admin))
      .send(campaignBody(field, [randomUUID()]));
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CAMPAIGN_TARGET');
  }

  const created = await createCampaign(valid);
  const invalidPatch = await request(app)
    .patch(`${adminPath}/${created.id}`)
    .set(bearer(admin))
    .send({ endsAt: timeFromNow(-120) });
  expect(invalidPatch.status).toBe(400);
  expect(invalidPatch.body.error.code).toBe('VALIDATION_ERROR');
  expect((await request(app).patch(`${adminPath}/${created.id}`)
    .set(bearer(admin)).send({ categoryIds: [cleaningId], serviceIds: [baseServiceId] })).status)
    .toBe(400);
  expect((await request(app).patch(`${adminPath}/${created.id}`)
    .set(bearer(admin)).send({})).status).toBe(400);
  expect((await request(app).patch(`${adminPath}/${randomUUID()}`)
    .set(bearer(admin)).send({ title: 'Missing Campaign' })).status).toBe(404);
});

test('draft, future and ended Campaigns stay private; current cards use Search shape', async () => {
  const draft = await createCampaign(campaignBody('serviceIds', [baseServiceId]));
  const future = await createCampaign(campaignBody('serviceIds', [baseServiceId], {
    startsAt: timeFromNow(60), endsAt: timeFromNow(120),
  }));
  const current = await createCampaign(campaignBody('serviceIds', [baseServiceId]));
  const ended = await createCampaign(campaignBody('serviceIds', [baseServiceId], {
    startsAt: timeFromNow(-120), endsAt: timeFromNow(-60),
  }));
  await publish(future.id);
  await publish(current.id);
  await publish(ended.id);

  const listing = await request(app).get(publicPath).query({ page: 1, limit: 20 });
  expect(listing.status).toBe(200);
  expect(listing.body.campaigns.map((item) => item.id)).toEqual([current.id]);
  expect(listing.body.pagination.total).toBe(1);
  for (const hidden of [draft, future, ended]) {
    expect((await request(app).get(`${publicPath}/${hidden.id}`)).status).toBe(404);
    expect((await request(app).get(`${publicPath}/${hidden.id}/services`)).status).toBe(404);
  }

  const detail = await request(app).get(`${publicPath}/${current.id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.campaign).toMatchObject({ id: current.id, targetType: 'service' });
  expect(detail.body.campaign).not.toHaveProperty('isPublished');
  expect(detail.body.categories).toEqual([
    expect.objectContaining({ id: cleaningId, slug: 'cleaning' }),
  ]);
  const cards = await request(app).get(`${publicPath}/${current.id}/services`);
  expect(cards.status).toBe(200);
  expect(cards.body.pagination.total).toBe(1);
  expect(cards.body.results[0]).toMatchObject({
    serviceId: baseServiceId,
    categoryId: cleaningId,
    priceMinor: expect.any(Number),
    businessName: expect.any(String),
    distanceKm: null,
    matchedLocation: null,
  });
  const noMatch = await request(app)
    .get(`${publicPath}/${current.id}/services`)
    .query({ categoryId: electricianId });
  expect(noMatch.status).toBe(200);
  expect(noMatch.body).toMatchObject({ results: [], pagination: { total: 0 } });
});

test('category targets include descendants, deduplicate overlap and hide inactive branches', async () => {
  const provider = await insertProvider();
  const parent = await insertCategory('Parent');
  const child = await insertCategory('Child', parent.id);
  const grandchild = await insertCategory('Grandchild', child.id);
  const branch = await insertCategory('Branch');
  const childService = await insertService(provider.providerId, child.id);
  const grandchildService = await insertService(provider.providerId, grandchild.id);
  const branchService = await insertService(provider.providerId, branch.id);
  const campaign = await createCampaign(campaignBody(
    'categoryIds', [parent.id, child.id, branch.id],
  ));
  await publish(campaign.id);

  const cards = await request(app).get(`${publicPath}/${campaign.id}/services`);
  expect(cards.status).toBe(200);
  expect(cards.body.pagination.total).toBe(3);
  expect(new Set(cards.body.results.map((item) => item.serviceId)))
    .toEqual(new Set([childService, grandchildService, branchService]));
  const filtered = await request(app)
    .get(`${publicPath}/${campaign.id}/services`)
    .query({ categoryId: child.id });
  expect(filtered.body.results.map((item) => item.serviceId)).toEqual([childService]);
  const detail = await request(app).get(`${publicPath}/${campaign.id}`);
  expect(new Set(detail.body.categories.map((item) => item.id)))
    .toEqual(new Set([child.id, grandchild.id, branch.id]));

  const deactivateChild = await request(app)
    .patch(`/api/v1/admin/categories/${child.id}`)
    .set(bearer(admin))
    .send({ isActive: false });
  expect(deactivateChild.status).toBe(200);
  const remaining = await request(app).get(`${publicPath}/${campaign.id}/services`);
  expect(remaining.body.results.map((item) => item.serviceId)).toEqual([branchService]);
  await getPool().query('UPDATE categories SET is_active = FALSE WHERE id = $1', [branch.id]);
  expect((await request(app).get(`${publicPath}/${campaign.id}`)).status).toBe(404);
  const stored = await getPool().query('SELECT id FROM campaigns WHERE id = $1', [campaign.id]);
  expect(stored.rowCount).toBe(1);
});

test('service targets retain eligible cards after partial removal and Provider changes', async () => {
  const firstProvider = await insertProvider('unverified');
  const secondProvider = await insertProvider('pending');
  const firstService = await insertService(firstProvider.providerId, cleaningId);
  const secondService = await insertService(secondProvider.providerId, cleaningId);
  const campaign = await createCampaign(campaignBody('serviceIds', [firstService, secondService]));
  await publish(campaign.id);
  const initial = await request(app).get(`${publicPath}/${campaign.id}/services`);
  expect(initial.body.pagination.total).toBe(2);

  const removed = await request(app)
    .patch(`/api/v1/admin/services/${firstService}/remove`)
    .set(bearer(admin))
    .send({ reason: 'Unsafe listing.' });
  expect(removed.status).toBe(200);
  const partial = await request(app).get(`${publicPath}/${campaign.id}/services`);
  expect(partial.body.results.map((item) => item.serviceId)).toEqual([secondService]);

  const suspended = await request(app)
    .patch(`/api/v1/admin/providers/${secondProvider.providerId}/status`)
    .set(bearer(admin))
    .send({ operationalStatus: 'suspended' });
  expect(suspended.status).toBe(200);
  expect((await request(app).get(`${publicPath}/${campaign.id}`)).status).toBe(404);
  const reactivated = await request(app)
    .patch(`/api/v1/admin/providers/${secondProvider.providerId}/status`)
    .set(bearer(admin))
    .send({ operationalStatus: 'active' });
  expect(reactivated.status).toBe(200);
  expect((await request(app).get(`${publicPath}/${campaign.id}`)).status).toBe(200);
  const targets = await getPool().query(
    'SELECT service_id FROM campaign_services WHERE campaign_id = $1', [campaign.id],
  );
  expect(new Set(targets.rows.map((row) => row.service_id)))
    .toEqual(new Set([firstService, secondService]));
});

test('Provider verification, owner account and role remain live eligibility checks', async () => {
  const provider = await insertProvider('unverified');
  const serviceId = await insertService(provider.providerId, cleaningId);
  const campaign = await createCampaign(campaignBody('serviceIds', [serviceId]));
  await publish(campaign.id);
  const detail = () => request(app).get(`${publicPath}/${campaign.id}`);
  expect((await detail()).status).toBe(200);

  await getPool().query(
    "UPDATE providers SET verification_status = 'pending' WHERE id = $1",
    [provider.providerId],
  );
  expect((await detail()).status).toBe(200);
  await getPool().query(
    "UPDATE providers SET verification_status = 'rejected' WHERE id = $1",
    [provider.providerId],
  );
  expect((await detail()).status).toBe(404);
  await getPool().query(
    "UPDATE providers SET verification_status = 'pending' WHERE id = $1",
    [provider.providerId],
  );
  await getPool().query(
    "UPDATE users SET account_status = 'suspended' WHERE id = $1",
    [provider.userId],
  );
  expect((await detail()).status).toBe(404);
  await getPool().query(
    "UPDATE users SET account_status = 'active' WHERE id = $1",
    [provider.userId],
  );
  await getPool().query(
    `DELETE FROM user_roles WHERE user_id = $1
     AND role_id = (SELECT id FROM roles WHERE code = 'provider')`,
    [provider.userId],
  );
  expect((await detail()).status).toBe(404);
  await grantRole(provider.userId, 'provider');
  expect((await detail()).status).toBe(200);
});

test('database prevents mixing target modes and committing an empty Campaign', async () => {
  const campaign = await createCampaign(campaignBody('categoryIds', [cleaningId]));
  await expect(getPool().query(
    'INSERT INTO campaign_services (campaign_id, service_id) VALUES ($1, $2)',
    [campaign.id, baseServiceId],
  )).rejects.toMatchObject({ code: '23503', constraint: 'campaign_services_campaign_fk' });

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM campaign_categories WHERE campaign_id = $1', [campaign.id]);
    await expect(client.query('COMMIT')).rejects.toMatchObject({
      code: '23514', constraint: 'campaigns_nonempty_targets_check',
    });
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }
  const targets = await getPool().query(
    'SELECT category_id FROM campaign_categories WHERE campaign_id = $1', [campaign.id],
  );
  expect(targets.rows.map((row) => row.category_id)).toEqual([cleaningId]);
});
