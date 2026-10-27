const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { getAuthConfig } = require('../config/env');

const jwtIssuer = 'workshop-ai-api';
const jwtAudience = 'workshop-ai-client';

function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function requireAuthVersion(version) {
  if (!Number.isSafeInteger(version) || version < 0) {
    throw new Error('Invalid account authentication version.');
  }

  return version;
}

function readAuthVersion(payload) {
  // Tokens issued before this claim existed belong to version 0.
  const version = payload.authVersion === undefined
    ? 0
    : payload.authVersion;

  return requireAuthVersion(version);
}

function requireMfaAt(mfaAt) {
  if (
    !Number.isSafeInteger(mfaAt)
    || mfaAt < 0
    || mfaAt > Math.floor(Date.now() / 1000)
  ) {
    throw new Error('Invalid MFA authentication time.');
  }
  return mfaAt;
}

function readMfaAt(payload) {
  if (payload.mfaAt === undefined) return null;
  const mfaAt = requireMfaAt(payload.mfaAt);
  if (!Number.isSafeInteger(payload.iat) || mfaAt > payload.iat) {
    throw new Error('Invalid MFA authentication time.');
  }
  return mfaAt;
}

function createTokenPair(user, authVersion = 0, { mfaAt = null } = {}) {
  requireAuthVersion(authVersion);
  const verifiedMfaAt = mfaAt === null ? null : requireMfaAt(mfaAt);
  const mfaClaims = verifiedMfaAt === null ? {} : { mfaAt: verifiedMfaAt };

  const config = getAuthConfig();
  const refreshTokenId = crypto.randomUUID();
  const roles = [...user.roles].sort();
  const accessToken = jwt.sign(
    { roles, type: 'access', authVersion, ...mfaClaims },
    config.accessSecret,
    {
      algorithm: 'HS256',
      audience: jwtAudience,
      expiresIn: config.accessExpiresIn,
      issuer: jwtIssuer,
      subject: user.id,
    },
  );
  const refreshToken = jwt.sign(
    { type: 'refresh', authVersion, ...mfaClaims },
    config.refreshSecret,
    {
      algorithm: 'HS256',
      audience: jwtAudience,
      expiresIn: config.refreshExpiresIn,
      issuer: jwtIssuer,
      jwtid: refreshTokenId,
      subject: user.id,
    },
  );
  const refreshPayload = jwt.decode(refreshToken);

  return {
    response: {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      accessExpiresIn: config.accessExpiresIn,
      refreshExpiresIn: config.refreshExpiresIn,
    },
    record: {
      id: refreshTokenId,
      expiresAt: new Date(refreshPayload.exp * 1000),
      tokenHash: hashRefreshToken(refreshToken),
    },
  };
}

function verifyAccessToken(token) {
  const config = getAuthConfig();
  const payload = jwt.verify(token, config.accessSecret, {
    algorithms: ['HS256'],
    audience: jwtAudience,
    issuer: jwtIssuer,
  });

  if (
    payload.type !== 'access'
    || typeof payload.sub !== 'string'
    || !Array.isArray(payload.roles)
    || payload.roles.some((role) => typeof role !== 'string')
  ) {
    throw new Error('Invalid access-token claims.');
  }

  return {
    ...payload,
    authVersion: readAuthVersion(payload),
    mfaAt: readMfaAt(payload),
  };
}

function verifyRefreshToken(token) {
  const config = getAuthConfig();
  const payload = jwt.verify(token, config.refreshSecret, {
    algorithms: ['HS256'],
    audience: jwtAudience,
    issuer: jwtIssuer,
  });

  if (
    payload.type !== 'refresh'
    || typeof payload.sub !== 'string'
    || typeof payload.jti !== 'string'
  ) {
    throw new Error('Invalid refresh-token claims.');
  }

  return {
    ...payload,
    authVersion: readAuthVersion(payload),
    mfaAt: readMfaAt(payload),
  };
}

module.exports = {
  createTokenPair,
  hashRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
};
