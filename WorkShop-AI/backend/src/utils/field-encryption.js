const crypto = require('node:crypto');
const { getFieldEncryptionConfig } = require('../config/env');

// Application-level encryption for sensitive text columns (tax number, MERSIS
// number, credential number, private customer address).
//
// Stored format: enc:v1:<keyId>:<nonce>:<authTag>:<ciphertext>, with the
// binary parts in base64url. AES-256-GCM with a random 96-bit nonce per value.
//
// The associated data binds each ciphertext to its field and owner, so a value
// copied into another row or another column fails authentication instead of
// decrypting as someone else's data.
//
// Values without the prefix are legacy plaintext written before encryption was
// introduced. They are returned unchanged so existing rows stay readable until
// scripts/encrypt-existing-sensitive-fields.js has been run.

const PREFIX = 'enc';
const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

const FIELDS = Object.freeze({
  TAX_NUMBER: 'provider_business.tax_number',
  MERSIS_NUMBER: 'provider_business.mersis_number',
  CREDENTIAL_NUMBER: 'provider_credential.credential_number',
  PRIVATE_LOCATION_ADDRESS: 'private_location.address',
});

function associatedData(field, ownerId) {
  if (!Object.values(FIELDS).includes(field)) {
    throw new Error('Unknown encrypted field.');
  }
  if (typeof ownerId !== 'string' || ownerId.length === 0) {
    throw new Error('Encrypted field owner is required.');
  }
  return Buffer.from(`workshop-ai:${VERSION}:${field}:${ownerId}`, 'utf8');
}

function isEncryptedValue(value) {
  return typeof value === 'string' && value.startsWith(`${PREFIX}:`);
}

function encryptField(value, field, ownerId) {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value !== 'string') throw new Error('Only text fields can be encrypted.');
  // Never double-encrypt a value that is already stored ciphertext.
  if (isEncryptedValue(value)) return value;

  const { key, keyId } = getFieldEncryptionConfig();
  const nonce = crypto.randomBytes(NONCE_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, nonce);
  cipher.setAAD(associatedData(field, ownerId));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);

  return [
    PREFIX,
    VERSION,
    keyId,
    nonce.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

function decryptField(value, field, ownerId) {
  if (value === null || value === undefined) return value ?? null;
  if (!isEncryptedValue(value)) return value;

  const parts = value.split(':');
  if (parts.length !== 6 || parts[1] !== VERSION) {
    throw new Error('Unsupported encrypted field format.');
  }
  const [, , storedKeyId, nonceText, tagText, ciphertextText] = parts;
  const { key, keyId } = getFieldEncryptionConfig();
  if (storedKeyId !== keyId) {
    throw new Error('Encrypted field uses an unavailable key.');
  }

  const nonce = Buffer.from(nonceText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  const ciphertext = Buffer.from(ciphertextText, 'base64url');
  if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Unsupported encrypted field format.');
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, nonce);
  decipher.setAAD(associatedData(field, ownerId));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

module.exports = {
  FIELDS,
  decryptField,
  encryptField,
  isEncryptedValue,
};
