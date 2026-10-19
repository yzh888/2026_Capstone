const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'integration-test-access-secret-32-characters-minimum';
process.env.JWT_REFRESH_SECRET = 'integration-test-refresh-secret-different-32-minimum';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';

const testSchema = `workshop_ai_test_${process.pid}_${Date.now()}`.toLowerCase();
process.env.DB_SCHEMA = testSchema;

const { Client } = require('pg');

// Google is never contacted from the test suite. auth.service destructures
// these functions when it loads, so the mock is registered before the app is.
jest.mock('../src/services/google.service', () => ({
  buildAuthorizationUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth'),
  createState: jest.fn(() => 'test-oauth-state'),
  exchangeCodeForProfile: jest.fn(),
  verifyGoogleIdToken: jest.fn(),
}));

const googleService = require('../src/services/google.service');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');

jest.setTimeout(60_000);

const mainEmail = 'customer@example.test';
const mainPassword = 'Correct-Horse-Battery-42';

let databaseClient;
let customerAccessToken;
let customerRefreshToken;
let customerUser;
let mainProvider;
let providerActorAccessToken;
let providerActorProfile;

function getAdminDatabaseConfig() {
  const config = { ...getDatabaseConfig() };
  delete config.options;
  return config;
}

async function installTestSchema() {
  databaseClient = new Client(getAdminDatabaseConfig());
  await databaseClient.connect();
  await databaseClient.query(`CREATE SCHEMA "${testSchema}"`);
  await databaseClient.query(`SET search_path TO "${testSchema}", public`);

  const migrationDirectory = path.resolve(__dirname, '../database/migrations');
  const migrations = fs
    .readdirSync(migrationDirectory)
    .filter((filename) => /^\d{3}_[a-z0-9_]+\.sql$/.test(filename))
    .sort();

  for (const filename of migrations) {
    await databaseClient.query(
      fs.readFileSync(path.join(migrationDirectory, filename), 'utf8'),
    );
  }

  const seedSql = fs.readFileSync(
    path.resolve(__dirname, '../database/seeds/001_roles_and_categories.sql'),
    'utf8',
  );
  await databaseClient.query(seedSql);
}

async function createProviderActor() {
  const registration = await request(app).post('/api/v1/auth/register').send({
    name: 'Provider Actor',
    email: 'provider-actor@example.test',
    password: 'Provider-Actor-Password-42',
  });
  expect(registration.status).toBe(201);

  const creation = await request(app)
    .post('/api/v1/providers')
    .set('Authorization', `Bearer ${registration.body.tokens.accessToken}`)
    .send({
      businessName: 'Provider Actor Services',
      profileDescription: 'Profile used for isolated RBAC tests.',
      experienceYears: 4,
    });
  expect(creation.status).toBe(201);
  providerActorProfile = creation.body.provider;

  const refreshed = await request(app).post('/api/v1/auth/refresh').send({
    refreshToken: registration.body.tokens.refreshToken,
  });
  expect(refreshed.status).toBe(200);
  providerActorAccessToken = refreshed.body.tokens.accessToken;
  expect(refreshed.body.user.roles).toEqual(['customer', 'provider']);
}

beforeAll(async () => {
  await installTestSchema();
  await createProviderActor();
});

