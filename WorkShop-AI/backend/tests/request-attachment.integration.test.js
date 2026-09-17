const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// A temporary upload root, set before src/config/storage is loaded, so nothing
// this suite writes can land in the repository's uploads directory.
const uploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-attachments-'));
const previousUploadRoot = process.env.UPLOAD_ROOT;
process.env.UPLOAD_ROOT = uploadRoot;

const request = require('supertest');
const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const { UPLOAD_ROOT } = require('../src/config/storage');
const attachmentRepository = require('../src/repositories/request-attachment.repository');

jest.setTimeout(60_000);

// A real 16x16 H.264 clip produced with ffmpeg, so at least one video test uses
// a genuine container rather than a hand-written header.
const REAL_CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-clip.mp4'));

// superagent will not buffer an unknown binary body on its own.
function binaryParser(response, callback) {
  response.setEncoding('binary');
  let data = '';
  response.on('data', (chunk) => { data += chunk; });
  response.on('end', () => callback(null, Buffer.from(data, 'binary')));
}

function sleep(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x20)]);
// "....ftypisom" — the smallest thing that looks like an MP4 container.
const MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.alloc(64, 0x00),
]);
// A PNG body sent while claiming to be a JPEG.
const MISLABELLED = PNG;

let db;
let category;
let location;
const actors = {};

function authorization(actor) {
  return { Authorization: `Bearer ${actor.accessToken}` };
}

async function registerActor(key, name) {
  const password = `${name.replace(/\s+/g, '-')}-Password-42`;
  const response = await request(app).post('/api/v1/auth/register').send({
    name,
    email: `${key.toLowerCase()}@attachments.test`,
    password,
  });
  expect(response.status).toBe(201);
  actors[key] = {
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    password,
    user: response.body.user,
  };
}

async function makeProvider(key, businessName) {
  const created = await request(app)
    .post('/api/v1/providers')
    .set(authorization(actors[key]))
    .send({ businessName });
  expect(created.status).toBe(201);

  const refreshed = await request(app).post('/api/v1/auth/refresh').send({
    refreshToken: actors[key].refreshToken,
  });
  expect(refreshed.status).toBe(200);
  actors[key].accessToken = refreshed.body.tokens.accessToken;
  actors[key].provider = created.body.provider;
}

async function createRequest(overrides = {}) {
  const response = await request(app)
    .post('/api/v1/service-requests')
    .set(authorization(actors.customer))
    .send({
      rawQuery: 'Bathroom tap is dripping.',
      categoryId: category.id,
      locationId: location.id,
      providerId: actors.recipient.provider.id,
      currency: 'AUD',
      ...overrides,
    });
  expect(response.status).toBe(201);
  return response.body.serviceRequest;
}

async function insertLegacyRequest() {
  const result = await db.query(
    `
      INSERT INTO service_requests (customer_id, category_id, location_id, raw_query, status)
      VALUES ($1, $2, $3, 'Legacy request with photos', 'open')
      RETURNING id
    `,
    [actors.customer.user.id, category.id, location.id],
  );
  return result.rows[0].id;
}

function upload(requestId, actorKey, buffer, filename) {
  return request(app)
    .post(`/api/v1/service-requests/${requestId}/attachments`)
    .set(authorization(actors[actorKey]))
    .attach('file', buffer, filename);
}

function storedFileCount() {
  const dir = path.join(UPLOAD_ROOT, 'private', 'request-attachment');
  return fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
}

// Failed uploads are unlinked from the response 'finish' handler, which can run
// just after supertest resolves, so cleanup is polled rather than asserted on
// the very next tick.
async function settledFileCount(expected, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (storedFileCount() !== expected && Date.now() < deadline) {
    await sleep(25);
  }
  return storedFileCount();
}

