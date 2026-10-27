const crypto = require('node:crypto');
const { generateSecret, generateURI, verify } = require('otplib');
const { getMfaConfig } = require('../config/env');

const TOTP_ISSUER = 'WorkShop AI';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_SECRET_BYTES = 20;
const ENCRYPTION_NONCE_BYTES = 12;
const TOTP_SECRET_PATTERN = /^[A-Z2-7]{32}$/;
const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireSecret(secret) {
  if (typeof secret !== 'string' || !TOTP_SECRET_PATTERN.test(secret)) {
    throw new Error('Invalid TOTP secret.');
  }
  return secret;
}

function userAssociatedData(userId) {
  if (typeof userId !== 'string' || !USER_ID_PATTERN.test(userId)) {
    throw new Error('Invalid user ID for TOTP secret.');
  }
  return Buffer.from(userId.toLowerCase(), 'utf8');
}

function generateTotpSecret() {
  return generateSecret({ length: TOTP_SECRET_BYTES });
}

function encryptTotpSecret(secret, userId) {
  const plaintext = Buffer.from(requireSecret(secret), 'utf8');
  const { encryptionKey, keyId } = getMfaConfig();
  const nonce = crypto.randomBytes(ENCRYPTION_NONCE_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, nonce);
  cipher.setAAD(userAssociatedData(userId));

  return {
    ciphertext: Buffer.concat([cipher.update(plaintext), cipher.final()]),
    nonce,
    authTag: cipher.getAuthTag(),
    keyId,
  };
}

function decryptTotpSecret(encrypted, userId) {
  const { encryptionKey, keyId } = getMfaConfig();
  if (
    !encrypted
    || encrypted.keyId !== keyId
    || !Buffer.isBuffer(encrypted.ciphertext)
    || encrypted.ciphertext.length === 0
    || !Buffer.isBuffer(encrypted.nonce)
    || encrypted.nonce.length !== ENCRYPTION_NONCE_BYTES
    || !Buffer.isBuffer(encrypted.authTag)
    || encrypted.authTag.length !== 16
  ) {
    throw new Error('Invalid or unavailable TOTP secret record.');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey,
    encrypted.nonce,
  );
  decipher.setAAD(userAssociatedData(userId));
  decipher.setAuthTag(encrypted.authTag);
  const plaintext = Buffer.concat([
    decipher.update(encrypted.ciphertext),
    decipher.final(),
  ]).toString('utf8');

  return requireSecret(plaintext);
}

function createTotpUri(secret, accountLabel) {
  requireSecret(secret);
  if (typeof accountLabel !== 'string' || !accountLabel.trim()) {
    throw new Error('Invalid TOTP account label.');
  }

  // The URI contains the secret. Return it only from the authenticated setup
  // response and never include it in logs, errors, or status responses.
  return generateURI({
    issuer: TOTP_ISSUER,
    label: accountLabel,
    secret,
    algorithm: 'sha1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
  });
}

async function verifyTotpCode(secret, code, { lastAcceptedStep = null } = {}) {
  requireSecret(secret);
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return { valid: false };
  }
  if (
    lastAcceptedStep !== null
    && (!Number.isSafeInteger(lastAcceptedStep) || lastAcceptedStep < 0)
  ) {
    throw new Error('Invalid TOTP replay state.');
  }
  const result = await verify({
    secret,
    token: code,
    strategy: 'totp',
    algorithm: 'sha1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    epochTolerance: TOTP_PERIOD_SECONDS,
  });

  if (!result.valid || (lastAcceptedStep !== null && result.timeStep <= lastAcceptedStep)) {
    return { valid: false };
  }

  // Callers must conditionally store this step in the same transaction as any
  // challenge consumption or session issuance. This check alone is not atomic.
  return { valid: true, timeStep: result.timeStep };
}

module.exports = {
  createTotpUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  verifyTotpCode,
};
