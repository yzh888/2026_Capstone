const request = require('supertest');
const fs = require('fs');
const path = require('path');

const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');
const { app } = require('../src/app');
const { closePool, getPool } = require('../src/config/database');
const { absolutePathFor, UPLOAD_ROOT } = require('../src/config/storage');

jest.setTimeout(60_000);

const PASSWORD = 'a-long-enough-password';

// 1x1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function avatarDir() {
  return path.join(UPLOAD_ROOT, 'public', 'avatar');
}

function listAvatarFiles() {
  return fs.existsSync(avatarDir()) ? fs.readdirSync(avatarDir()) : [];
}

function removeFilesCreatedSince(previousFiles) {
  const previous = new Set(previousFiles);
  for (const filename of listAvatarFiles()) {
    if (previous.has(filename)) continue;
    try {
      fs.unlinkSync(path.join(avatarDir(), filename));
    } catch (_error) {
      // Best-effort test cleanup.
    }
  }
}

async function storedAvatarPath(userId) {
  const result = await getPool().query(
    'SELECT profile_image_storage_key FROM users WHERE id = $1',
    [userId],
  );
  const key = result.rows[0]?.profile_image_storage_key;
  return key ? absolutePathFor(key) : null;
}

async function registerCustomer(email) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Avatar Customer', email, password: PASSWORD });
  expect(response.status).toBe(201);
  return { userId: response.body.user.id, token: response.body.tokens.accessToken };
}

function upload(token, buffer = PNG, filename = 'me.png', contentType) {
  const call = request(app).put('/api/v1/users/me/avatar');
  if (token) call.set('Authorization', `Bearer ${token}`);
  return call.attach('file', buffer, contentType ? { filename, contentType } : filename);
}

describe('customer account avatar', () => {
  let customer;
  let otherCustomer;
  let preexistingFiles;

  beforeAll(async () => {
    preexistingFiles = listAvatarFiles();
    await installTestSchema();
    customer = await registerCustomer('user-avatar-owner@example.test');
    otherCustomer = await registerCustomer('user-avatar-other@example.test');
  });

  afterAll(async () => {
    removeFilesCreatedSince(preexistingFiles);
    await closePool();
    await dropTestSchema();
  });

  it('starts without a photo', async () => {
    const response = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${customer.token}`);

    expect(response.status).toBe(200);
    expect(response.body.user.profileImageUrl).toBeNull();
    expect(response.body.user).not.toHaveProperty('profileImageStorageKey');
  });

  it('uploads, replaces and removes the photo of a plain customer', async () => {
    const first = await upload(customer.token, PNG, 'first.png');

    expect(first.status).toBe(200);
    expect(first.body.user.id).toBe(customer.userId);
    expect(first.body.user.profileImageUrl).toMatch(/\/uploads\/avatar\/.+\.png$/);
    expect(first.body.user).not.toHaveProperty('profileImageStorageKey');

    const firstPath = await storedAvatarPath(customer.userId);
    expect(fs.existsSync(firstPath)).toBe(true);

    const firstUrl = new URL(first.body.user.profileImageUrl);
    const image = await request(app).get(firstUrl.pathname);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toMatch(/^image\/png/);

    // GET /users/me returns the same URL.
    const me = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(me.body.user.profileImageUrl).toBe(first.body.user.profileImageUrl);

    const second = await upload(customer.token, PNG, 'second.png');
    expect(second.status).toBe(200);
    expect(second.body.user.profileImageUrl).not.toBe(first.body.user.profileImageUrl);

    // The replaced file is deleted.
    expect(fs.existsSync(firstPath)).toBe(false);
    expect((await request(app).get(firstUrl.pathname)).status).toBe(404);

    const secondPath = await storedAvatarPath(customer.userId);
    expect(fs.existsSync(secondPath)).toBe(true);

    const removed = await request(app)
      .delete('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.user.profileImageUrl).toBeNull();
    expect(await storedAvatarPath(customer.userId)).toBeNull();
    expect(fs.existsSync(secondPath)).toBe(false);

    // Removing again is harmless.
    const removedAgain = await request(app)
      .delete('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(removedAgain.status).toBe(200);
  });

  it('only changes the caller own photo', async () => {
    const mine = await upload(customer.token);
    expect(mine.status).toBe(200);

    const other = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${otherCustomer.token}`);
    expect(other.body.user.profileImageUrl).toBeNull();
  });

  it('rejects an anonymous upload without leaving a file behind', async () => {
    const before = listAvatarFiles().length;
    const response = await upload(null);
    expect(response.status).toBe(401);
    expect(listAvatarFiles().length).toBe(before);
  });

  it('rejects a missing file', async () => {
    const response = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('FILE_REQUIRED');
  });

  it('rejects a file type other than JPEG, PNG or WebP', async () => {
    const before = listAvatarFiles().length;
    const response = await upload(
      customer.token,
      Buffer.from('%PDF-1.4'),
      'doc.pdf',
      'application/pdf',
    );
    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(listAvatarFiles().length).toBe(before);
  });
});