beforeAll(async () => {
  await installTestSchema();
  db = new Client(getDatabaseConfig());
  await db.connect();

  category = (await db.query(`SELECT id FROM categories WHERE slug = 'plumbing'`)).rows[0];
  location = (
    await db.query(
      `INSERT INTO locations (country_code, city) VALUES ('AU', 'Sydney') RETURNING id`,
    )
  ).rows[0];

  await registerActor('customer', 'Attachment Customer');
  await registerActor('otherCustomer', 'Other Attachment Customer');
  await registerActor('recipient', 'Attachment Recipient');
  await registerActor('outsider', 'Attachment Outsider');
  await registerActor('admin', 'Attachment Admin');

  await makeProvider('recipient', 'Recipient Attachments');
  await makeProvider('outsider', 'Outsider Attachments');

  const adminRole = await db.query(`SELECT id FROM roles WHERE code = 'admin'`);
  await db.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
    actors.admin.user.id,
    adminRole.rows[0].id,
  ]);
  const adminLogin = await request(app).post('/api/v1/auth/login').send({
    email: actors.admin.user.email,
    password: actors.admin.password,
  });
  expect(adminLogin.status).toBe(200);
  actors.admin.accessToken = adminLogin.body.tokens.accessToken;
});

afterAll(async () => {
  await closePool();
  if (db) await db.end();
  await dropTestSchema();
  fs.rmSync(uploadRoot, { force: true, recursive: true });

  // process.env is shared with the suites that run after this one, so the
  // temporary upload root must not outlive this file.
  if (previousUploadRoot === undefined) {
    delete process.env.UPLOAD_ROOT;
  } else {
    process.env.UPLOAD_ROOT = previousUploadRoot;
  }
});

