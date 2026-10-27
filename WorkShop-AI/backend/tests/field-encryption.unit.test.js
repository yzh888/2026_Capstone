const crypto = require('node:crypto');
const {
  FIELDS,
  decryptField,
  encryptField,
  isEncryptedValue,
} = require('../src/utils/field-encryption');
const providerRepository = require('../src/repositories/provider.repository');
const marketplaceRepository = require('../src/repositories/marketplace.repository');
const credentialRepository = require('../src/repositories/credential.repository');
const verificationRepository = require('../src/repositories/provider-verification.repository');

const providerId = '11111111-1111-4111-8111-111111111111';
const otherProviderId = '22222222-2222-4222-8222-222222222222';
const customerId = '33333333-3333-4333-8333-333333333333';

// A fake pg client that records each query and answers with the given rows.
function fakeClient(respond) {
  const calls = [];
  return {
    calls,
    query: jest.fn(async (sql, params = []) => {
      calls.push({ sql, params });
      return respond(sql, params, calls.length);
    }),
  };
}

describe('field encryption primitives', () => {
  const originalKey = process.env.FIELD_ENCRYPTION_KEY;
  const originalKeyId = process.env.FIELD_ENCRYPTION_KEY_ID;
  afterEach(() => {
    process.env.FIELD_ENCRYPTION_KEY = originalKey;
    process.env.FIELD_ENCRYPTION_KEY_ID = originalKeyId;
  });

  test('round-trips with a versioned prefix and never stores plaintext', () => {
    const stored = encryptField('1234567890123456', FIELDS.MERSIS_NUMBER, providerId);
    expect(stored).toMatch(/^enc:v1:test-1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    expect(stored).not.toContain('1234567890123456');
    expect(isEncryptedValue(stored)).toBe(true);
    expect(decryptField(stored, FIELDS.MERSIS_NUMBER, providerId)).toBe('1234567890123456');
  });

  test('uses a fresh nonce for every value', () => {
    const a = encryptField('1234567890', FIELDS.TAX_NUMBER, providerId);
    const b = encryptField('1234567890', FIELDS.TAX_NUMBER, providerId);
    expect(a).not.toBe(b);
  });

  test('passes null through and keeps legacy plaintext readable', () => {
    expect(encryptField(null, FIELDS.TAX_NUMBER, providerId)).toBeNull();
    expect(encryptField(undefined, FIELDS.TAX_NUMBER, providerId)).toBeNull();
    expect(decryptField(null, FIELDS.TAX_NUMBER, providerId)).toBeNull();
    expect(decryptField('1234567890', FIELDS.TAX_NUMBER, providerId)).toBe('1234567890');
  });

  test('does not encrypt an already encrypted value twice', () => {
    const stored = encryptField('ABC-1', FIELDS.CREDENTIAL_NUMBER, providerId);
    expect(encryptField(stored, FIELDS.CREDENTIAL_NUMBER, providerId)).toBe(stored);
  });

  test('rejects ciphertext moved to another owner or another field', () => {
    const stored = encryptField('1234567890', FIELDS.TAX_NUMBER, providerId);
    expect(() => decryptField(stored, FIELDS.TAX_NUMBER, otherProviderId)).toThrow();
    expect(() => decryptField(stored, FIELDS.MERSIS_NUMBER, providerId)).toThrow();
  });

  test('rejects tampered ciphertext', () => {
    const parts = encryptField('1234567890', FIELDS.TAX_NUMBER, providerId).split(':');
    const body = Buffer.from(parts[5], 'base64url');
    body[0] ^= 1;
    parts[5] = body.toString('base64url');
    expect(() => decryptField(parts.join(':'), FIELDS.TAX_NUMBER, providerId)).toThrow();
  });

  test('rejects values written with an unknown key ID', () => {
    const stored = encryptField('1234567890', FIELDS.TAX_NUMBER, providerId);
    process.env.FIELD_ENCRYPTION_KEY_ID = 'rotated-2';
    expect(() => decryptField(stored, FIELDS.TAX_NUMBER, providerId)).toThrow('unavailable key');
  });

  test('requires an owner and a known field', () => {
    expect(() => encryptField('x', FIELDS.TAX_NUMBER, '')).toThrow();
    expect(() => encryptField('x', 'users.email', providerId)).toThrow();
  });

  test.each([
    ['missing', undefined],
    ['too short', Buffer.alloc(16).toString('base64')],
    ['non canonical', 'not-base64-at-all'],
  ])('refuses a %s key', (_label, key) => {
    if (key === undefined) delete process.env.FIELD_ENCRYPTION_KEY;
    else process.env.FIELD_ENCRYPTION_KEY = key;
    expect(() => encryptField('x', FIELDS.TAX_NUMBER, providerId)).toThrow('Field encryption configuration is invalid');
  });

  test('refuses a key equal to a JWT secret', () => {
    const key = crypto.randomBytes(32).toString('base64');
    const previous = process.env.JWT_ACCESS_SECRET;
    process.env.FIELD_ENCRYPTION_KEY = key;
    process.env.JWT_ACCESS_SECRET = key;
    try {
      expect(() => encryptField('x', FIELDS.TAX_NUMBER, providerId)).toThrow('must differ from JWT secrets');
    } finally {
      if (previous === undefined) delete process.env.JWT_ACCESS_SECRET;
      else process.env.JWT_ACCESS_SECRET = previous;
    }
  });
});

describe('repositories store ciphertext and return plaintext', () => {
  test('provider business details encrypt tax and MERSIS numbers', async () => {
    const client = fakeClient((sql, params) => ({
      rows: [{
        id: 'b1', provider_id: params[0], entity_type: params[1], commercial_status: params[2],
        legal_name: params[3], trade_name: params[4], registered_brand_name: params[5], tax_office: params[6],
        tax_number: params[7], mersis_number: params[8], kep_address: params[9], registered_location_id: params[10],
        created_at: new Date(), updated_at: new Date(),
      }],
    }));
    const details = await providerRepository.putProviderBusinessDetails(client, providerId, {
      entityType: 'legal_entity', commercialStatus: 'tacir', legalName: 'Acme', tradeName: 'Acme',
      registeredBrandName: null, taxOffice: 'Kadikoy', taxNumber: '1234567890', mersisNumber: '1234567890123456',
      kepAddress: 'acme@hs01.kep.tr', registeredLocationId: null,
    });
    const params = client.calls[0].params;
    expect(isEncryptedValue(params[7])).toBe(true);
    expect(isEncryptedValue(params[8])).toBe(true);
    expect(params[7]).not.toContain('1234567890');
    expect(details.taxNumber).toBe('1234567890');
    expect(details.mersisNumber).toBe('1234567890123456');
  });

  test('verification reads decrypt business details and snapshots with the owning provider', async () => {
    const taxNumber = encryptField('1234567890', FIELDS.TAX_NUMBER, providerId);
    const mersisNumber = encryptField('1234567890123456', FIELDS.MERSIS_NUMBER, providerId);
    const client = fakeClient(() => ({
      rows: [{ tax_number: taxNumber, mersis_number: mersisNumber, provider_id: providerId }],
    }));

    const details = await verificationRepository.findBusinessDetailsByProviderId(providerId, client);
    expect(details).toMatchObject({ taxNumber: '1234567890', mersisNumber: '1234567890123456' });

    const snapshot = await verificationRepository.findSubmissionSnapshot('submission-1', client);
    expect(client.calls[1].sql).toContain('JOIN provider_verification_submissions');
    expect(snapshot.businessDetails).toMatchObject({ taxNumber: '1234567890', mersisNumber: '1234567890123456' });
  });

  test('credential numbers are encrypted on create and update', async () => {
    const respond = (sql, params) => ({
      rows: [{
        id: 'c1', provider_id: providerId, credential_type_code: 'permit',
        credential_number: sql.includes('INSERT') ? params[5] : params[1],
        document_storage_key: 'private/credential/x.pdf', size_bytes: null,
      }],
    });

    const createClient = fakeClient(respond);
    const created = await credentialRepository.createCredential(providerId, {
      credentialTypeCode: 'permit', credentialNumber: 'LIC-42', documentStorageKey: 'private/credential/x.pdf',
    }, createClient);
    expect(isEncryptedValue(createClient.calls[0].params[5])).toBe(true);
    expect(created.credentialNumber).toBe('LIC-42');

    const updateClient = fakeClient(respond);
    const updated = await credentialRepository.updateCredential('c1', { credentialNumber: 'LIC-43' }, updateClient, providerId);
    expect(isEncryptedValue(updateClient.calls[0].params[1])).toBe(true);
    expect(updated.credentialNumber).toBe('LIC-43');
  });

  test('credential number updates without the owning provider are refused', async () => {
    const client = fakeClient(() => ({ rows: [] }));
    await expect(credentialRepository.updateCredential('c1', { credentialNumber: 'LIC-43' }, client))
      .rejects.toThrow('owner is required');
    expect(client.query).not.toHaveBeenCalled();
  });

  test('private customer addresses are encrypted; public addresses stay plain', async () => {
    const client = fakeClient((sql, params) => ({
      rows: [{
        id: 'l1', country_code: params[0], city: params[1], district: params[2], address: params[3],
        latitude: params[4], longitude: params[5], visibility: 'private', owner_user_id: params[8],
      }],
    }));
    const { location } = await marketplaceRepository.createOrFindPrivateLocation(customerId, {
      countryCode: 'TR', city: 'Istanbul', district: 'Kadikoy', address: 'Moda Cd. No:1 D:3',
      latitude: 40.98, longitude: 29.03, geocodingProvider: 'geoapify', externalPlaceId: 'place-1',
    }, client);
    expect(isEncryptedValue(client.calls[0].params[3])).toBe(true);
    expect(location.address).toBe('Moda Cd. No:1 D:3');

    const publicClient = fakeClient(() => ({
      rows: [{ id: 'l2', country_code: 'TR', city: 'Istanbul', address: 'Public square', latitude: null, longitude: null, visibility: 'public', owner_user_id: null }],
    }));
    const publicLocation = await marketplaceRepository.findLocationById('l2', publicClient);
    expect(publicLocation.address).toBe('Public square');
  });
});
