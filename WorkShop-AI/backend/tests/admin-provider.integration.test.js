const { randomUUID } = require('node:crypto');
const request = require('supertest');
const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

jest.mock('../src/services/google.service', () => ({
  buildAuthorizationUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth'),
  createState: jest.fn(() => 'test-oauth-state'),
  exchangeCodeForProfile: jest.fn(),
  verifyGoogleIdToken: jest.fn(),
}));

const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');

jest.setTimeout(60_000);

const basePath = '/api/v1/admin/providers';
const password = 'Admin-Provider-Test-Password-42';

let actorNumber = 0;
let admin;
let customer;

function bearer(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(name) {
  actorNumber += 1;
  const email = `admin-provider-${actorNumber}@example.test`;

  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email, password });

  expect(response.status).toBe(201);

  return {
    id: response.body.user.id,
    email,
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

async function createProvider(name, businessName) {
  const actor = await registerActor(name);

  const response = await request(app)
    .post('/api/v1/providers')
    .set(bearer(actor))
    .send({ businessName });

  expect(response.status).toBe(201);

  return {
    ...(await refreshActor(actor)),
    providerId: response.body.provider.id,
  };
}

function setOperationalStatus(providerId, operationalStatus, actor = admin) {
  return request(app)
    .patch(`${basePath}/${providerId}/status`)
    .set(bearer(actor))
    .send({ operationalStatus });
}

async function providerState(providerId) {
  const result = await getPool().query(
    `
      SELECT
        p.verification_status,
        p.operational_status,
        u.account_status,
        u.auth_version,
        ARRAY(
          SELECT r.code
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = u.id
          ORDER BY r.code
        ) AS roles
      FROM providers p
      JOIN users u ON u.id = p.user_id
      WHERE p.id = $1
    `,
    [providerId],
  );

  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

beforeAll(async () => {
  await installTestSchema();

  admin = await registerActor('Provider Admin');
  await getPool().query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id FROM roles WHERE code = 'admin'
    `,
    [admin.id],
  );
  admin = await refreshActor(admin);

  customer = await registerActor('Regular Customer');
});

afterAll(async () => {
  await closePool();
  await dropTestSchema();
});

test('requires an active administrator role', async () => {
  const anonymous = await request(app).get(basePath);
  expect(anonymous.status).toBe(401);

  const customerList = await request(app)
    .get(basePath)
    .set(bearer(customer));
  expect(customerList.status).toBe(403);
  expect(customerList.body.error.code).toBe('FORBIDDEN');

  const provider = await createProvider(
    'Non Admin Provider',
    'Permission Check Services',
  );
  const providerUpdate = await setOperationalStatus(
    provider.providerId,
    'suspended',
    provider,
  );
  expect(providerUpdate.status).toBe(403);
  expect(providerUpdate.body.error.code).toBe('FORBIDDEN');
});

test('lists, paginates, searches and filters all Provider states', async () => {
  const first = await createProvider('Alice', 'ListSeed Alpha');
  const second = await createProvider('Bob', 'ListSeed Beta');
  const third = await createProvider('Carol', 'ListSeed Gamma');

  await getPool().query(
    "UPDATE providers SET verification_status = 'rejected' WHERE id = $1",
    [second.providerId],
  );
  await getPool().query(
    "UPDATE providers SET operational_status = 'suspended' WHERE id = $1",
    [third.providerId],
  );
  await getPool().query(
    "UPDATE users SET account_status = 'suspended' WHERE id = $1",
    [third.id],
  );

  const firstPage = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: 'ListSeed', page: 1, limit: 2 });
  const secondPage = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: 'ListSeed', page: 2, limit: 2 });

  expect(firstPage.status).toBe(200);
  expect(secondPage.status).toBe(200);
  expect(firstPage.body.pagination).toEqual({
    page: 1,
    limit: 2,
    total: 3,
    totalPages: 2,
  });

  const listedIds = [
    ...firstPage.body.providers,
    ...secondPage.body.providers,
  ].map((provider) => provider.id);

  expect(new Set(listedIds)).toEqual(new Set([
    first.providerId,
    second.providerId,
    third.providerId,
  ]));

  const suspended = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: 'ListSeed', operationalStatus: 'suspended' });
  expect(suspended.status).toBe(200);
  expect(suspended.body.providers.map((provider) => provider.id))
    .toEqual([third.providerId]);

  const rejected = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: 'ListSeed', verificationStatus: 'rejected' });
  expect(rejected.status).toBe(200);
  expect(rejected.body.providers.map((provider) => provider.id))
    .toEqual([second.providerId]);

  const inactiveAccount = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: 'ListSeed', accountStatus: 'suspended' });
  expect(inactiveAccount.status).toBe(200);
  expect(inactiveAccount.body.providers.map((provider) => provider.id))
    .toEqual([third.providerId]);

  const byName = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ q: ' LISTSEED ALPHA ' });
  expect(byName.status).toBe(200);
  expect(byName.body.providers.map((provider) => provider.id))
    .toEqual([first.providerId]);

  const detail = await request(app)
    .get(`${basePath}/${third.providerId}`)
    .set(bearer(admin));
  expect(detail.status).toBe(200);
  expect(detail.body.provider).toMatchObject({
    id: third.providerId,
    accountStatus: 'suspended',
    operationalStatus: 'suspended',
    hasProviderRole: true,
  });
});

test('suspends and restores operating status without changing other states', async () => {
  const provider = await createProvider(
    'Operating Provider',
    'Operating State Services',
  );
  const before = await providerState(provider.providerId);

  const publicBefore = await request(app)
    .get(`/api/v1/providers/${provider.providerId}`);
  expect(publicBefore.status).toBe(200);

  const responses = await Promise.all([
    setOperationalStatus(provider.providerId, 'suspended'),
    setOperationalStatus(provider.providerId, 'suspended'),
  ]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  expect(responses.map((response) => response.body.provider.operationalStatus))
    .toEqual(['suspended', 'suspended']);

  expect(await providerState(provider.providerId)).toEqual({
    ...before,
    operational_status: 'suspended',
  });

  const publicWhileSuspended = await request(app)
    .get(`/api/v1/providers/${provider.providerId}`);
  expect(publicWhileSuspended.status).toBe(404);

  const adminDetail = await request(app)
    .get(`${basePath}/${provider.providerId}`)
    .set(bearer(admin));
  expect(adminDetail.status).toBe(200);
  expect(adminDetail.body.provider.operationalStatus).toBe('suspended');

  const customerAccess = await request(app)
    .get('/api/v1/users/me')
    .set(bearer(provider));
  expect(customerAccess.status).toBe(200);

  const providerHistoryAccess = await request(app)
    .get('/api/v1/providers/me')
    .set(bearer(provider));
  expect(providerHistoryAccess.status).toBe(200);

  await refreshActor(provider);

  const restored = await setOperationalStatus(
    provider.providerId,
    'active',
  );
  expect(restored.status).toBe(200);
  expect(restored.body.provider.operationalStatus).toBe('active');
  expect(await providerState(provider.providerId)).toEqual(before);

  const publicAfterRestore = await request(app)
    .get(`/api/v1/providers/${provider.providerId}`);
  expect(publicAfterRestore.status).toBe(200);
});

test('restoring operation does not approve rejected qualifications', async () => {
  const provider = await createProvider(
    'Rejected Provider',
    'Rejected Qualification Services',
  );

  await getPool().query(
    "UPDATE providers SET verification_status = 'rejected' WHERE id = $1",
    [provider.providerId],
  );

  expect((await setOperationalStatus(
    provider.providerId,
    'suspended',
  )).status).toBe(200);
  expect((await setOperationalStatus(
    provider.providerId,
    'active',
  )).status).toBe(200);

  const state = await providerState(provider.providerId);
  expect(state.operational_status).toBe('active');
  expect(state.verification_status).toBe('rejected');

  const publicDetail = await request(app)
    .get(`/api/v1/providers/${provider.providerId}`);
  expect(publicDetail.status).toBe(404);
});

test('rejects invalid input and unknown Provider IDs', async () => {
  const invalidQuery = await request(app)
    .get(basePath)
    .set(bearer(admin))
    .query({ limit: 101 });
  expect(invalidQuery.status).toBe(400);

  const invalidId = await request(app)
    .get(`${basePath}/not-a-uuid`)
    .set(bearer(admin));
  expect(invalidId.status).toBe(400);

  const unknownId = randomUUID();
  const missing = await request(app)
    .get(`${basePath}/${unknownId}`)
    .set(bearer(admin));
  expect(missing.status).toBe(404);
  expect(missing.body.error.code).toBe('PROVIDER_NOT_FOUND');

  const invalidBody = await request(app)
    .patch(`${basePath}/${unknownId}/status`)
    .set(bearer(admin))
    .send({ operationalStatus: 'verified' });
  expect(invalidBody.status).toBe(400);

  const extraField = await request(app)
    .patch(`${basePath}/${unknownId}/status`)
    .set(bearer(admin))
    .send({ operationalStatus: 'active', verificationStatus: 'verified' });
  expect(extraField.status).toBe(400);

  const missingUpdate = await setOperationalStatus(
    unknownId,
    'suspended',
  );
  expect(missingUpdate.status).toBe(404);
  expect(missingUpdate.body.error.code).toBe('PROVIDER_NOT_FOUND');
});

test('a removed Admin role cannot use an existing token', async () => {
  let candidate = await registerActor('Former Admin');

  await getPool().query(
    `
      INSERT INTO user_roles (user_id, role_id)
      SELECT $1, id FROM roles WHERE code = 'admin'
    `,
    [candidate.id],
  );
  candidate = await refreshActor(candidate);

  await getPool().query(
    `
      DELETE FROM user_roles
      WHERE user_id = $1
        AND role_id = (SELECT id FROM roles WHERE code = 'admin')
    `,
    [candidate.id],
  );

  const response = await request(app)
    .get(basePath)
    .set(bearer(candidate));
  expect(response.status).toBe(403);
  expect(response.body.error.code).toBe('FORBIDDEN');
});

test('a pending operating suspension blocks concurrent active Service creation', async () => {
  const provider = await createProvider(
    'Concurrent Provider',
    'Concurrent Provider Services',
  );
  const categoryResult = await getPool().query(
    "SELECT id FROM categories WHERE slug = 'electrician'",
  );
  expect(categoryResult.rowCount).toBe(1);

  const holder = await getPool().connect();
  let transactionOpen = false;
  let creationPromise;

  try {
    await holder.query('BEGIN');
    transactionOpen = true;

    const pidResult = await holder.query('SELECT pg_backend_pid() AS pid');
    const holderPid = pidResult.rows[0].pid;

    await holder.query(
      "UPDATE providers SET operational_status = 'suspended' WHERE id = $1",
      [provider.providerId],
    );

    creationPromise = request(app)
      .post('/api/v1/services')
      .set(bearer(provider))
      .send({
        categoryId: categoryResult.rows[0].id,
        title: 'Concurrent Suspension Service',
        description: 'Must not publish after suspension commits.',
        priceMinor: 5000,
        status: 'active',
      })
      .then((response) => response);

    let blockedBySuspension = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const lockState = await getPool().query(
        `
          SELECT EXISTS (
            SELECT 1
            FROM pg_stat_activity activity
            WHERE activity.datname = current_database()
              AND $1 = ANY(pg_blocking_pids(activity.pid))
          ) AS blocked
        `,
        [holderPid],
      );

      if (lockState.rows[0].blocked) {
        blockedBySuspension = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    expect(blockedBySuspension).toBe(true);

    await holder.query('COMMIT');
    transactionOpen = false;

    const creation = await creationPromise;
    expect(creation.status).toBe(409);
    expect(creation.body.error.code).toBe('PROVIDER_SUSPENDED');

    const stored = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM services WHERE provider_id = $1 AND title = $2',
      [provider.providerId, 'Concurrent Suspension Service'],
    );
    expect(stored.rows[0].count).toBe(0);
  } finally {
    if (transactionOpen) {
      await holder.query('ROLLBACK');
    }
    holder.release();
    if (creationPromise) {
      await creationPromise.catch(() => {});
    }
  }
});