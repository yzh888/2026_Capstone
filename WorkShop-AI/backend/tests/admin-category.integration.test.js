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
const recommendationRepository = require('../src/repositories/recommendation.repository');

jest.setTimeout(60_000);

const adminPath = '/api/v1/admin/categories';
const password = 'Admin-Category-Test-Password-42';
let nextActor = 0;
let admin;
let customer;

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(name) {
  nextActor += 1;
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name,
      email: `admin-category-${nextActor}@example.test`,
      password,
    });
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

function createCategory(body) {
  return request(app)
    .post(adminPath)
    .set(bearer(admin))
    .send(body);
}

function updateCategory(id, body) {
  return request(app)
    .patch(`${adminPath}/${id}`)
    .set(bearer(admin))
    .send(body);
}

beforeAll(async () => {
  await installTestSchema();
  admin = await registerActor('Category Admin');
  await getPool().query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'admin'`,
    [admin.id],
  );
  admin = await refreshActor(admin);
  customer = await registerActor('Category Customer');
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('only active administrators can use category management routes', async () => {
  const anonymous = await request(app).get(adminPath);
  expect(anonymous.status).toBe(401);
  expect(anonymous.body.error.code).toBe('AUTHENTICATION_REQUIRED');

  const deniedList = await request(app)
    .get(adminPath)
    .set(bearer(customer));
  expect(deniedList.status).toBe(403);
  const deniedCreate = await request(app)
    .post(adminPath)
    .set(bearer(customer))
    .send({ name: 'Forbidden Category', slug: 'forbidden-category' });
  expect(deniedCreate.status).toBe(403);
  const deniedUpdate = await request(app)
    .patch(`${adminPath}/${randomUUID()}`)
    .set(bearer(customer))
    .send({ isActive: false });
  expect(deniedUpdate.status).toBe(403);
});

test('admin creates, views, searches and paginates parent and child categories', async () => {
  const parent = await createCategory({
    name: 'Admin Audit Parent',
    slug: 'admin-audit-parent',
  });
  expect(parent.status).toBe(201);
  expect(parent.body.category).toMatchObject({
    name: 'Admin Audit Parent',
    slug: 'admin-audit-parent',
    parentId: null,
    isActive: true,
  });

  const child = await createCategory({
    name: 'Admin Audit Child',
    slug: 'admin-audit-child',
    parentId: parent.body.category.id,
  });
  expect(child.status).toBe(201);
  expect(child.body.category.parentId).toBe(parent.body.category.id);

  const firstPage = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'audit', active: 'true', page: 1, limit: 1 });
  const secondPage = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'audit', active: 'true', page: 2, limit: 1 });
  const emptyPage = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'audit', active: 'true', page: 3, limit: 1 });
  expect(firstPage.status).toBe(200);
  expect(secondPage.status).toBe(200);
  expect(emptyPage.status).toBe(200);
  expect(firstPage.body.pagination).toEqual({
    page: 1, limit: 1, total: 2, totalPages: 2,
  });
  expect(emptyPage.body.pagination.total).toBe(2);
  expect(emptyPage.body.categories).toEqual([]);
  expect(new Set([
    ...firstPage.body.categories,
    ...secondPage.body.categories,
  ].map((item) => item.id))).toEqual(new Set([
    parent.body.category.id,
    child.body.category.id,
  ]));

  const bySlug = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ q: 'admin-audit-child' });
  expect(bySlug.status).toBe(200);
  expect(bySlug.body.categories.map((item) => item.id))
    .toEqual([child.body.category.id]);
  const detail = await request(app)
    .get(`${adminPath}/${child.body.category.id}`)
    .set(bearer(admin));
  expect(detail.status).toBe(200);
  expect(detail.body.category.parentId).toBe(parent.body.category.id);
});

test('admin changes name and state while slug stays fixed', async () => {
  const created = await createCategory({
    name: 'Admin Status Fixture',
    slug: 'admin-status-fixture',
  });
  expect(created.status).toBe(201);
  const id = created.body.category.id;

  const changed = await updateCategory(id, {
    name: 'Updated Admin Status Fixture',
    isActive: false,
  });
  expect(changed.status).toBe(200);
  expect(changed.body.category).toMatchObject({
    id,
    name: 'Updated Admin Status Fixture',
    slug: 'admin-status-fixture',
    isActive: false,
  });
  const repeated = await updateCategory(id, { isActive: false });
  expect(repeated.status).toBe(200);
  expect(repeated.body.category.updatedAt).toBe(changed.body.category.updatedAt);

  const inactive = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ active: 'false', q: 'status fixture' });
  expect(inactive.status).toBe(200);
  expect(inactive.body.categories.map((item) => item.id)).toContain(id);

  const slugEdit = await updateCategory(id, { slug: 'new-slug' });
  expect(slugEdit.status).toBe(400);
  const emptyEdit = await updateCategory(id, {});
  expect(emptyEdit.status).toBe(400);
  const duplicateSlug = await createCategory({
    name: 'Spare Electrician',
    slug: 'electrician',
  });
  expect(duplicateSlug.status).toBe(409);
  expect(duplicateSlug.body.error.code).toBe('CATEGORY_ALREADY_EXISTS');
  const duplicateName = await createCategory({
    name: 'Electrician',
    slug: 'electrician-copy',
  });
  expect(duplicateName.status).toBe(409);
  expect(duplicateName.body.error.code).toBe('CATEGORY_ALREADY_EXISTS');
  const invalidParent = await createCategory({
    name: 'Missing Parent Category',
    slug: 'missing-parent-category',
    parentId: randomUUID(),
  });
  expect(invalidParent.status).toBe(400);
  expect(invalidParent.body.error.code).toBe('INVALID_PARENT_CATEGORY');
  const missing = await request(app)
    .get(`${adminPath}/${randomUUID()}`)
    .set(bearer(admin));
  expect(missing.status).toBe(404);
});

test('reparenting rejects cycles and can move a child back to the root', async () => {
  const parent = await createCategory({
    name: 'Admin Tree Parent',
    slug: 'admin-tree-parent',
  });
  expect(parent.status).toBe(201);
  const child = await createCategory({
    name: 'Admin Tree Child',
    slug: 'admin-tree-child',
    parentId: parent.body.category.id,
  });
  expect(child.status).toBe(201);

  const cycle = await updateCategory(parent.body.category.id, {
    parentId: child.body.category.id,
  });
  expect(cycle.status).toBe(400);
  expect(cycle.body.error.code).toBe('CATEGORY_PARENT_CYCLE');
  const selfParent = await updateCategory(child.body.category.id, {
    parentId: child.body.category.id,
  });
  expect(selfParent.status).toBe(400);
  expect(selfParent.body.error.code).toBe('CATEGORY_PARENT_CYCLE');
  const missingParent = await updateCategory(child.body.category.id, {
    parentId: randomUUID(),
  });
  expect(missingParent.status).toBe(400);
  expect(missingParent.body.error.code).toBe('INVALID_PARENT_CATEGORY');

  const moved = await updateCategory(child.body.category.id, {
    parentId: null,
  });
  expect(moved.status).toBe(200);
  expect(moved.body.category.parentId).toBeNull();
});

test('deactivating a category retains linked historical Service rows', async () => {
  const created = await createCategory({
    name: 'Admin Historical Service Category',
    slug: 'admin-historical-service-category',
  });
  expect(created.status).toBe(201);
  const categoryId = created.body.category.id;

  let provider = await registerActor('Category Service Provider');
  const profile = await request(app)
    .post('/api/v1/providers')
    .set(bearer(provider))
    .send({ businessName: 'Category Service Provider' });
  expect(profile.status).toBe(201);
  provider = await refreshActor(provider);
  const service = await request(app)
    .post('/api/v1/services')
    .set(bearer(provider))
    .send({
      categoryId,
      title: 'Historical Category Service',
      description: 'Existing listing retains its category reference.',
      priceMinor: 10000,
      currency: 'AUD',
      status: 'active',
    });
  expect(service.status).toBe(201);

  const deactivated = await updateCategory(categoryId, { isActive: false });
  expect(deactivated.status).toBe(200);
  expect(deactivated.body.category.isActive).toBe(false);
  const stored = await getPool().query(
    'SELECT category_id FROM services WHERE id = $1',
    [service.body.service.id],
  );
  expect(stored.rowCount).toBe(1);
  expect(stored.rows[0].category_id).toBe(categoryId);

  const newService = await request(app)
    .post('/api/v1/services')
    .set(bearer(provider))
    .send({
      categoryId,
      title: 'New Service In Disabled Category',
      description: 'Must be rejected after category deactivation.',
      priceMinor: 10000,
      currency: 'AUD',
      status: 'active',
    });
  expect(newService.status).toBe(400);
  expect(newService.body.error.code).toBe('INVALID_CATEGORY');
});

test('inactive ancestors hide descendants and Services without deleting history', async () => {
  const parent = await createCategory({
    name: 'Ancestor Guard Parent',
    slug: 'ancestor-guard-parent',
  });
  expect(parent.status).toBe(201);
  const child = await createCategory({
    name: 'Ancestor Guard Child',
    slug: 'ancestor-guard-child',
    parentId: parent.body.category.id,
  });
  expect(child.status).toBe(201);
  const grandchild = await createCategory({
    name: 'Ancestor Guard Grandchild',
    slug: 'ancestor-guard-grandchild',
    parentId: child.body.category.id,
  });
  expect(grandchild.status).toBe(201);
  const alternative = await createCategory({
    name: 'Ancestor Guard Alternative',
    slug: 'ancestor-guard-alternative',
  });
  expect(alternative.status).toBe(201);

  let provider = await registerActor('Ancestor Guard Provider');
  const profile = await request(app)
    .post('/api/v1/providers')
    .set(bearer(provider))
    .send({ businessName: 'Ancestor Guard Provider' });
  expect(profile.status).toBe(201);
  provider = await refreshActor(provider);

  const serviceBody = {
    description: 'Service linked to a descendant category.',
    priceMinor: 10000,
    currency: 'AUD',
    status: 'active',
  };
  const historicalService = await request(app)
    .post('/api/v1/services')
    .set(bearer(provider))
    .send({ ...serviceBody, categoryId: grandchild.body.category.id, title: 'Ancestor Guard Sentinel' });
  expect(historicalService.status).toBe(201);
  const movableService = await request(app)
    .post('/api/v1/services')
    .set(bearer(provider))
    .send({ ...serviceBody, categoryId: child.body.category.id, title: 'Ancestor Guard Movable' });
  expect(movableService.status).toBe(201);

  const location = await getPool().query(
    `INSERT INTO locations (country_code, city, latitude, longitude)
     VALUES ('AU', 'Sydney', -33.8688, 151.2093) RETURNING id`,
  );
  const serviceArea = await request(app)
    .post(`/api/v1/providers/${profile.body.provider.id}/service-areas`)
    .set(bearer(provider))
    .send({ locationId: location.rows[0].id, radiusKm: 20 });
  expect(serviceArea.status).toBe(201);
  const recommendationCandidates = (categorySlug) =>
    recommendationRepository.findRecommendationCandidates({
      categorySlug,
      latitude: -33.8688,
      longitude: 151.2093,
      radiusKm: 20,
      limit: 50,
    });
  const requestBody = {
    rawQuery: 'Ancestor Guard Sentinel service needed.',
    categoryId: grandchild.body.category.id,
    locationId: location.rows[0].id,
    providerId: profile.body.provider.id,
    serviceId: historicalService.body.service.id,
    currency: 'AUD',
  };
  const historicalRequest = await request(app)
    .post('/api/v1/service-requests')
    .set(bearer(customer))
    .send(requestBody);
  expect(historicalRequest.status).toBe(201);
  const historicalQuote = await request(app)
    .post(`/api/v1/service-requests/${historicalRequest.body.serviceRequest.id}/quotes`)
    .set(bearer(provider))
    .send({ amountMinor: 11000, currency: 'AUD' });
  expect(historicalQuote.status).toBe(201);
  const bookingRequest = await request(app)
    .post('/api/v1/service-requests')
    .set(bearer(customer))
    .send({ ...requestBody, rawQuery: 'Book Ancestor Guard Sentinel service.' });
  expect(bookingRequest.status).toBe(201);
  const bookingQuote = await request(app)
    .post(`/api/v1/service-requests/${bookingRequest.body.serviceRequest.id}/quotes`)
    .set(bearer(provider))
    .send({ amountMinor: 12000, currency: 'AUD' });
  expect(bookingQuote.status).toBe(201);
  const acceptedQuote = await request(app)
    .patch(`/api/v1/quotes/${bookingQuote.body.quote.id}`)
    .set(bearer(customer))
    .send({ status: 'accepted' });
  expect(acceptedQuote.status).toBe(200);

  const searchBefore = await request(app)
    .get('/api/v1/search')
    .query({ categoryId: grandchild.body.category.id, q: 'Ancestor Guard Sentinel' });
  expect(searchBefore.status).toBe(200);
  expect(searchBefore.body.results.map((item) => item.serviceId))
    .toContain(historicalService.body.service.id);
  const searchByCategoryName = () => request(app)
    .get('/api/v1/search')
    .query({ q: `${grandchild.body.category.name} Sentinel` });
  const inferredBefore = await searchByCategoryName();
  expect(inferredBefore.status).toBe(200);
  expect(inferredBefore.body.results.map((item) => item.serviceId))
    .toContain(historicalService.body.service.id);
  const recommendedBefore = await recommendationCandidates(grandchild.body.category.slug);
  expect(recommendedBefore.map((item) => item.serviceId))
    .toContain(historicalService.body.service.id);

  const stopped = await updateCategory(parent.body.category.id, { isActive: false });
  expect(stopped.status).toBe(200);
  const stored = await getPool().query(
    `SELECT s.category_id, s.status, sr.id AS request_id, q.id AS quote_id, q.status AS quote_status
     FROM services s JOIN service_requests sr ON sr.service_id = s.id
     JOIN quotes q ON q.service_request_id = sr.id
     WHERE s.id = $1 AND sr.id = $2 AND q.id = $3`,
    [
      historicalService.body.service.id,
      historicalRequest.body.serviceRequest.id,
      historicalQuote.body.quote.id,
    ],
  );
  expect(stored.rowCount).toBe(1);
  expect(stored.rows[0]).toMatchObject({
    category_id: grandchild.body.category.id,
    status: 'active',
    request_id: historicalRequest.body.serviceRequest.id,
    quote_id: historicalQuote.body.quote.id,
    quote_status: 'pending',
  });

  const childAdminDetail = await request(app)
    .get(`${adminPath}/${child.body.category.id}`)
    .set(bearer(admin));
  expect(childAdminDetail.status).toBe(200);
  expect(childAdminDetail.body.category.isActive).toBe(true);
  for (const id of [child.body.category.id, grandchild.body.category.id]) {
    const publicDetail = await request(app).get(`/api/v1/categories/${id}`);
    expect(publicDetail.status).toBe(404);
  }
  const activeCategories = await request(app)
    .get('/api/v1/categories')
    .query({ limit: 100 });
  expect(activeCategories.status).toBe(200);
  const visibleCategoryIds = activeCategories.body.categories.map((item) => item.id);
  expect(visibleCategoryIds).not.toContain(child.body.category.id);
  expect(visibleCategoryIds).not.toContain(grandchild.body.category.id);

  const publicServices = await request(app)
    .get('/api/v1/services')
    .query({ categoryId: grandchild.body.category.id });
  expect(publicServices.status).toBe(200);
  expect(publicServices.body.services.map((item) => item.id))
    .not.toContain(historicalService.body.service.id);
  const publicServiceDetail = await request(app)
    .get(`/api/v1/services/${historicalService.body.service.id}`);
  expect(publicServiceDetail.status).toBe(404);
  const ownerServiceDetail = await request(app)
    .get(`/api/v1/services/${historicalService.body.service.id}`)
    .set(bearer(provider));
  expect(ownerServiceDetail.status).toBe(200);
  const childServiceDetail = await request(app)
    .get(`/api/v1/services/${movableService.body.service.id}`);
  expect(childServiceDetail.status).toBe(404);
  const retainedRequest = await request(app)
    .get(`/api/v1/service-requests/${historicalRequest.body.serviceRequest.id}`)
    .set(bearer(customer));
  expect(retainedRequest.status).toBe(200);
  const retainedQuote = await request(app)
    .get(`/api/v1/quotes/${historicalQuote.body.quote.id}`)
    .set(bearer(customer));
  expect(retainedQuote.status).toBe(200);
  const searchAfter = await request(app)
    .get('/api/v1/search')
    .query({ categoryId: grandchild.body.category.id, q: 'Ancestor Guard Sentinel' });
  expect(searchAfter.status).toBe(200);
  expect(searchAfter.body.results.map((item) => item.serviceId))
    .not.toContain(historicalService.body.service.id);
  const inferredAfter = await searchByCategoryName();
  expect(inferredAfter.status).toBe(200);
  expect(inferredAfter.body.results.map((item) => item.serviceId))
    .not.toContain(historicalService.body.service.id);
  const recommendedAfter = await recommendationCandidates(grandchild.body.category.slug);
  expect(recommendedAfter.map((item) => item.serviceId))
    .not.toContain(historicalService.body.service.id);
  const globalCandidates = await recommendationCandidates(null);
  expect(globalCandidates.map((item) => item.serviceId))
    .not.toContain(historicalService.body.service.id);

  const rejectedService = await request(app)
    .post('/api/v1/services')
    .set(bearer(provider))
    .send({ ...serviceBody, categoryId: grandchild.body.category.id, title: 'Blocked Descendant Service' });
  expect(rejectedService.status).toBe(400);
  expect(rejectedService.body.error.code).toBe('INVALID_CATEGORY');
  const rejectedRequest = await request(app)
    .post('/api/v1/service-requests')
    .set(bearer(customer))
    .send(requestBody);
  expect(rejectedRequest.status).toBe(400);
  expect(rejectedRequest.body.error.code).toBe('INVALID_CATEGORY');
  const rejectedQuote = await request(app)
    .post(`/api/v1/service-requests/${historicalRequest.body.serviceRequest.id}/quotes`)
    .set(bearer(provider))
    .send({ amountMinor: 12000, currency: 'AUD' });
  expect(rejectedQuote.status).toBe(400);
  expect(rejectedQuote.body.error.code).toBe('INVALID_SERVICE');
  const rejectedAcceptance = await request(app)
    .patch(`/api/v1/quotes/${historicalQuote.body.quote.id}`)
    .set(bearer(customer))
    .send({ status: 'accepted' });
  expect(rejectedAcceptance.status).toBe(409);
  expect(rejectedAcceptance.body.error.code).toBe('SERVICE_CATEGORY_INACTIVE');
  const rejectedBooking = await request(app)
    .post('/api/v1/bookings')
    .set(bearer(customer))
    .send({
      quoteId: bookingQuote.body.quote.id,
      locationId: location.rows[0].id,
      startsAt: '2030-01-14T09:00:00+11:00',
      endsAt: '2030-01-14T11:00:00+11:00',
    });
  expect(rejectedBooking.status).toBe(409);
  expect(rejectedBooking.body.error.code).toBe('SERVICE_CATEGORY_INACTIVE');

  const rejectedReclassification = await request(app)
    .patch(`/api/v1/services/${movableService.body.service.id}`)
    .set(bearer(provider))
    .send({ categoryId: grandchild.body.category.id });
  expect(rejectedReclassification.status).toBe(400);
  expect(rejectedReclassification.body.error.code).toBe('INVALID_CATEGORY');

  const reclassified = await request(app)
    .patch(`/api/v1/services/${movableService.body.service.id}`)
    .set(bearer(provider))
    .send({ categoryId: alternative.body.category.id });
  expect(reclassified.status).toBe(200);
  expect(reclassified.body.service.categoryId).toBe(alternative.body.category.id);
  const movedPublicDetail = await request(app)
    .get(`/api/v1/services/${movableService.body.service.id}`);
  expect(movedPublicDetail.status).toBe(200);

  const resumed = await updateCategory(parent.body.category.id, { isActive: true });
  expect(resumed.status).toBe(200);
  const restoredCategory = await request(app)
    .get(`/api/v1/categories/${grandchild.body.category.id}`);
  expect(restoredCategory.status).toBe(200);
  const restoredService = await request(app)
    .get(`/api/v1/services/${historicalService.body.service.id}`);
  expect(restoredService.status).toBe(200);
  const inferredAgain = await searchByCategoryName();
  expect(inferredAgain.status).toBe(200);
  expect(inferredAgain.body.results.map((item) => item.serviceId))
    .toContain(historicalService.body.service.id);
  const recommendedAgain = await recommendationCandidates(grandchild.body.category.slug);
  expect(recommendedAgain.map((item) => item.serviceId))
    .toContain(historicalService.body.service.id);
});
