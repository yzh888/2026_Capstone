const request = require('supertest');
const fs = require('fs');
const path = require('path');
// Schema isolation must be installed before the app is required.
const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { UPLOAD_ROOT } = require('../src/config/storage');

jest.setTimeout(60_000);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const PASSWORD = 'a-long-enough-password';
const MISSING_PROVIDER = '00000000-0000-0000-0000-000000000000';

function portfolioDir() {
  return path.join(UPLOAD_ROOT, 'public', 'portfolio');
}

function listFiles() {
  return fs.existsSync(portfolioDir()) ? fs.readdirSync(portfolioDir()) : [];
}

function countFiles() {
  return listFiles().length;
}

async function expectFileCountEventually(expected, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;

  while (countFiles() !== expected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  expect(countFiles()).toBe(expected);
}

// Only files this suite created are removed; pre-existing ones are left alone.
function removeFilesCreatedSince(before) {
  const known = new Set(before);
  for (const name of listFiles()) {
    if (known.has(name)) continue;
    try {
      fs.unlinkSync(path.join(portfolioDir(), name));
    } catch (_error) {
      // Best-effort cleanup.
    }
  }
}

async function createProviderAccount(email) {
  const registered = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Portfolio Test', email, password: PASSWORD });
  expect(registered.status).toBe(201);

  const { accessToken, refreshToken } = registered.body.tokens;

  const created = await request(app)
    .post('/api/v1/providers')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ businessName: 'Portfolio Test Co', experienceYears: 3 });
  expect(created.status).toBe(201);

  // A provider profile only lands in the token after a refresh.
  const refreshed = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
  expect(refreshed.status).toBe(200);

  return { providerId: created.body.provider.id, token: refreshed.body.tokens.accessToken };
}

describe('provider portfolio', () => {
  let providerId;
  let token;
  let preexistingFiles;

  beforeAll(async () => {
    preexistingFiles = listFiles();
    await installTestSchema();
    const account = await createProviderAccount('portfolio-actor@example.test');
    providerId = account.providerId;
    token = account.token;
  });

  afterAll(async () => {
    removeFilesCreatedSince(preexistingFiles);
    await closePool();
    await dropTestSchema();
  });

  it('uploads an item and exposes a resolved public url', async () => {
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .set('Authorization', `Bearer ${token}`)
      .field('caption', 'Kitchen rewiring')
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(201);
    expect(res.body.item.mediaUrl).toMatch(/^https?:\/\/.+\/uploads\/portfolio\/.+\.png$/);
    expect(res.body.item.originalFilename).toBe('test.png');
    expect(res.body.item.mimeType).toBe('image/png');
    expect(res.body.item.sizeBytes).toBe(PNG.length);
  });

  it('never leaks the internal storage key', async () => {
    const res = await request(app).get(`/api/v1/providers/${providerId}/portfolio`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('StorageKey');
    expect(JSON.stringify(res.body)).not.toContain('public/portfolio');
  });

  it('lists the portfolio without authentication', async () => {
    const res = await request(app).get(`/api/v1/providers/${providerId}/portfolio`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.pagination).toMatchObject({ page: 1, total: 1, totalPages: 1 });
  });

  it('hides a suspended provider portfolio and restores it without deleting items', async () => {
    const url = `/api/v1/providers/${providerId}/portfolio`;
    const before = await request(app).get(url);

    expect(before.status).toBe(200);
    expect(before.body.items).toHaveLength(1);
    const itemId = before.body.items[0].id;

    await getPool().query(
      `UPDATE providers SET operational_status = 'suspended' WHERE id = $1`,
      [providerId],
    );

    try {
      const whileSuspended = await request(app).get(url);
      expect(whileSuspended.status).toBe(404);
      expect(whileSuspended.body.error.code).toBe('PROVIDER_NOT_FOUND');

      const stored = await getPool().query(
        'SELECT id FROM provider_portfolio_items WHERE id = $1',
        [itemId],
      );
      expect(stored.rows).toHaveLength(1);
    } finally {
      await getPool().query(
        `UPDATE providers SET operational_status = 'active' WHERE id = $1`,
        [providerId],
      );
    }

    const afterRestoration = await request(app).get(url);
    expect(afterRestoration.status).toBe(200);
    expect(afterRestoration.body.items.map((item) => item.id)).toContain(itemId);
  });

  it('rejects an unauthenticated upload', async () => {
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .attach('file', PNG, 'test.png');
    expect(res.status).toBe(401);
  });

  it('rejects an unsupported file type', async () => {
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('{}'), 'a.json');
    expect(res.status).toBe(415);
  });

  it('does not leave an orphaned file when the provider is missing', async () => {
    const before = countFiles();
    const res = await request(app)
      .post(`/api/v1/providers/${MISSING_PROVIDER}/portfolio`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(404);
    expect(countFiles()).toBe(before);
  });

  it('treats empty optional form fields as absent', async () => {
    // A multipart form sends untouched inputs as '' rather than omitting them.
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .set('Authorization', `Bearer ${token}`)
      .field('caption', '')
      .field('serviceId', '')
      .field('sortOrder', '')
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(201);
    expect(res.body.item.serviceId).toBeNull();
    expect(res.body.item.sortOrder).toBe(0);

    await request(app)
      .delete(`/api/v1/providers/${providerId}/portfolio/${res.body.item.id}`)
      .set('Authorization', `Bearer ${token}`);
  });

  it('rejects a serviceId that does not belong to the provider', async () => {
    const before = countFiles();
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .set('Authorization', `Bearer ${token}`)
      .field('serviceId', MISSING_PROVIDER)
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_SERVICE');
    expect(countFiles()).toBe(before);
  });

  it('does not leave an orphan when validation rejects the request', async () => {
    // Validation runs after multer has already written the file to disk.
    const before = countFiles();
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .set('Authorization', `Bearer ${token}`)
      .field('serviceId', 'not-a-uuid')
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    await expectFileCountEventually(before);
  });

  it('does not leave an orphan when the caller is not the owner', async () => {
    const before = countFiles();
    const res = await request(app)
      .post(`/api/v1/providers/${providerId}/portfolio`)
      .set('Authorization', 'Bearer not.a.real.token')
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(401);
    expect(countFiles()).toBe(before);
  });

  it('deletes an item and removes the file from disk', async () => {
    const list = await request(app).get(`/api/v1/providers/${providerId}/portfolio`);
    const itemId = list.body.items[0].id;
    const before = countFiles();

    const res = await request(app)
      .delete(`/api/v1/providers/${providerId}/portfolio/${itemId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(204);
    expect(countFiles()).toBe(before - 1);

    const after = await request(app).get(`/api/v1/providers/${providerId}/portfolio`);
    expect(after.body.items).toHaveLength(0);
  });
});
