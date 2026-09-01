const request = require('supertest');
const fs = require('fs');
const path = require('path');
const { app } = require('../src/app');
const { UPLOAD_ROOT, toPublicUrl } = require('../src/config/storage');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

describe('file upload infrastructure', () => {
  const created = [];

  afterAll(() => {
    for (const key of created) {
      const abs = path.resolve(UPLOAD_ROOT, key);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    }
  });

  it('accepts a png and returns a relative storage key', async () => {
    const res = await request(app)
      .post('/api/v1/dev/upload-test')
      .attach('file', PNG, 'test.png');

    expect(res.status).toBe(201);
    expect(res.body.storageKey).toMatch(/^public\/portfolio\/[0-9a-f-]{36}\.png$/);
    created.push(res.body.storageKey);
  });

  it('discards the client-supplied filename', async () => {
    const res = await request(app)
      .post('/api/v1/dev/upload-test')
      .attach('file', PNG, '../../evil.png');

    expect(res.status).toBe(201);
    expect(res.body.storageKey).not.toContain('evil');
    expect(res.body.storageKey).not.toContain('..');
    created.push(res.body.storageKey);
  });

  it('rejects an unsupported mime type', async () => {
    const res = await request(app)
      .post('/api/v1/dev/upload-test')
      .attach('file', Buffer.from('{}'), 'a.json');

    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('rejects a file over the size limit', async () => {
    const res = await request(app)
      .post('/api/v1/dev/upload-test')
      .attach('file', Buffer.alloc(6 * 1024 * 1024), 'big.png');

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('serves uploaded public files over the static mount', async () => {
    const key = created[0];
    const res = await request(app).get(`/uploads/${key.slice('public/'.length)}`);
    expect(res.status).toBe(200);
  });

  it('returns null public url for private keys', () => {
    expect(toPublicUrl('private/credential/x.pdf')).toBeNull();
    expect(toPublicUrl(null)).toBeNull();
    expect(toPublicUrl(undefined)).toBeNull();
  });
});