describe('uploading request attachments', () => {
  test('the owner uploads a photo and gets metadata without any storage key', async () => {
    const serviceRequest = await createRequest();
    const response = await upload(serviceRequest.id, 'customer', PNG, 'kitchen.png');

    expect(response.status).toBe(201);
    expect(response.body.attachment).toMatchObject({
      serviceRequestId: serviceRequest.id,
      originalFilename: 'kitchen.png',
      mimeType: 'image/png',
    });
    expect(response.body.attachment.sizeBytes).toBeGreaterThan(0);
    expect(response.body.attachment.downloadPath).toBe(
      `/api/v1/service-requests/${serviceRequest.id}/attachments/${response.body.attachment.id}/file`,
    );
    expect(JSON.stringify(response.body)).not.toContain('storageKey');
    expect(JSON.stringify(response.body)).not.toContain('private/');
  });

  test('a short mp4 clip is accepted and stored with an .mp4 key', async () => {
    const serviceRequest = await createRequest();
    const response = await upload(serviceRequest.id, 'customer', MP4, 'clip.mp4');

    expect(response.status).toBe(201);
    expect(response.body.attachment.mimeType).toBe('video/mp4');

    const stored = await db.query(
      'SELECT storage_key FROM service_request_attachments WHERE id = $1',
      [response.body.attachment.id],
    );
    expect(stored.rows[0].storage_key).toMatch(
      /^private\/request-attachment\/[0-9a-f-]{36}\.mp4$/,
    );
  });

  test('files are written under the private tree, never the public one', async () => {
    const serviceRequest = await createRequest();
    const created = await upload(serviceRequest.id, 'customer', JPEG, 'photo.jpg');
    expect(created.status).toBe(201);

    const stored = await db.query(
      'SELECT storage_key FROM service_request_attachments WHERE id = $1',
      [created.body.attachment.id],
    );
    const key = stored.rows[0].storage_key;
    expect(key.startsWith('private/')).toBe(true);
    expect(fs.existsSync(path.join(UPLOAD_ROOT, key))).toBe(true);

    // The static mount only serves the public tree.
    const served = await request(app).get(`/uploads/${key.slice('private/'.length)}`);
    expect(served.status).toBe(404);
  });

  test('an unsupported type is rejected and nothing is kept on disk', async () => {
    const serviceRequest = await createRequest();
    const before = storedFileCount();

    const response = await upload(serviceRequest.id, 'customer', Buffer.from('{}'), 'notes.json');

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(await settledFileCount(before)).toBe(before);
  });

  test('a file whose contents do not match its type is rejected and cleaned up', async () => {
    const serviceRequest = await createRequest();
    const before = storedFileCount();

    const response = await upload(serviceRequest.id, 'customer', MISLABELLED, 'fake.jpg');

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(await settledFileCount(before)).toBe(before);

    const rows = await db.query(
      'SELECT COUNT(*)::int AS count FROM service_request_attachments WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    expect(rows.rows[0].count).toBe(0);
  });

  test('a file over the size limit is rejected', async () => {
    const serviceRequest = await createRequest();
    const response = await upload(
      serviceRequest.id,
      'customer',
      Buffer.alloc(6 * 1024 * 1024),
      'huge.png',
    );

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('FILE_TOO_LARGE');
  });

  test('the per-request limit holds, including under concurrent uploads', async () => {
    const serviceRequest = await createRequest();

    for (let index = 0; index < 9; index += 1) {
      const response = await upload(serviceRequest.id, 'customer', PNG, `photo-${index}.png`);
      expect(response.status).toBe(201);
    }

    // Two uploads race for the tenth and last slot.
    const [a, b] = await Promise.all([
      upload(serviceRequest.id, 'customer', PNG, 'race-a.png'),
      upload(serviceRequest.id, 'customer', PNG, 'race-b.png'),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect([a.body.error?.code, b.body.error?.code]).toContain('TOO_MANY_ATTACHMENTS');

    const eleventh = await upload(serviceRequest.id, 'customer', PNG, 'eleventh.png');
    expect(eleventh.status).toBe(409);
    expect(eleventh.body.error.code).toBe('TOO_MANY_ATTACHMENTS');

    const rows = await db.query(
      'SELECT COUNT(*)::int AS count FROM service_request_attachments WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    expect(rows.rows[0].count).toBe(10);
  });
});

describe('attachment access control', () => {
  let serviceRequest;
  let attachment;

  beforeAll(async () => {
    serviceRequest = await createRequest();
    const created = await upload(serviceRequest.id, 'customer', PNG, 'leak.png');
    expect(created.status).toBe(201);
    attachment = created.body.attachment;
  });

  test('the owner lists and downloads their own attachment', async () => {
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
    expect(list.body.attachments.map((item) => item.id)).toContain(attachment.id);

    const file = await request(app)
      .get(attachment.downloadPath)
      .set(authorization(actors.customer));
    expect(file.status).toBe(200);
    expect(file.headers['cache-control']).toContain('no-store');
  });

  test('the addressed provider may list and download but not upload or delete', async () => {
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.recipient));
    expect(list.status).toBe(200);
    expect(list.body.attachments).toHaveLength(1);

    const file = await request(app)
      .get(attachment.downloadPath)
      .set(authorization(actors.recipient));
    expect(file.status).toBe(200);

    const uploaded = await upload(serviceRequest.id, 'recipient', PNG, 'provider.png');
    expect(uploaded.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${attachment.id}`)
      .set(authorization(actors.recipient));
    expect(deleted.status).toBe(403);
  });

  test('an admin may list and download', async () => {
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.admin));
    expect(list.status).toBe(200);

    const file = await request(app).get(attachment.downloadPath).set(authorization(actors.admin));
    expect(file.status).toBe(200);
  });

  test('an unrelated provider sees nothing', async () => {
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.outsider));
    expect(list.status).toBe(404);

    const file = await request(app)
      .get(attachment.downloadPath)
      .set(authorization(actors.outsider));
    expect(file.status).toBe(404);
  });

  test('an unrelated customer is refused', async () => {
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.otherCustomer));
    expect(list.status).toBe(403);

    const file = await request(app)
      .get(attachment.downloadPath)
      .set(authorization(actors.otherCustomer));
    expect(file.status).toBe(403);
  });

  test('an anonymous caller is refused', async () => {
    const list = await request(app).get(
      `/api/v1/service-requests/${serviceRequest.id}/attachments`,
    );
    expect(list.status).toBe(401);

    const file = await request(app).get(attachment.downloadPath);
    expect(file.status).toBe(401);
  });

  test('a legacy request without a provider gives no provider any access', async () => {
    const legacyId = await insertLegacyRequest();
    const created = await upload(legacyId, 'customer', PNG, 'legacy.png');
    expect(created.status).toBe(201);

    // The request itself stays readable by any provider under the Stage 1 rule.
    const readable = await request(app)
      .get(`/api/v1/service-requests/${legacyId}`)
      .set(authorization(actors.outsider));
    expect(readable.status).toBe(200);

    // Its attachments are not.
    const list = await request(app)
      .get(`/api/v1/service-requests/${legacyId}/attachments`)
      .set(authorization(actors.outsider));
    expect(list.status).toBe(404);

    const file = await request(app)
      .get(created.body.attachment.downloadPath)
      .set(authorization(actors.recipient));
    expect(file.status).toBe(404);

    const owner = await request(app)
      .get(`/api/v1/service-requests/${legacyId}/attachments`)
      .set(authorization(actors.customer));
    expect(owner.status).toBe(200);
  });

  test('an attachment id from another request is not found', async () => {
    const otherRequest = await createRequest();
    const created = await upload(otherRequest.id, 'customer', PNG, 'elsewhere.png');
    expect(created.status).toBe(201);

    const mismatched = await request(app)
      .get(
        `/api/v1/service-requests/${serviceRequest.id}/attachments/${created.body.attachment.id}/file`,
      )
      .set(authorization(actors.customer));

    expect(mismatched.status).toBe(404);
    expect(mismatched.body.error.code).toBe('ATTACHMENT_NOT_FOUND');
  });

  test('an unknown request id is not found', async () => {
    const response = await request(app)
      .get(`/api/v1/service-requests/${crypto.randomUUID()}/attachments`)
      .set(authorization(actors.customer));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('SERVICE_REQUEST_NOT_FOUND');
  });
});

describe('attachment status restrictions', () => {
  test('attachments become read-only once the request leaves the editable statuses', async () => {
    const serviceRequest = await createRequest();
    const created = await upload(serviceRequest.id, 'customer', PNG, 'before.png');
    expect(created.status).toBe(201);

    const cancelled = await request(app)
      .patch(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'cancelled' });
    expect(cancelled.status).toBe(200);

    const uploaded = await upload(serviceRequest.id, 'customer', PNG, 'after.png');
    expect(uploaded.status).toBe(409);
    expect(uploaded.body.error.code).toBe('REQUEST_NOT_EDITABLE');

    const deleted = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${created.body.attachment.id}`)
      .set(authorization(actors.customer));
    expect(deleted.status).toBe(409);

    // Reading still works after the request is closed.
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
    expect(list.body.attachments).toHaveLength(1);
  });

  test('a rejected upload on a locked request leaves no file behind', async () => {
    const serviceRequest = await createRequest();
    const cancelled = await request(app)
      .patch(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ status: 'cancelled' });
    expect(cancelled.status).toBe(200);

    const before = storedFileCount();
    const uploaded = await upload(serviceRequest.id, 'customer', PNG, 'blocked.png');

    expect(uploaded.status).toBe(409);
    expect(await settledFileCount(before)).toBe(before);
  });
});

describe('deleting attachments', () => {
  test('deleting removes only that attachment and its own file', async () => {
    const serviceRequest = await createRequest();
    const first = await upload(serviceRequest.id, 'customer', PNG, 'one.png');
    const second = await upload(serviceRequest.id, 'customer', JPEG, 'two.jpg');
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const keys = await db.query(
      'SELECT id, storage_key FROM service_request_attachments WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    const keyById = new Map(keys.rows.map((row) => [row.id, row.storage_key]));

    const response = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${first.body.attachment.id}`)
      .set(authorization(actors.customer));
    expect(response.status).toBe(204);

    expect(fs.existsSync(path.join(UPLOAD_ROOT, keyById.get(first.body.attachment.id)))).toBe(false);
    expect(fs.existsSync(path.join(UPLOAD_ROOT, keyById.get(second.body.attachment.id)))).toBe(true);

    const remaining = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.customer));
    expect(remaining.body.attachments.map((item) => item.id)).toEqual([
      second.body.attachment.id,
    ]);
  });

  test('deleting the same attachment twice is not found the second time', async () => {
    const serviceRequest = await createRequest();
    const created = await upload(serviceRequest.id, 'customer', PNG, 'once.png');
    expect(created.status).toBe(201);

    const first = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${created.body.attachment.id}`)
      .set(authorization(actors.customer));
    expect(first.status).toBe(204);

    const second = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${created.body.attachment.id}`)
      .set(authorization(actors.customer));
    expect(second.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Stage 2 refinements: editable states, transactional delete, upload authorization.
// ---------------------------------------------------------------------------

let bookingDay = 4;

async function quoteAndAccept(serviceRequest) {
  const quoted = await request(app)
    .post(`/api/v1/service-requests/${serviceRequest.id}/quotes`)
    .set(authorization(actors.recipient))
    .send({ amountMinor: 12000, currency: 'AUD' });
  expect(quoted.status).toBe(201);

  const accepted = await request(app)
    .patch(`/api/v1/quotes/${quoted.body.quote.id}`)
    .set(authorization(actors.customer))
    .send({ status: 'accepted' });
  expect(accepted.status).toBe(200);

  return accepted.body.quote;
}

// Builds a request that has genuinely reached the given status by driving the
// real quote and booking endpoints, not by writing the column directly.
async function requestInStatus(status) {
  if (status === 'draft') return createRequest({ status: 'draft' });

  const serviceRequest = await createRequest();
  if (status === 'open') return serviceRequest;

  if (status === 'cancelled' || status === 'closed') {
    const patched = await request(app)
      .patch(`/api/v1/service-requests/${serviceRequest.id}`)
      .set(authorization(actors.customer))
      .send({ status });
    expect(patched.status).toBe(200);
    return patched.body.serviceRequest;
  }

  const quoted = await request(app)
    .post(`/api/v1/service-requests/${serviceRequest.id}/quotes`)
    .set(authorization(actors.recipient))
    .send({ amountMinor: 12000, currency: 'AUD' });
  expect(quoted.status).toBe(201);
  if (status === 'quoted') return serviceRequest;

  const accepted = await request(app)
    .patch(`/api/v1/quotes/${quoted.body.quote.id}`)
    .set(authorization(actors.customer))
    .send({ status: 'accepted' });
  expect(accepted.status).toBe(200);
  if (status === 'matched') return serviceRequest;

  // Each booking gets its own day so the provider's slots never overlap.
  bookingDay += 1;
  const day = String(bookingDay).padStart(2, '0');
  const booked = await request(app)
    .post('/api/v1/bookings')
    .set(authorization(actors.customer))
    .send({
      quoteId: accepted.body.quote.id,
      locationId: location.id,
      startsAt: `2030-03-${day}T09:00:00+11:00`,
      endsAt: `2030-03-${day}T11:00:00+11:00`,
    });
  expect(booked.status).toBe(201);
  return serviceRequest;
}

async function currentStatus(serviceRequestId) {
  const row = await db.query('SELECT status FROM service_requests WHERE id = $1', [serviceRequestId]);
  return row.rows[0].status;
}

describe('attachment editability by request status', () => {
  test.each([
    ['draft', true],
    ['open', true],
    ['quoted', false],
    ['matched', false],
    ['booked', false],
    ['cancelled', false],
    ['closed', false],
  ])('status %s allows attachment writes: %s', async (status, editable) => {
    const serviceRequest = await requestInStatus(status);
    expect(await currentStatus(serviceRequest.id)).toBe(status);

    const uploaded = await upload(serviceRequest.id, 'customer', PNG, `${status}.png`);

    if (editable) {
      expect(uploaded.status).toBe(201);

      const deleted = await request(app)
        .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${uploaded.body.attachment.id}`)
        .set(authorization(actors.customer));
      expect(deleted.status).toBe(204);
      return;
    }

    expect(uploaded.status).toBe(409);
    expect(uploaded.body.error.code).toBe('REQUEST_NOT_EDITABLE');

    // Reading stays available in every status.
    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.customer));
    expect(list.status).toBe(200);
  });

  test('accepting a quote does not make attachments editable again', async () => {
    const serviceRequest = await createRequest();

    const before = await upload(serviceRequest.id, 'customer', PNG, 'before-quote.png');
    expect(before.status).toBe(201);

    await quoteAndAccept(serviceRequest);
    // The workflow moves an accepted request to 'matched', which is later than
    // 'quoted'; attachments must stay locked rather than reopening.
    expect(await currentStatus(serviceRequest.id)).toBe('matched');

    const uploaded = await upload(serviceRequest.id, 'customer', PNG, 'after-accept.png');
    expect(uploaded.status).toBe(409);
    expect(uploaded.body.error.code).toBe('REQUEST_NOT_EDITABLE');

    const deleted = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${before.body.attachment.id}`)
      .set(authorization(actors.customer));
    expect(deleted.status).toBe(409);
    expect(deleted.body.error.code).toBe('REQUEST_NOT_EDITABLE');

    // The attachment uploaded while the request was open is still readable.
    const file = await request(app)
      .get(before.body.attachment.downloadPath)
      .set(authorization(actors.customer));
    expect(file.status).toBe(200);
  });
});

describe('deletion racing a status change', () => {
  test('a delete that overlaps a move to a read-only status is refused and keeps the file', async () => {
    const serviceRequest = await createRequest();
    const created = await upload(serviceRequest.id, 'customer', PNG, 'contested.png');
    expect(created.status).toBe(201);

    const stored = await db.query(
      'SELECT storage_key FROM service_request_attachments WHERE id = $1',
      [created.body.attachment.id],
    );
    const storageKey = stored.rows[0].storage_key;

    // Hold the request row, so the delete blocks on the same lock it needs.
    await db.query('BEGIN');
    await db.query('SELECT id FROM service_requests WHERE id = $1 FOR UPDATE', [serviceRequest.id]);

    const pending = request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${created.body.attachment.id}`)
      .set(authorization(actors.customer))
      .then((response) => response);

    // Give the delete time to reach the lock before the status moves under it.
    await sleep(200);
    await db.query(`UPDATE service_requests SET status = 'cancelled' WHERE id = $1`, [serviceRequest.id]);
    await db.query('COMMIT');

    const response = await pending;
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_NOT_EDITABLE');

    // The row and its file both survive the refused delete.
    const rows = await db.query(
      'SELECT COUNT(*)::int AS count FROM service_request_attachments WHERE id = $1',
      [created.body.attachment.id],
    );
    expect(rows.rows[0].count).toBe(1);
    expect(fs.existsSync(path.join(UPLOAD_ROOT, storageKey))).toBe(true);
  });
});

