const request = require('supertest');
const fs = require('fs');
const path = require('path');

const {
  dropTestSchema,
  installTestSchema,
} = require('./helpers/test-schema');

const { app } = require('../src/app');
const {
  closePool,
  getPool,
} = require('../src/config/database');
const {
  absolutePathFor,
  UPLOAD_ROOT,
} = require('../src/config/storage');

jest.setTimeout(60_000);

const PASSWORD = 'a-long-enough-password';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function avatarDir() {
  return path.join(UPLOAD_ROOT, 'public', 'avatar');
}

function listAvatarFiles() {
  return fs.existsSync(avatarDir())
    ? fs.readdirSync(avatarDir())
    : [];
}

function sortedAvatarFiles() {
  return [...listAvatarFiles()].sort();
}

async function getCurrentAvatarPath(providerId) {
  const result = await getPool().query(
    `
      SELECT profile_image_storage_key
      FROM providers
      WHERE id = $1
    `,
    [providerId],
  );

  const storageKey =
    result.rows[0]?.profile_image_storage_key;

  return storageKey
    ? absolutePathFor(storageKey)
    : null;
}

function removeFilesCreatedSince(previousFiles) {
  const previous = new Set(previousFiles);

  for (const filename of listAvatarFiles()) {
    if (previous.has(filename)) {
      continue;
    }

    try {
      fs.unlinkSync(path.join(avatarDir(), filename));
    } catch (_error) {
      // Best-effort test cleanup.
    }
  }
}

async function createProviderAccount(email, businessName) {
  const registered = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: 'Avatar Test User',
      email,
      password: PASSWORD,
    });

  expect(registered.status).toBe(201);

  const created = await request(app)
    .post('/api/v1/providers')
    .set(
      'Authorization',
      `Bearer ${registered.body.tokens.accessToken}`,
    )
    .send({
      businessName,
      experienceYears: 3,
    });

  expect(created.status).toBe(201);

  const refreshed = await request(app)
    .post('/api/v1/auth/refresh')
    .send({
      refreshToken: registered.body.tokens.refreshToken,
    });

  expect(refreshed.status).toBe(200);

  return {
    providerId: created.body.provider.id,
    token: refreshed.body.tokens.accessToken,
  };
}

describe('provider avatar', () => {
  let providerId;
  let ownerToken;
  let otherProviderToken;
  let preexistingFiles;

  beforeAll(async () => {
    preexistingFiles = listAvatarFiles();

    await installTestSchema();

    const owner = await createProviderAccount(
      'avatar-owner@example.test',
      'Avatar Owner Co',
    );

    const other = await createProviderAccount(
      'avatar-other@example.test',
      'Other Provider Co',
    );

    providerId = owner.providerId;
    ownerToken = owner.token;
    otherProviderToken = other.token;
  });

  afterAll(async () => {
    removeFilesCreatedSince(preexistingFiles);
    await closePool();
    await dropTestSchema();
  });

  it('uploads, replaces and deletes an avatar', async () => {
    const firstUpload = await request(app)
      .put(`/api/v1/providers/${providerId}/avatar`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', PNG, 'first-avatar.png');

    expect(firstUpload.status).toBe(200);
    expect(firstUpload.body.provider.profileImageUrl)
      .toMatch(/\/uploads\/avatar\/.+\.png$/);

    expect(firstUpload.body.provider)
      .not.toHaveProperty('profileImageStorageKey');

    const firstAvatarPath = await getCurrentAvatarPath(providerId);
    expect(firstAvatarPath).not.toBeNull();
    expect(fs.existsSync(firstAvatarPath)).toBe(true);

    const firstUrl = new URL(
      firstUpload.body.provider.profileImageUrl,
    );

    const publicImage = await request(app).get(firstUrl.pathname);

    expect(publicImage.status).toBe(200);
    expect(publicImage.headers['content-type']).toMatch(/^image\/png/);

    const secondUpload = await request(app)
      .put(`/api/v1/providers/${providerId}/avatar`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', PNG, 'second-avatar.png');

    expect(secondUpload.status).toBe(200);
    expect(secondUpload.body.provider.profileImageUrl)
      .not.toBe(firstUpload.body.provider.profileImageUrl);

    // Replacing the avatar must remove the old file.
    const oldImage = await request(app).get(firstUrl.pathname);
    expect(oldImage.status).toBe(404);

    const secondUrl = new URL(
      secondUpload.body.provider.profileImageUrl,
    );

    const secondAvatarPath = await getCurrentAvatarPath(providerId);

    expect(secondAvatarPath).not.toBeNull();
    expect(secondAvatarPath).not.toBe(firstAvatarPath);

    expect(fs.existsSync(firstAvatarPath)).toBe(false);
    expect(fs.existsSync(secondAvatarPath)).toBe(true);

    const deleted = await request(app)
      .delete(`/api/v1/providers/${providerId}/avatar`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(deleted.status).toBe(200);
    expect(deleted.body.provider.profileImageUrl).toBeNull();
    expect(await getCurrentAvatarPath(providerId)).toBeNull();
    expect(fs.existsSync(secondAvatarPath)).toBe(false);

    const deletedImage = await request(app).get(secondUrl.pathname);
    expect(deletedImage.status).toBe(404);
  });

  it('removes the uploaded file when provider id validation fails', async () => {
    const before = sortedAvatarFiles();

    const response = await request(app)
      .put('/api/v1/providers/not-a-uuid/avatar')
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach(
        'file',
        PNG,
        'invalid-provider-avatar.png',
      );

    expect(response.status).toBe(400);
    expect(response.body.error.code)
      .toBe('VALIDATION_ERROR');
    expect(sortedAvatarFiles()).toEqual(before);
  });

  it('rejects an unauthenticated upload', async () => {
    const response = await request(app)
      .put(`/api/v1/providers/${providerId}/avatar`)
      .attach('file', PNG, 'avatar.png');

    expect(response.status).toBe(401);
    expect(response.body.error.code)
      .toBe('AUTHENTICATION_REQUIRED');
  });

  it('rejects another provider and removes the temporary file', async () => {
    const before = sortedAvatarFiles();

    const response = await request(app)
      .put(`/api/v1/providers/${providerId}/avatar`)
      .set('Authorization', `Bearer ${otherProviderToken}`)
      .attach('file', PNG, 'unauthorised-avatar.png');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(sortedAvatarFiles()).toEqual(before);
  });

  it('requires an avatar file', async () => {
    const response = await request(app)
      .put(`/api/v1/providers/${providerId}/avatar`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('FILE_REQUIRED');
  });

  it('rejects unsupported avatar file types without storing a file', async () => {
    const before = sortedAvatarFiles();

    const response = await request(app)
      .put(`/api/v1/providers/${providerId}/avatar`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('%PDF-1.4'), 'avatar.pdf');

    expect(response.status).toBe(415);
    expect(response.body.error.code)
      .toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(sortedAvatarFiles()).toEqual(before);
  });
});
