const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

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

let actorNumber = 0;

function nextEmail(prefix) {
  actorNumber += 1;
  return `${prefix}-${actorNumber}@example.test`;
}

function credentialDir() {
  return path.join(
    UPLOAD_ROOT,
    'private',
    'credential',
  );
}

function credentialFiles() {
  return fs.existsSync(credentialDir())
    ? fs.readdirSync(credentialDir())
    : [];
}

function removeCreatedFiles(previousFiles) {
  const previous = new Set(previousFiles);

  for (const filename of credentialFiles()) {
    if (previous.has(filename)) {
      continue;
    }

    fs.unlinkSync(
      path.join(credentialDir(), filename),
    );
  }
}

async function registerActor(prefix) {
  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: `Verification ${prefix}`,
      email: nextEmail(prefix),
      password: PASSWORD,
    });

  expect(response.status).toBe(201);

  return {
    userId: response.body.user.id,
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
  };
}

async function completeBusinessDetails(providerId) {
  const location = await getPool().query(
    `
      INSERT INTO locations (
        country_code,
        city
      )
      VALUES ('AU', 'Sydney')
      RETURNING id
    `,
  );

  await getPool().query(
    `
      INSERT INTO provider_business_details (
        provider_id,
        commercial_status,
        legal_name,
        registered_location_id
      )
      VALUES ($1, 'non_merchant', $2, $3)
    `,
    [
      providerId,
      'Verification Test Business',
      location.rows[0].id,
    ],
  );
}

async function createProvider({
  businessDetails = true,
} = {}) {
  const actor = await registerActor('provider');

  const created = await request(app)
    .post('/api/v1/providers')
    .set(
      'Authorization',
      `Bearer ${actor.accessToken}`,
    )
    .send({
      businessName: 'Verification Provider',
      experienceYears: 5,
    });

  expect(created.status).toBe(201);

  const refreshed = await request(app)
    .post('/api/v1/auth/refresh')
    .send({
      refreshToken: actor.refreshToken,
    });

  expect(refreshed.status).toBe(200);

  const provider = {
    id: created.body.provider.id,
    userId: actor.userId,
    token: refreshed.body.tokens.accessToken,
  };

  if (businessDetails) {
    await completeBusinessDetails(provider.id);
  }

  return provider;
}

async function createAdmin() {
  const actor = await registerActor('admin');

  await getPool().query(
    `
      INSERT INTO user_roles (
        user_id,
        role_id
      )
      SELECT $1, id
      FROM roles
      WHERE code = 'admin'
    `,
    [actor.userId],
  );

  const refreshed = await request(app)
    .post('/api/v1/auth/refresh')
    .send({
      refreshToken: actor.refreshToken,
    });

  expect(refreshed.status).toBe(200);

  return {
    userId: actor.userId,
    token: refreshed.body.tokens.accessToken,
  };
}

async function uploadCredential(provider, name) {
  const response = await request(app)
    .post(`/api/v1/providers/${provider.id}/credentials`)
    .set(
      'Authorization',
      `Bearer ${provider.token}`,
    )
    .field(
      'credentialTypeCode',
      'professional_licence',
    )
    .field('credentialName', name)
    .field('issuer', 'Test Licensing Authority')
    .field('credentialNumber', `PRIVATE-${name}`)
    .field('issueDate', '2026-01-01')
    .field('expiryDate', '2099-12-31')
    .field('isPublic', 'true')
    .attach('file', PNG, `${name}.png`);

  expect(response.status).toBe(201);

  return response.body.credential.id;
}

function submit(provider, credentials) {
  return request(app)
    .post(
      '/api/v1/providers/me/verification-submissions',
    )
    .set(
      'Authorization',
      `Bearer ${provider.token}`,
    )
    .send({ credentials });
}

function decide(admin, submissionId, body) {
  return request(app)
    .post(
      `/api/v1/admin/provider-verifications/${submissionId}/decision`,
    )
    .set(
      'Authorization',
      `Bearer ${admin.token}`,
    )
    .send(body);
}

async function publicCredentialIds(providerId) {
  const response = await request(app)
    .get(
      `/api/v1/providers/${providerId}/credentials`,
    );

  expect(response.status).toBe(200);

  return response.body.credentials.map(
    (credential) => credential.id,
  );
}

async function providerStatus(providerId) {
  const result = await getPool().query(
    `
      SELECT verification_status
      FROM providers
      WHERE id = $1
    `,
    [providerId],
  );

  return result.rows[0].verification_status;
}

