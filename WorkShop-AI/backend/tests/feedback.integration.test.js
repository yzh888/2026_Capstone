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

const password = 'Feedback-Test-Password-42';
const feedbackPath = '/api/v1/feedback';
const adminPath = '/api/v1/admin/feedback';

let actorNumber = 0;
let admin;
let firstCustomer;
let secondCustomer;
let provider;
let complaintId;
let suggestionId;
let providerTicketId;

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(name) {
  actorNumber += 1;
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name,
      email: `feedback-${actorNumber}@example.test`,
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
    roles: response.body.user.roles,
  };
}

async function submit(actor, type, subject) {
  return request(app)
    .post(feedbackPath)
    .set(bearer(actor))
    .send({ type, subject, description: 'Feedback details.' });
}

beforeAll(async () => {
  await installTestSchema();

  admin = await registerActor('Feedback Admin');
  await getPool().query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'admin'`,
    [admin.id],
  );
  admin = await refreshActor(admin);

  firstCustomer = await registerActor('First Customer');
  secondCustomer = await registerActor('Second Customer');
  provider = await registerActor('Feedback Provider');

  const profile = await request(app)
    .post('/api/v1/providers')
    .set(bearer(provider))
    .send({ businessName: 'Feedback Provider Services' });
  expect(profile.status).toBe(201);

  await getPool().query(
    `DELETE FROM user_roles
     WHERE user_id = $1
       AND role_id = (SELECT id FROM roles WHERE code = 'customer')`,
    [provider.id],
  );
  provider = await refreshActor(provider);
  expect(provider.roles).toEqual(['provider']);
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('Customers and Providers submit only the allowed fields', async () => {
  const anonymous = await request(app)
    .post(feedbackPath)
    .send({ type: 'other', subject: 'Hello', description: 'Details' });
  expect(anonymous.status).toBe(401);

  const complaint = await submit(firstCustomer, 'complaint', '  Complaint  ');
  const suggestion = await submit(firstCustomer, 'suggestion', 'Suggestion');
  const other = await submit(provider, 'other', 'Provider feedback');

  for (const response of [complaint, suggestion, other]) {
    expect(response.status).toBe(201);
    expect(response.body.feedback).toMatchObject({
      status: 'pending',
      adminResponse: null,
    });
    expect(response.body.feedback).not.toHaveProperty('userId');
    expect(response.body.feedback).not.toHaveProperty('handledBy');
  }

  expect(complaint.body.feedback.subject).toBe('Complaint');
  complaintId = complaint.body.feedback.id;
  suggestionId = suggestion.body.feedback.id;
  providerTicketId = other.body.feedback.id;

  const stored = await getPool().query(
    'SELECT user_id, status, handled_by FROM feedback WHERE id = $1',
    [providerTicketId],
  );
  expect(stored.rows[0]).toMatchObject({
    user_id: provider.id,
    status: 'pending',
    handled_by: null,
  });

  const invalidBodies = [
    { type: 'invalid', subject: 'Subject', description: 'Details' },
    { type: 'other', subject: '   ', description: 'Details' },
    { type: 'other', subject: 'Subject', description: 'x'.repeat(5001) },
    { type: 'other', subject: 'Subject', description: 'Details', userId: secondCustomer.id },
  ];
  for (const body of invalidBodies) {
    const invalid = await request(app)
      .post(feedbackPath)
      .set(bearer(firstCustomer))
      .send(body);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  }
});

test('users see only their own tickets and cannot edit or delete them', async () => {
  const mine = await request(app)
    .get(`${feedbackPath}/me`)
    .set(bearer(firstCustomer))
    .query({ page: 1, limit: 1 });
  expect(mine.status).toBe(200);
  expect(mine.body.pagination).toEqual({
    page: 1,
    limit: 1,
    total: 2,
    totalPages: 2,
  });
  expect(mine.body.feedback).toHaveLength(1);
  expect(mine.body.feedback[0]).not.toHaveProperty('userId');
  expect(mine.body.feedback[0]).not.toHaveProperty('handledBy');

  const secondPage = await request(app)
    .get(`${feedbackPath}/me`)
    .set(bearer(firstCustomer))
    .query({ page: 2, limit: 1 });
  expect(new Set([
    mine.body.feedback[0].id,
    secondPage.body.feedback[0].id,
  ])).toEqual(new Set([complaintId, suggestionId]));

  const emptyPage = await request(app)
    .get(`${feedbackPath}/me`)
    .set(bearer(firstCustomer))
    .query({ page: 99, limit: 1 });
  expect(emptyPage.body.feedback).toEqual([]);
  expect(emptyPage.body.pagination.total).toBe(2);

  const anotherUser = await request(app)
    .get(`${feedbackPath}/me`)
    .set(bearer(secondCustomer));
  expect(anotherUser.body.feedback).toEqual([]);

  const providerList = await request(app)
    .get(`${feedbackPath}/me`)
    .set(bearer(provider));
  expect(providerList.body.feedback.map((item) => item.id)).toEqual([providerTicketId]);

  const edit = await request(app)
    .patch(`${feedbackPath}/${complaintId}`)
    .set(bearer(firstCustomer))
    .send({ subject: 'Changed' });
  const remove = await request(app)
    .delete(`${feedbackPath}/${complaintId}`)
    .set(bearer(firstCustomer));
  expect(edit.status).toBe(404);
  expect(remove.status).toBe(404);
});

test('only Admin lists all tickets with pagination and filters', async () => {
  const anonymous = await request(app).get(adminPath);
  expect(anonymous.status).toBe(401);

  const customer = await request(app)
    .get(adminPath)
    .set(bearer(firstCustomer));
  const providerUpdate = await request(app)
    .patch(`${adminPath}/${complaintId}`)
    .set(bearer(provider))
    .send({ status: 'resolved' });
  expect(customer.status).toBe(403);
  expect(providerUpdate.status).toBe(403);

  const firstPage = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ page: 1, limit: 2 });
  const secondPage = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ page: 2, limit: 2 });
  expect(firstPage.body.pagination).toEqual({
    page: 1,
    limit: 2,
    total: 3,
    totalPages: 2,
  });
  expect(new Set([
    ...firstPage.body.feedback,
    ...secondPage.body.feedback,
  ].map((item) => item.id))).toEqual(
    new Set([complaintId, suggestionId, providerTicketId]),
  );
  expect(firstPage.body.feedback[0]).toHaveProperty('userId');
  expect(firstPage.body.feedback[0]).toHaveProperty('handledBy');

  const filtered = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ status: 'pending', type: 'complaint' });
  expect(filtered.status).toBe(200);
  expect(filtered.body.feedback.map((item) => item.id)).toEqual([complaintId]);

  const invalid = await request(app)
    .get(adminPath)
    .set(bearer(admin))
    .query({ status: 'reopened' });
  expect(invalid.status).toBe(400);
  expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
});

test('Admin moves tickets forward and users see the public response', async () => {
  const inProgress = await request(app)
    .patch(`${adminPath}/${complaintId}`)
    .set(bearer(admin))
    .send({ status: 'in_progress', adminResponse: ' Investigating ' });
  expect(inProgress.status).toBe(200);
  expect(inProgress.body.feedback).toMatchObject({
    status: 'in_progress',
    adminResponse: 'Investigating',
    handledBy: admin.id,
  });

  const resolved = await request(app)
    .patch(`${adminPath}/${complaintId}`)
    .set(bearer(admin))
    .send({ status: 'resolved', adminResponse: 'Issue addressed.' });
  expect(resolved.status).toBe(200);
  expect(resolved.body.feedback.status).toBe('resolved');

  const directResolution = await request(app)
    .patch(`${adminPath}/${suggestionId}`)
    .set(bearer(admin))
    .send({ status: 'resolved' });
  expect(directResolution.status).toBe(200);

  const mine = await request(app)
    .get(`${feedbackPath}/me`)
    .set(bearer(firstCustomer));
  const complaint = mine.body.feedback.find((item) => item.id === complaintId);
  expect(complaint).toMatchObject({
    status: 'resolved',
    adminResponse: 'Issue addressed.',
  });
  expect(complaint).not.toHaveProperty('handledBy');

  const stored = await getPool().query(
    'SELECT status, admin_response, handled_by, updated_at FROM feedback WHERE id = $1',
    [complaintId],
  );
  expect(stored.rows[0]).toMatchObject({
    status: 'resolved',
    admin_response: 'Issue addressed.',
    handled_by: admin.id,
  });
  expect(stored.rows[0].updated_at).toBeInstanceOf(Date);

  const repeat = await request(app)
    .patch(`${adminPath}/${complaintId}`)
    .set(bearer(admin))
    .send({ status: 'resolved' });
  expect(repeat.status).toBe(200);
  expect(repeat.body.feedback.updatedAt).toBe(resolved.body.feedback.updatedAt);

  const backwards = await request(app)
    .patch(`${adminPath}/${complaintId}`)
    .set(bearer(admin))
    .send({ status: 'in_progress' });
  expect(backwards.status).toBe(409);
  expect(backwards.body.error.code).toBe('INVALID_STATUS_TRANSITION');

  await expect(getPool().query(
    "UPDATE feedback SET status = 'in_progress' WHERE id = $1",
    [complaintId],
  )).rejects.toMatchObject({ code: '23514' });

  const malformedId = await request(app)
    .patch(`${adminPath}/not-a-uuid`)
    .set(bearer(admin))
    .send({ status: 'resolved' });
  expect(malformedId.status).toBe(400);

  const missing = await request(app)
    .patch(`${adminPath}/11111111-1111-4111-8111-111111111111`)
    .set(bearer(admin))
    .send({ status: 'resolved' });
  expect(missing.status).toBe(404);
  expect(missing.body.error.code).toBe('FEEDBACK_NOT_FOUND');
});

test('removed or suspended Admin access stops working', async () => {
  await getPool().query(
    `DELETE FROM user_roles
     WHERE user_id = $1
       AND role_id = (SELECT id FROM roles WHERE code = 'admin')`,
    [admin.id],
  );
  const removed = await request(app)
    .get(adminPath)
    .set(bearer(admin));
  expect(removed.status).toBe(403);

  await getPool().query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE code = 'admin'`,
    [admin.id],
  );
  await getPool().query(
    "UPDATE users SET account_status = 'suspended' WHERE id = $1",
    [admin.id],
  );
  const suspended = await request(app)
    .get(adminPath)
    .set(bearer(admin));
  expect(suspended.status).toBe(401);
  expect(suspended.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');
});