describe('upload authorization matches read authorization', () => {
  test('an unrelated provider gets the same 404 for a real request and an unknown one', async () => {
    const serviceRequest = await createRequest();

    const existing = await upload(serviceRequest.id, 'outsider', PNG, 'intrusion.png');
    expect(existing.status).toBe(404);
    expect(existing.body.error.code).toBe('SERVICE_REQUEST_NOT_FOUND');

    const unknown = await upload(crypto.randomUUID(), 'outsider', PNG, 'intrusion.png');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('SERVICE_REQUEST_NOT_FOUND');

    // Identical responses, so the attempt reveals nothing about which id is real.
    expect(existing.body).toEqual(unknown.body);
  });

  test('an unrelated customer stays forbidden rather than not-found', async () => {
    const serviceRequest = await createRequest();
    const response = await upload(serviceRequest.id, 'otherCustomer', PNG, 'nope.png');

    expect(response.status).toBe(403);
  });

  test('a non-owner admin may read but not upload or delete', async () => {
    const serviceRequest = await createRequest();
    const created = await upload(serviceRequest.id, 'customer', PNG, 'admin-view.png');
    expect(created.status).toBe(201);

    const list = await request(app)
      .get(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.admin));
    expect(list.status).toBe(200);

    const uploaded = await upload(serviceRequest.id, 'admin', PNG, 'admin-upload.png');
    expect(uploaded.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/service-requests/${serviceRequest.id}/attachments/${created.body.attachment.id}`)
      .set(authorization(actors.admin));
    expect(deleted.status).toBe(403);
  });

  test('a dual-role account uploads to its own request and is refused on another', async () => {
    const dualOwned = await request(app)
      .post('/api/v1/service-requests')
      .set(authorization(actors.recipient))
      .send({
        rawQuery: 'Provider account needs a plumber at home.',
        categoryId: category.id,
        locationId: location.id,
        providerId: actors.outsider.provider.id,
        currency: 'AUD',
      });
    expect(dualOwned.status).toBe(201);

    // It owns this one, so it may upload despite also holding a provider profile.
    const own = await upload(dualOwned.body.serviceRequest.id, 'recipient', PNG, 'own.png');
    expect(own.status).toBe(201);

    // On a request merely addressed to it, it may read but not write.
    const addressed = await createRequest();
    const write = await upload(addressed.id, 'recipient', PNG, 'addressed.png');
    expect(write.status).toBe(403);

    const read = await request(app)
      .get(`/api/v1/service-requests/${addressed.id}/attachments`)
      .set(authorization(actors.recipient));
    expect(read.status).toBe(200);
  });
});

describe('upload failure handling', () => {
  test('a request with no file field is rejected', async () => {
    const serviceRequest = await createRequest();

    const response = await request(app)
      .post(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.customer))
      .field('note', 'I forgot the file');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('FILE_REQUIRED');
  });

  test('a failed database insert leaves no file and no row behind', async () => {
    const serviceRequest = await createRequest();
    const before = storedFileCount();

    const spy = jest
      .spyOn(attachmentRepository, 'createAttachment')
      .mockRejectedValueOnce(new Error('simulated insert failure'));

    try {
      const response = await upload(serviceRequest.id, 'customer', PNG, 'doomed.png');
      expect(response.status).toBe(500);
    } finally {
      spy.mockRestore();
    }

    expect(await settledFileCount(before)).toBe(before);

    const rows = await db.query(
      'SELECT COUNT(*)::int AS count FROM service_request_attachments WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    expect(rows.rows[0].count).toBe(0);
  });
});

describe('real video clip round trip', () => {
  test('a genuine mp4 uploads and downloads byte for byte', async () => {
    const serviceRequest = await createRequest();

    const created = await request(app)
      .post(`/api/v1/service-requests/${serviceRequest.id}/attachments`)
      .set(authorization(actors.customer))
      .attach('file', REAL_CLIP, 'sample-clip.mp4');

    expect(created.status).toBe(201);
    expect(created.body.attachment.mimeType).toBe('video/mp4');
    expect(created.body.attachment.sizeBytes).toBe(REAL_CLIP.length);

    const downloaded = await request(app)
      .get(created.body.attachment.downloadPath)
      .set(authorization(actors.customer))
      .buffer()
      .parse(binaryParser);

    expect(downloaded.status).toBe(200);
    expect(Buffer.compare(downloaded.body, REAL_CLIP)).toBe(0);
  });
});