describe('provider verification HTTP flow', () => {
  let adminOne;
  let adminTwo;
  let filesBefore;

  beforeAll(async () => {
    filesBefore = credentialFiles();

    await installTestSchema();

    adminOne = await createAdmin();
    adminTwo = await createAdmin();
  });

  afterAll(async () => {
    removeCreatedFiles(filesBefore);
    await closePool();
    await dropTestSchema();
  });

  it('requires business details, then submits and approves an application', async () => {
    const provider = await createProvider({
      businessDetails: false,
    });

    const credentialId = await uploadCredential(
      provider,
      'initial-licence',
    );

    const body = [
      { credentialId },
    ];

    const incomplete = await submit(provider, body);

    expect(incomplete.status).toBe(409);
    expect(incomplete.body.error.code)
      .toBe('BUSINESS_DETAILS_INCOMPLETE');

    await completeBusinessDetails(provider.id);

    const submitted = await submit(provider, body);

    expect(submitted.status).toBe(201);
    expect(submitted.body.submission.status)
      .toBe('pending');
    expect(await providerStatus(provider.id))
      .toBe('pending');

    const submissionId =
      submitted.body.submission.id;

    const duplicate = await submit(provider, body);

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code)
      .toBe('VERIFICATION_ALREADY_PENDING');

    const ownerList = await request(app)
      .get(
        '/api/v1/providers/me/verification-submissions',
      )
      .set(
        'Authorization',
        `Bearer ${provider.token}`,
      );

    expect(ownerList.status).toBe(200);
    expect(
      ownerList.body.submissions.map((item) => item.id),
    ).toContain(submissionId);

    const pendingList = await request(app)
      .get(
        '/api/v1/admin/provider-verifications',
      )
      .set(
        'Authorization',
        `Bearer ${adminOne.token}`,
      )
      .query({
        status: 'pending',
        providerId: provider.id,
      });

    expect(pendingList.status).toBe(200);
    expect(
      pendingList.body.submissions.map(
        (item) => item.id,
      ),
    ).toContain(submissionId);

    const detail = await request(app)
      .get(
        `/api/v1/admin/provider-verifications/${submissionId}`,
      )
      .set(
        'Authorization',
        `Bearer ${adminOne.token}`,
      );

    expect(detail.status).toBe(200);
    expect(detail.body.submission.businessDetails)
      .toMatchObject({
        legalName: 'Verification Test Business',
      });
    expect(
      detail.body.submission.credentials.map(
        (item) => item.id,
      ),
    ).toContain(credentialId);

    const providerDenied = await request(app)
      .get(
        '/api/v1/admin/provider-verifications',
      )
      .set(
        'Authorization',
        `Bearer ${provider.token}`,
      );

    expect(providerDenied.status).toBe(403);

    const anonymousDenied = await request(app)
      .get(
        '/api/v1/admin/provider-verifications',
      );

    expect(anonymousDenied.status).toBe(401);

    const approved = await decide(
      adminOne,
      submissionId,
      {
        decision: 'approve',
        reviewNote: 'Documents checked.',
      },
    );

    expect(approved.status).toBe(200);
    expect(approved.body.submission.status)
      .toBe('verified');
    expect(approved.body.submission.reviewedByUserId)
      .toBe(adminOne.userId);
    expect(approved.body.submission.reviewedAt)
      .toEqual(expect.any(String));
    expect(await providerStatus(provider.id))
      .toBe('verified');

    const credentialStatus = await getPool().query(
      `
        SELECT verification_status
        FROM provider_credentials
        WHERE id = $1
      `,
      [credentialId],
    );

    expect(
      credentialStatus.rows[0].verification_status,
    ).toBe('verified');

    expect(
      await publicCredentialIds(provider.id),
    ).toContain(credentialId);

    const repeated = await decide(
      adminTwo,
      submissionId,
      { decision: 'approve' },
    );

    expect(repeated.status).toBe(409);
    expect(repeated.body.error.code)
      .toBe('VERIFICATION_ALREADY_REVIEWED');
  });

  it('preserves rejection history and permits a new application', async () => {
    const provider = await createProvider();

    const firstCredentialId = await uploadCredential(
      provider,
      'rejected-licence',
    );

    const first = await submit(
      provider,
      [{ credentialId: firstCredentialId }],
    );

    expect(first.status).toBe(201);

    const firstId = first.body.submission.id;

    const rejected = await decide(
      adminOne,
      firstId,
      {
        decision: 'reject',
        rejectionReason: 'Document is not legible.',
      },
    );

    expect(rejected.status).toBe(200);
    expect(rejected.body.submission.status)
      .toBe('rejected');
    expect(rejected.body.submission.rejectionReason)
      .toBe('Document is not legible.');
    expect(await providerStatus(provider.id))
      .toBe('rejected');

    const secondCredentialId = await uploadCredential(
      provider,
      'new-licence',
    );

    const second = await submit(
      provider,
      [{ credentialId: secondCredentialId }],
    );

    expect(second.status).toBe(201);
    expect(second.body.submission.status)
      .toBe('pending');
    expect(await providerStatus(provider.id))
      .toBe('pending');

    const approved = await decide(
      adminTwo,
      second.body.submission.id,
      { decision: 'approve' },
    );

    expect(approved.status).toBe(200);
    expect(await providerStatus(provider.id))
      .toBe('verified');

    const history = await request(app)
      .get(
        '/api/v1/providers/me/verification-submissions',
      )
      .set(
        'Authorization',
        `Bearer ${provider.token}`,
      );

    expect(history.status).toBe(200);

    const oldEntry = history.body.submissions.find(
      (item) => item.id === firstId,
    );

    expect(oldEntry.status).toBe('rejected');
    expect(oldEntry.rejectionReason)
      .toBe('Document is not legible.');
    expect(oldEntry.reviewedByUserId)
      .toBe(adminOne.userId);

    const visible = await publicCredentialIds(
      provider.id,
    );

    expect(visible).toContain(secondCredentialId);
    expect(visible).not.toContain(firstCredentialId);
  });

  it('keeps old certification while replacement is pending and retains old evidence', async () => {
    const provider = await createProvider();

    const oldId = await uploadCredential(
      provider,
      'old-approved-licence',
    );

    const initial = await submit(
      provider,
      [{ credentialId: oldId }],
    );

    expect(initial.status).toBe(201);

    const initialApproval = await decide(
      adminOne,
      initial.body.submission.id,
      { decision: 'approve' },
    );

    expect(initialApproval.status).toBe(200);

    const oldFile = await getPool().query(
      `
        SELECT document_storage_key
        FROM provider_credentials
        WHERE id = $1
      `,
      [oldId],
    );

    const oldPath = absolutePathFor(
      oldFile.rows[0].document_storage_key,
    );

    const replacementId = await uploadCredential(
      provider,
      'approved-replacement',
    );

    const replacement = await submit(
      provider,
      [{
        credentialId: replacementId,
        replacesCredentialId: oldId,
      }],
    );

    expect(replacement.status).toBe(201);
    expect(await providerStatus(provider.id))
      .toBe('verified');

    const whilePending = await publicCredentialIds(
      provider.id,
    );

    expect(whilePending).toContain(oldId);
    expect(whilePending).not.toContain(replacementId);

    const replacementApproval = await decide(
      adminTwo,
      replacement.body.submission.id,
      { decision: 'approve' },
    );

    expect(replacementApproval.status).toBe(200);

    const afterApproval = await publicCredentialIds(
      provider.id,
    );

    expect(afterApproval).not.toContain(oldId);
    expect(afterApproval).toContain(replacementId);

    const oldStatus = await getPool().query(
      `
        SELECT verification_status
        FROM provider_credentials
        WHERE id = $1
      `,
      [oldId],
    );

    expect(oldStatus.rows[0].verification_status)
      .toBe('verified');
    expect(fs.existsSync(oldPath)).toBe(true);

    const rejectedReplacementId =
      await uploadCredential(
        provider,
        'rejected-replacement',
      );

    const pendingRejection = await submit(
      provider,
      [{
        credentialId: rejectedReplacementId,
        replacesCredentialId: replacementId,
      }],
    );

    expect(pendingRejection.status).toBe(201);
    expect(await providerStatus(provider.id))
      .toBe('verified');
    expect(
      await publicCredentialIds(provider.id),
    ).toContain(replacementId);

    const rejected = await decide(
      adminOne,
      pendingRejection.body.submission.id,
      {
        decision: 'reject',
        rejectionReason: 'Replacement is invalid.',
      },
    );

    expect(rejected.status).toBe(200);
    expect(await providerStatus(provider.id))
      .toBe('rejected');
    expect(
      await publicCredentialIds(provider.id),
    ).toEqual([]);
    expect(fs.existsSync(oldPath)).toBe(true);
  });

  it('permits only one concurrent pending submission', async () => {
    const provider = await createProvider();

    const firstId = await uploadCredential(
      provider,
      'concurrent-first',
    );

    const secondId = await uploadCredential(
      provider,
      'concurrent-second',
    );

    const results = await Promise.all([
      submit(provider, [{ credentialId: firstId }]),
      submit(provider, [{ credentialId: secondId }]),
    ]);

    expect(
      results.map((result) => result.status).sort(),
    ).toEqual([201, 409]);

    const rejected = results.find(
      (result) => result.status === 409,
    );

    expect(rejected.body.error.code)
      .toBe('VERIFICATION_ALREADY_PENDING');
  });

  it('allows only one of two admins to decide the same application', async () => {
    const provider = await createProvider();

    const credentialId = await uploadCredential(
      provider,
      'concurrent-review',
    );

    const submitted = await submit(
      provider,
      [{ credentialId }],
    );

    expect(submitted.status).toBe(201);

    const submissionId =
      submitted.body.submission.id;

    const results = await Promise.all([
      decide(
        adminOne,
        submissionId,
        { decision: 'approve' },
      ),
      decide(
        adminTwo,
        submissionId,
        {
          decision: 'reject',
          rejectionReason: 'Second reviewer rejected.',
        },
      ),
    ]);

    expect(
      results.map((result) => result.status).sort(),
    ).toEqual([200, 409]);

    const winner = results.find(
      (result) => result.status === 200,
    );

    const loser = results.find(
      (result) => result.status === 409,
    );

    expect(loser.body.error.code)
      .toBe('VERIFICATION_ALREADY_REVIEWED');

    const stored = await getPool().query(
      `
        SELECT
          s.status AS submission_status,
          s.reviewed_by_user_id,
          s.reviewed_at,
          p.verification_status AS provider_status,
          c.verification_status AS credential_status
        FROM provider_verification_submissions s
        JOIN providers p
          ON p.id = s.provider_id
        JOIN provider_verification_submission_credentials link
          ON link.submission_id = s.id
        JOIN provider_credentials c
          ON c.id = link.credential_id
        WHERE s.id = $1
      `,
      [submissionId],
    );

    const row = stored.rows[0];

    expect(row.submission_status)
      .toBe(winner.body.submission.status);
    expect(row.provider_status)
      .toBe(row.submission_status);
    expect(row.credential_status)
      .toBe(row.submission_status);
    expect(row.reviewed_by_user_id)
      .toBe(winner.body.submission.reviewedByUserId);
    expect(row.reviewed_at).not.toBeNull();
  });

  it('cannot approve a suspended provider or restore it by rejecting', async () => {
    const provider = await createProvider();

    const credentialId = await uploadCredential(
      provider,
      'suspended-provider',
    );

    const submitted = await submit(
      provider,
      [{ credentialId }],
    );

    expect(submitted.status).toBe(201);

    await getPool().query(
      `
        UPDATE providers
        SET verification_status = 'suspended'
        WHERE id = $1
      `,
      [provider.id],
    );

    const submissionId =
      submitted.body.submission.id;

    const blocked = await decide(
      adminOne,
      submissionId,
      { decision: 'approve' },
    );

    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code)
      .toBe('PROVIDER_SUSPENDED');
    expect(await providerStatus(provider.id))
      .toBe('suspended');

    const rejected = await decide(
      adminOne,
      submissionId,
      {
        decision: 'reject',
        rejectionReason: 'Provider is suspended.',
      },
    );

    expect(rejected.status).toBe(200);
    expect(rejected.body.submission.status)
      .toBe('rejected');
    expect(await providerStatus(provider.id))
      .toBe('suspended');
  });

  it('rejects an admin JWT after its database role is revoked', async () => {
    const temporaryAdmin = await createAdmin();

    const beforeRevocation = await request(app)
      .get(
        '/api/v1/admin/provider-verifications',
      )
      .set(
        'Authorization',
        `Bearer ${temporaryAdmin.token}`,
      );

    expect(beforeRevocation.status).toBe(200);

    await getPool().query(
      `
        DELETE FROM user_roles
        WHERE user_id = $1
          AND role_id = (
            SELECT id
            FROM roles
            WHERE code = 'admin'
          )
      `,
      [temporaryAdmin.userId],
    );

    const afterRevocation = await request(app)
      .get(
        '/api/v1/admin/provider-verifications',
      )
      .set(
        'Authorization',
        `Bearer ${temporaryAdmin.token}`,
      );

    expect(afterRevocation.status).toBe(403);
    expect(afterRevocation.body.error.code)
      .toBe('FORBIDDEN');
  });
});