afterAll(async () => {
  await closePool();

  if (databaseClient) {
    await databaseClient.query('SET search_path TO public');
    await databaseClient.query(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    await databaseClient.end();
  }
});

describe('Authentication, RBAC, and account APIs', () => {
  test('1. successful customer registration', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'Main Customer',
      email: '  CUSTOMER@example.test ',
      password: mainPassword,
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({
      email: mainEmail,
      displayName: 'Main Customer',
      roles: ['customer'],
    });
    expect(response.body.tokens.accessToken).toEqual(expect.any(String));
    expect(response.body.tokens.refreshToken).toEqual(expect.any(String));
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    expect(JSON.stringify(response.body)).not.toContain('password_hash');

    customerUser = response.body.user;
    customerAccessToken = response.body.tokens.accessToken;
    customerRefreshToken = response.body.tokens.refreshToken;

    const stored = await databaseClient.query(
      `
        SELECT auth_accounts.password_hash
        FROM auth_accounts
        JOIN users ON users.id = auth_accounts.user_id
        WHERE users.email = $1 AND auth_accounts.provider = 'password'
      `,
      [mainEmail],
    );
    expect(stored.rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(stored.rows[0].password_hash).not.toBe(mainPassword);
  });

  test('2. duplicate email registration', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'Duplicate Customer',
      email: mainEmail.toUpperCase(),
      password: 'Another-Secure-Password-42',
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  test('3. invalid registration input', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      email: 'not-an-email',
      password: 'short',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('4. successful login', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      email: mainEmail.toUpperCase(),
      password: mainPassword,
    });

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(customerUser.id);
    expect(response.body.user.roles).toEqual(['customer']);
    customerAccessToken = response.body.tokens.accessToken;
    customerRefreshToken = response.body.tokens.refreshToken;
  });

  test('5. incorrect password', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      email: mainEmail,
      password: 'Incorrect-Password-42',
    });

    expect(response.status).toBe(401);
    expect(response.body.error).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    });
  });

  test('6. nonexistent login uses the same generic error', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      email: 'missing@example.test',
      password: 'Incorrect-Password-42',
    });

    expect(response.status).toBe(401);
    expect(response.body.error).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    });
  });

  test('7. protected endpoint without token', async () => {
    const response = await request(app).get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED');
  });

  test('8. protected endpoint with valid token', async () => {
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customerAccessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(customerUser.id);
  });

  test('9. malformed or invalid JWT', async () => {
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_ACCESS_TOKEN');
  });

  test('10. refresh token flow rotates the token', async () => {
    const previousRefreshToken = customerRefreshToken;
    const response = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: previousRefreshToken,
    });

    expect(response.status).toBe(200);
    expect(response.body.tokens.refreshToken).not.toBe(previousRefreshToken);
    customerAccessToken = response.body.tokens.accessToken;
    customerRefreshToken = response.body.tokens.refreshToken;

    const replay = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: previousRefreshToken,
    });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('INVALID_REFRESH_TOKEN');
  });

  test('11. logout revokes the refresh token', async () => {
    const logoutResponse = await request(app).post('/api/v1/auth/logout').send({
      refreshToken: customerRefreshToken,
    });
    expect(logoutResponse.status).toBe(200);

    const refreshResponse = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: customerRefreshToken,
    });
    expect(refreshResponse.status).toBe(401);
    expect(refreshResponse.body.error.code).toBe('INVALID_REFRESH_TOKEN');
  });

  test('12. customer accesses a customer account endpoint', async () => {
    const response = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerAccessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.user.roles).toEqual(['customer']);
  });

  test('13. customer is denied a provider-only endpoint', async () => {
    const response = await request(app)
      .patch(`/api/v1/providers/${crypto.randomUUID()}`)
      .set('Authorization', `Bearer ${customerAccessToken}`)
      .send({ businessName: 'Not Allowed' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  test('14. provider accesses a provider-only endpoint', async () => {
    const response = await request(app)
      .patch(`/api/v1/providers/${providerActorProfile.id}`)
      .set('Authorization', `Bearer ${providerActorAccessToken}`)
      .send({ profileDescription: 'Updated through provider-only RBAC.' });

    expect(response.status).toBe(200);
    expect(response.body.provider.profileDescription).toBe('Updated through provider-only RBAC.');
  });

  test('15. unauthenticated request is denied on a role-protected endpoint', async () => {
    const response = await request(app)
      .patch(`/api/v1/providers/${providerActorProfile.id}`)
      .send({ businessName: 'Anonymous Update' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED');
  });

  test('16. GET /users/me', async () => {
    const response = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerAccessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      id: customerUser.id,
      email: mainEmail,
    });
  });

  test('17. PATCH /users/me updates safe fields', async () => {
    const response = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerAccessToken}`)
      .send({ displayName: 'Updated Customer', phone: '+61 400 000 001' });

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      displayName: 'Updated Customer',
      phone: '+61 400 000 001',
    });
  });

  test('18. PATCH /users/me rejects protected fields', async () => {
    const response = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerAccessToken}`)
      .send({ roles: ['admin'], accountStatus: 'active' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('19. creates a provider profile and assigns the provider role', async () => {
    const response = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${customerAccessToken}`)
      .send({
        businessName: 'Main Customer Services',
        profileDescription: 'A new provider profile.',
        experienceYears: 6,
      });

    expect(response.status).toBe(201);
    expect(response.body.provider).toMatchObject({
      userId: customerUser.id,
      businessName: 'Main Customer Services',
      verificationStatus: 'unverified',
    });
    mainProvider = response.body.provider;

    const roleResult = await databaseClient.query(
      `
        SELECT roles.code
        FROM user_roles
        JOIN roles ON roles.id = user_roles.role_id
        WHERE user_roles.user_id = $1
        ORDER BY roles.code
      `,
      [customerUser.id],
    );
    expect(roleResult.rows.map((row) => row.code)).toEqual(['customer', 'provider']);
  });

  test('20. prevents a duplicate provider profile', async () => {
    const response = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${customerAccessToken}`)
      .send({ businessName: 'Duplicate Provider' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PROVIDER_PROFILE_EXISTS');
  });

  test('21. gets a public provider profile without identity credentials', async () => {
    const response = await request(app).get(`/api/v1/providers/${mainProvider.id}`);

    expect(response.status).toBe(200);
    expect(response.body.provider.id).toBe(mainProvider.id);
    expect(response.body.provider).not.toHaveProperty('email');
    expect(response.body.provider).not.toHaveProperty('phone');
    expect(JSON.stringify(response.body)).not.toContain('password');
  });

  test('22. updates the authenticated user own provider profile', async () => {
    const loginResponse = await request(app).post('/api/v1/auth/login').send({
      email: mainEmail,
      password: mainPassword,
    });
    expect(loginResponse.status).toBe(200);
    expect(loginResponse.body.user.roles).toEqual(['customer', 'provider']);

    const response = await request(app)
      .patch(`/api/v1/providers/${mainProvider.id}`)
      .set('Authorization', `Bearer ${loginResponse.body.tokens.accessToken}`)
      .send({ businessName: 'Updated Main Services', experienceYears: 7 });

    expect(response.status).toBe(200);
    expect(response.body.provider).toMatchObject({
      businessName: 'Updated Main Services',
      experienceYears: 7,
    });
  });

  test('23. prevents another provider from updating the profile', async () => {
    const response = await request(app)
      .patch(`/api/v1/providers/${mainProvider.id}`)
      .set('Authorization', `Bearer ${providerActorAccessToken}`)
      .send({ businessName: 'Hijacked Provider' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});

test('lists and filters public provider profiles', async () => {
  const response = await request(app)
    .get('/api/v1/providers')
    .query({
      verificationStatus: 'unverified',
      minRating: 0,
      page: 1,
      limit: 20,
    });

  expect(response.status).toBe(200);
  expect(response.body.providers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: mainProvider.id,
        verificationStatus: 'unverified',
      }),
    ]),
  );

  expect(response.body.pagination).toMatchObject({
    page: 1,
    limit: 20,
  });
});

test('rejects invalid provider list filters', async () => {
  const invalidRating = await request(app)
    .get('/api/v1/providers')
    .query({ minRating: 6 });

  expect(invalidRating.status).toBe(400);
  expect(invalidRating.body.error.code).toBe('VALIDATION_ERROR');

  const invalidStatus = await request(app)
    .get('/api/v1/providers')
    .query({ verificationStatus: 'unknown' });

  expect(invalidStatus.status).toBe(400);
  expect(invalidStatus.body.error.code).toBe('VALIDATION_ERROR');
});

test('protects the current-provider endpoint', async () => {
  const unauthenticated = await request(app)
    .get('/api/v1/providers/me');

  expect(unauthenticated.status).toBe(401);
  expect(unauthenticated.body.error.code).toBe(
    'AUTHENTICATION_REQUIRED',
  );

  // The customerAccessToken is an old token issued before the creation of the Provider.
  // Therefore, it does not have the provider role.
  const staleTokenResponse = await request(app)
    .get('/api/v1/providers/me')
    .set('Authorization', `Bearer ${customerAccessToken}`);

  expect(staleTokenResponse.status).toBe(403);
  expect(staleTokenResponse.body.error.code).toBe('FORBIDDEN');
});

test('gets the current provider without supplying a provider ID', async () => {
  const loginResponse = await request(app)
    .post('/api/v1/auth/login')
    .send({
      email: mainEmail,
      password: mainPassword,
    });

  expect(loginResponse.status).toBe(200);
  expect(loginResponse.body.user.roles).toContain('provider');

  const response = await request(app)
    .get('/api/v1/providers/me')
    .set(
      'Authorization',
      `Bearer ${loginResponse.body.tokens.accessToken}`,
    );

  expect(response.status).toBe(200);
  expect(response.body.provider).toMatchObject({
    id: mainProvider.id,
    userId: customerUser.id,
  });
});

test('updates the current provider without supplying a provider ID', async () => {
  const loginResponse = await request(app)
    .post('/api/v1/auth/login')
    .send({
      email: mainEmail,
      password: mainPassword,
    });

  expect(loginResponse.status).toBe(200);

  const accessToken = loginResponse.body.tokens.accessToken;

  const updateResponse = await request(app)
    .patch('/api/v1/providers/me')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({
      businessName: 'Updated Through Current Provider',
      experienceYears: 8,
    });

  expect(updateResponse.status).toBe(200);
  expect(updateResponse.body.provider).toMatchObject({
    id: mainProvider.id,
    businessName: 'Updated Through Current Provider',
    experienceYears: 8,
  });

  const getResponse = await request(app)
    .get('/api/v1/providers/me')
    .set('Authorization', `Bearer ${accessToken}`);

  expect(getResponse.status).toBe(200);
  expect(getResponse.body.provider.businessName).toBe(
    'Updated Through Current Provider',
  );
});

describe('Google sign-in role handling', () => {
  // The validator requires at least 100 characters. The value itself is never
  // parsed, because the verification step is mocked.
  const idToken = 'g'.repeat(120);

  const googleCustomer = {
    providerUserId: 'google-sub-new-customer',
    email: 'google-customer@example.test',
    displayName: 'Google Customer',
  };

  const googleLinkedProvider = {
    providerUserId: 'google-sub-existing-provider',
    email: 'google-provider@example.test',
    displayName: 'Google Provider',
  };

  let googleCustomerTokens;

  function signInWithGoogle(profile) {
    googleService.verifyGoogleIdToken.mockResolvedValueOnce(profile);
    return request(app).post('/api/v1/auth/google/mobile').send({ idToken });
  }

  test('a new Google user receives only the customer role and isNewUser true', async () => {
    const response = await signInWithGoogle(googleCustomer);

    expect(response.status).toBe(200);
    expect(response.body.isNewUser).toBe(true);
    expect(response.body.user).toMatchObject({
      email: googleCustomer.email,
      displayName: googleCustomer.displayName,
      roles: ['customer'],
    });

    googleCustomerTokens = response.body.tokens;

    const accounts = await databaseClient.query(
      `
        SELECT auth_accounts.provider, auth_accounts.provider_user_id
        FROM auth_accounts
        JOIN users ON users.id = auth_accounts.user_id
        WHERE users.email = $1
      `,
      [googleCustomer.email],
    );
    expect(accounts.rows).toHaveLength(1);
    expect(accounts.rows[0].provider).toBe('google');
    expect(accounts.rows[0].provider_user_id).toBe(googleCustomer.providerUserId);
  });

  test('signing in again with the same Google account returns isNewUser false', async () => {
    const response = await signInWithGoogle(googleCustomer);

    expect(response.status).toBe(200);
    expect(response.body.isNewUser).toBe(false);
    expect(response.body.user.roles).toEqual(['customer']);
  });

  test('the Google request body refuses a role or admin field', async () => {
    const response = await request(app)
      .post('/api/v1/auth/google/mobile')
      .send({ idToken, role: 'admin' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('an existing password provider keeps the provider role when Google is linked', async () => {
    const registration = await request(app).post('/api/v1/auth/register').send({
      name: 'Google Provider',
      email: googleLinkedProvider.email,
      password: 'Google-Provider-Password-42',
    });
    expect(registration.status).toBe(201);

    const creation = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${registration.body.tokens.accessToken}`)
      .send({ businessName: 'Google Provider Services' });
    expect(creation.status).toBe(201);

    const response = await signInWithGoogle(googleLinkedProvider);

    expect(response.status).toBe(200);
    expect(response.body.isNewUser).toBe(false);
    expect(response.body.user.id).toBe(registration.body.user.id);
    expect(response.body.user.roles).toEqual(['customer', 'provider']);

    // The role must also be present in the issued access token, not only in the body.
    const providerOnly = await request(app)
      .get('/api/v1/providers/me')
      .set('Authorization', `Bearer ${response.body.tokens.accessToken}`);
    expect(providerOnly.status).toBe(200);

    // Google was linked to the existing user instead of creating a second one.
    const accounts = await databaseClient.query(
      `
        SELECT auth_accounts.provider
        FROM auth_accounts
        JOIN users ON users.id = auth_accounts.user_id
        WHERE users.email = $1
        ORDER BY auth_accounts.provider
      `,
      [googleLinkedProvider.email],
    );
    expect(accounts.rows.map((row) => row.provider)).toEqual(['google', 'password']);
  });

  test('an existing Google-linked provider keeps the provider role', async () => {
    const response = await signInWithGoogle(googleLinkedProvider);

    expect(response.status).toBe(200);
    expect(response.body.isNewUser).toBe(false);
    expect(response.body.user.roles).toEqual(['customer', 'provider']);
  });

  test('a Google customer becomes a provider through POST /providers and a refresh', async () => {
    // The access token from Google sign-in was signed before the role existed.
    const beforeOnboarding = await request(app)
      .get('/api/v1/providers/me')
      .set('Authorization', `Bearer ${googleCustomerTokens.accessToken}`);
    expect(beforeOnboarding.status).toBe(403);

    const creation = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${googleCustomerTokens.accessToken}`)
      .send({ businessName: 'Google Customer Services' });
    expect(creation.status).toBe(201);

    const refreshed = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: googleCustomerTokens.refreshToken,
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.user.roles).toEqual(['customer', 'provider']);
    googleCustomerTokens = refreshed.body.tokens;

    const afterOnboarding = await request(app)
      .get('/api/v1/providers/me')
      .set('Authorization', `Bearer ${googleCustomerTokens.accessToken}`);
    expect(afterOnboarding.status).toBe(200);
    expect(afterOnboarding.body.provider.businessName).toBe('Google Customer Services');
  });

  test('duplicate provider onboarding is rejected', async () => {
    const response = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${googleCustomerTokens.accessToken}`)
      .send({ businessName: 'Duplicate Google Provider' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PROVIDER_PROFILE_EXISTS');
  });
});

describe('administrator permissions use current database state', () => {
  let candidateNumber = 0;

  async function registerCandidate() {
    candidateNumber += 1;

    const response = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Admin Auth Candidate',
        email: `admin-auth-candidate-${candidateNumber}@example.test`,
        password: 'Admin-Auth-Candidate-Password-42',
      });

    expect(response.status).toBe(201);

    return {
      userId: response.body.user.id,
      accessToken: response.body.tokens.accessToken,
      refreshToken: response.body.tokens.refreshToken,
    };
  }

  async function grantAdminRole(userId) {
    await databaseClient.query(
      `
        INSERT INTO user_roles (user_id, role_id)
        SELECT $1, id
        FROM roles
        WHERE code = 'admin'
        ON CONFLICT (user_id, role_id) DO NOTHING
      `,
      [userId],
    );
  }

  async function refreshCandidate(candidate) {
    const response = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: candidate.refreshToken });

    expect(response.status).toBe(200);

    return {
      ...candidate,
      accessToken: response.body.tokens.accessToken,
      refreshToken: response.body.tokens.refreshToken,
      roles: response.body.user.roles,
    };
  }

  async function createAdminCandidate() {
    const candidate = await registerCandidate();
    await grantAdminRole(candidate.userId);

    const admin = await refreshCandidate(candidate);
    expect(admin.roles).toContain('admin');

    return admin;
  }

  function asBearer(accessToken) {
    return { Authorization: `Bearer ${accessToken}` };
  }

  test('anonymous, customer and provider cannot list verification applications', async () => {
    const customer = await registerCandidate();

    const anonymous = await request(app)
      .get('/api/v1/admin/provider-verifications');

    const customerResponse = await request(app)
      .get('/api/v1/admin/provider-verifications')
      .set(asBearer(customer.accessToken));

    const providerResponse = await request(app)
      .get('/api/v1/admin/provider-verifications')
      .set(asBearer(providerActorAccessToken));

    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('AUTHENTICATION_REQUIRED');

    for (const response of [customerResponse, providerResponse]) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
  });

  test('a newly granted admin role requires a refreshed token', async () => {
    const candidate = await registerCandidate();

    await grantAdminRole(candidate.userId);

    const oldTokenResponse = await request(app)
      .get('/api/v1/admin/provider-verifications')
      .set(asBearer(candidate.accessToken));

    expect(oldTokenResponse.status).toBe(403);
    expect(oldTokenResponse.body.error.code).toBe('FORBIDDEN');

    const admin = await refreshCandidate(candidate);
    expect(admin.roles).toContain('admin');

    const newTokenResponse = await request(app)
      .get('/api/v1/admin/provider-verifications')
      .set(asBearer(admin.accessToken));

    expect(newTokenResponse.status).toBe(200);
    expect(newTokenResponse.body.submissions).toEqual([]);
  });

  test('revoking admin blocks the old token across administrator entry points', async () => {
    const admin = await createAdminCandidate();

    const beforeRevocation = await request(app)
      .get('/api/v1/services')
      .query({ status: 'draft' })
      .set(asBearer(admin.accessToken));

    expect(beforeRevocation.status).toBe(200);

    await databaseClient.query(
      `
        DELETE FROM user_roles
        WHERE user_id = $1
          AND role_id = (
            SELECT id
            FROM roles
            WHERE code = 'admin'
          )
      `,
      [admin.userId],
    );

    const responses = await Promise.all([
      request(app)
        .get('/api/v1/admin/provider-verifications')
        .set(asBearer(admin.accessToken)),

      request(app)
        .get('/api/v1/review-analyses/reviews/not-a-uuid')
        .set(asBearer(admin.accessToken)),

      request(app)
        .get('/api/v1/services')
        .query({ status: 'draft' })
        .set(asBearer(admin.accessToken)),

      request(app)
        .patch(
          '/api/v1/locations/00000000-0000-4000-8000-000000000001',
        )
        .set(asBearer(admin.accessToken))
        .send({ city: 'Sydney' }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }

    const refreshed = await refreshCandidate(admin);
    expect(refreshed.roles).not.toContain('admin');
  });

  test('suspending admin blocks the old token and refresh token', async () => {
    const admin = await createAdminCandidate();

    await databaseClient.query(
      `
        UPDATE users
        SET account_status = 'suspended'
        WHERE id = $1
      `,
      [admin.userId],
    );

    const verificationResponse = await request(app)
      .get('/api/v1/admin/provider-verifications')
      .set(asBearer(admin.accessToken));

    const analysisResponse = await request(app)
      .get('/api/v1/review-analyses/reviews/not-a-uuid')
      .set(asBearer(admin.accessToken));

    for (const response of [
      verificationResponse,
      analysisResponse,
    ]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('ACCOUNT_NOT_AVAILABLE');
    }

    const refreshResponse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: admin.refreshToken });

    expect(refreshResponse.status).toBe(401);
    expect(refreshResponse.body.error.code).toBe('INVALID_REFRESH_TOKEN');
  });
});
