const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { getAuthConfig } = require('../config/env');

const jwtIssuer = 'workshop-ai-api';
const jwtAudience = 'workshop-ai-client';

function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function createTokenPair(user) {
  const config = getAuthConfig();
  const refreshTokenId = crypto.randomUUID();
  const roles = [...user.roles].sort();
  const accessToken = jwt.sign(
    { roles, type: 'access' },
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
    { type: 'refresh' },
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

  return payload;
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

  return payload;
}

module.exports = {
  createTokenPair,
  hashRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
};

