const crypto = require('node:crypto');
const { withTransaction } = require('../config/database');
const authRepository = require('../repositories/auth.repository');
const mfaRepository = require('../repositories/mfa.repository');
const userRepository = require('../repositories/user.repository');
const { disconnectUserSockets } = require('../realtime/realtime.server');
const { AppError } = require('../utils/app-error');
const { verifyAccessToken } = require('./token.service');
const {
  createTotpUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  verifyTotpCode,
} = require('./totp.service');

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ENROLLMENT_TTL_MS = 10 * 60 * 1000;
const RECENT_MFA_SECONDS = 5 * 60;
const RECOVERY_CODE_COUNT = 10;
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const RECOVERY_CODE_PATTERN = /^[0-9A-F]{32}$/;

function invalidChallenge() {
  return new AppError(401, 'INVALID_MFA_CHALLENGE', 'MFA challenge is invalid or expired.');
}

function invalidFactor() {
  return new AppError(401, 'INVALID_MFA_CODE', 'Second-factor verification failed.');
}

function hashChallengeToken(token) {
  if (typeof token !== 'string' || !CHALLENGE_PATTERN.test(token)) return null;
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function normalizeRecoveryCode(code) {
  if (typeof code !== 'string' || code.length > 64) return null;
  const normalized = code.replaceAll('-', '').toUpperCase();
  return RECOVERY_CODE_PATTERN.test(normalized) ? normalized : null;
}

function hashRecoveryCode(code) {
  const normalized = normalizeRecoveryCode(code);
  return normalized
    ? crypto.createHash('sha256').update(normalized, 'utf8').digest('hex')
    : null;
}

function generateRecoveryCodes() {
  const codes = [];
  const hashes = new Set();
  while (codes.length < RECOVERY_CODE_COUNT) {
    const raw = crypto.randomBytes(16).toString('hex').toUpperCase();
    const hash = hashRecoveryCode(raw);
    if (hashes.has(hash)) continue;
    hashes.add(hash);
    codes.push(raw.match(/.{1,8}/g).join('-'));
  }
  return { codes, hashes: [...hashes] };
}

async function lockActiveUser(client, userId) {
  const locked = await client.query(
    "SELECT id, email FROM users WHERE id = $1 AND account_status = 'active' FOR UPDATE",
    [userId],
  );
  if (locked.rowCount === 0) {
    throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'This account is not available.');
  }
  const state = await userRepository.findAuthStateById(userId, client);
  if (!state || state.accountStatus !== 'active') {
    throw new AppError(401, 'ACCOUNT_NOT_AVAILABLE', 'This account is not available.');
  }
  return { ...state, email: locked.rows[0].email };
}

async function lockChallenge(client, token, purpose) {
  const tokenHash = hashChallengeToken(token);
  if (!tokenHash) throw invalidChallenge();

  // A nonlocking lookup identifies which users row to lock first. The row is
  // rechecked under FOR UPDATE before any MFA state changes or token issuance.
  const userId = await mfaRepository.findChallengeUserId(tokenHash, client);
  if (!userId) throw invalidChallenge();
  let authState;
  try {
    authState = await lockActiveUser(client, userId);
  } catch (error) {
    if (error instanceof AppError && error.code === 'ACCOUNT_NOT_AVAILABLE') {
      throw invalidChallenge();
    }
    throw error;
  }
  const challenge = await mfaRepository.findChallengeForUpdate(client, tokenHash);
  if (
    !challenge
    || challenge.userId !== userId
    || challenge.purpose !== purpose
    || challenge.authVersionAtIssue !== authState.authVersion
    || challenge.consumedAt
    || challenge.attemptsRemaining < 1
    || challenge.expiresAt <= new Date()
  ) {
    throw invalidChallenge();
  }
  return { authState, challenge };
}

function requireRecentMfaSession(accessToken, authState) {
  let payload;
  try {
    payload = verifyAccessToken(accessToken);
  } catch (_error) {
    throw new AppError(401, 'RECENT_AUTH_REQUIRED', 'Sign in again before changing 2FA.');
  }

  const age = Math.floor(Date.now() / 1000) - payload.mfaAt;
  if (
    payload.sub !== authState.id
    || payload.authVersion !== authState.authVersion
    || !Number.isSafeInteger(payload.mfaAt)
    || age < 0
    || age > RECENT_MFA_SECONDS
  ) {
    throw new AppError(401, 'RECENT_AUTH_REQUIRED', 'Sign in again before changing 2FA.');
  }
}

async function revokeSessionsAfterMfaChange(client, userId) {
  // The caller holds users FOR UPDATE. Access tokens fail their auth_version
  // check; refresh tokens and outstanding challenges are revoked as well.
  await client.query(
    'UPDATE users SET auth_version = auth_version + 1 WHERE id = $1',
    [userId],
  );
  await authRepository.revokeRefreshTokensForUser(client, userId);
  await mfaRepository.invalidateOpenChallengesForUser(client, userId);
}

async function getStatus(userId) {
  return mfaRepository.getTotpStatus(userId);
}

async function startEnrollment(userId) {
  return withTransaction(async (client) => {
    const state = await lockActiveUser(client, userId);
    if (state.roles.includes('admin')) {
      throw new AppError(403, 'ADMIN_MFA_CHALLENGE_REQUIRED', 'Admin enrollment requires a login challenge.');
    }
    const totp = await mfaRepository.findTotpForUpdate(client, userId);
    if (totp?.enabledAt || (totp?.pendingExpiresAt && totp.pendingExpiresAt > new Date())) {
      throw new AppError(409, 'MFA_SETUP_UNAVAILABLE', '2FA setup is already active.');
    }

    const secret = generateTotpSecret();
    const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS);
    const started = await mfaRepository.startPendingEnrollment(
      client, userId, encryptTotpSecret(secret, userId), expiresAt,
    );
    if (!started) {
      throw new AppError(409, 'MFA_SETUP_UNAVAILABLE', '2FA setup is unavailable.');
    }
    return { secret, otpauthUri: createTotpUri(secret, state.email), expiresAt };
  });
}

async function finishEnrollment(client, userId, totp, code) {
  if (
    !totp?.pendingSecret
    || totp.enabledAt
    || !totp.pendingExpiresAt
    || totp.pendingExpiresAt <= new Date()
    || totp.pendingFailedAttempts >= 5
  ) {
    return { status: 'unavailable' };
  }

  const secret = decryptTotpSecret(totp.pendingSecret, userId);
  const result = await verifyTotpCode(secret, code);
  if (!result.valid) {
    await mfaRepository.recordPendingFailure(client, userId);
    return { status: 'invalid' };
  }

  const enabledAt = await mfaRepository.activatePendingEnrollment(client, userId, result.timeStep);
  if (!enabledAt) return { status: 'unavailable' };
  const recovery = generateRecoveryCodes();
  const replaced = await mfaRepository.replaceRecoveryCodeHashes(client, userId, recovery.hashes);
  if (!replaced) throw new Error('Enabled 2FA account is unavailable for recovery-code creation.');
  return { status: 'enabled', enabledAt, recoveryCodes: recovery.codes };
}

function unwrapEnrollmentResult(result) {
  if (result.status === 'invalid') throw invalidFactor();
  if (result.status !== 'enabled') {
    throw new AppError(409, 'MFA_SETUP_UNAVAILABLE', '2FA setup is unavailable or expired.');
  }
  return { enabledAt: result.enabledAt, recoveryCodes: result.recoveryCodes };
}

async function confirmEnrollment(userId, code) {
  const result = await withTransaction(async (client) => {
    const state = await lockActiveUser(client, userId);
    if (state.roles.includes('admin')) {
      throw new AppError(403, 'ADMIN_MFA_CHALLENGE_REQUIRED', 'Admin enrollment requires a login challenge.');
    }
    const totp = await mfaRepository.findTotpForUpdate(client, userId);
    const outcome = await finishEnrollment(client, userId, totp, code);
    if (outcome.status === 'enabled') await revokeSessionsAfterMfaChange(client, userId);
    return outcome;
  });
  // Invalid-code counters must commit before an error is returned to HTTP.
  const enabled = unwrapEnrollmentResult(result);
  disconnectUserSockets(userId);
  return enabled;
}

// Called only after the password or Google first factor has been verified.
// This opaque token has no JWT privileges and is stored only as a hash.
async function createLoginChallenge(client, userId, firstFactorProvider, providerUserId = null) {
  if (
    !(
      (firstFactorProvider === 'password' && providerUserId === null)
      || (firstFactorProvider === 'google' && typeof providerUserId === 'string'
        && providerUserId.length > 0)
    )
  ) {
    throw new Error('Invalid first-factor provider for MFA challenge.');
  }
  const state = await lockActiveUser(client, userId);
  const totp = await mfaRepository.findTotpForUpdate(client, userId);
  const purpose = totp?.enabledAt
    ? 'login'
    : (state.roles.includes('admin') ? 'admin_enroll' : null);
  if (!purpose) {
    throw new Error('MFA challenge requested for an account without an MFA requirement.');
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const created = await mfaRepository.createChallenge(client, {
    userId,
    tokenHash: hashChallengeToken(token),
    purpose,
    firstFactorProvider,
    providerUserId,
    authVersionAtIssue: state.authVersion,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
  if (!created) throw invalidChallenge();
  return {
    mfaRequired: true,
    mfaChallenge: token,
    mfaExpiresIn: CHALLENGE_TTL_MS / 1000,
    mfaSetupRequired: purpose === 'admin_enroll',
  };
}

async function startAdminEnrollment(challengeToken) {
  return withTransaction(async (client) => {
    const { authState } = await lockChallenge(client, challengeToken, 'admin_enroll');
    if (!authState.roles.includes('admin')) throw invalidChallenge();
    const totp = await mfaRepository.findTotpForUpdate(client, authState.id);
    if (totp?.enabledAt || (totp?.pendingExpiresAt && totp.pendingExpiresAt > new Date())) {
      throw new AppError(409, 'MFA_SETUP_UNAVAILABLE', '2FA setup is already active.');
    }

    const secret = generateTotpSecret();
    const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS);
    const started = await mfaRepository.startPendingEnrollment(
      client, authState.id, encryptTotpSecret(secret, authState.id), expiresAt,
    );
    if (!started) {
      throw new AppError(409, 'MFA_SETUP_UNAVAILABLE', '2FA setup is unavailable.');
    }
    return { secret, otpauthUri: createTotpUri(secret, authState.email), expiresAt };
  });
}

async function confirmAdminEnrollment(challengeToken, code) {
  const result = await withTransaction(async (client) => {
    const { authState, challenge } = await lockChallenge(client, challengeToken, 'admin_enroll');
    if (!authState.roles.includes('admin')) throw invalidChallenge();
    const totp = await mfaRepository.findTotpForUpdate(client, authState.id);
    const outcome = await finishEnrollment(client, authState.id, totp, code);
    if (outcome.status === 'invalid') {
      await mfaRepository.recordChallengeFailure(client, challenge.id);
    } else if (outcome.status === 'enabled') {
      if (!await mfaRepository.consumeChallenge(client, challenge.id)) throw invalidChallenge();
      await revokeSessionsAfterMfaChange(client, authState.id);
    }
    return { ...outcome, userId: authState.id };
  });
  // First enrollment deliberately ends without a full admin session. The
  // admin signs in again and completes the normal TOTP login challenge.
  const enabled = unwrapEnrollmentResult(result);
  disconnectUserSockets(result.userId);
  return enabled;
}

async function consumeSecondFactor(client, userId, totp, factor) {
  if (factor?.type === 'totp') {
    if (totp.lockedUntil && totp.lockedUntil > new Date()) return false;
    const secret = decryptTotpSecret(totp.secret, userId);
    const result = await verifyTotpCode(secret, factor.code, {
      lastAcceptedStep: totp.lastAcceptedStep,
    });
    return result.valid
      ? mfaRepository.acceptTotpStep(client, userId, result.timeStep)
      : false;
  }
  if (factor?.type === 'recovery') {
    const hash = hashRecoveryCode(factor.code);
    if (!hash) return false;
    const used = await mfaRepository.consumeRecoveryCodeHash(client, userId, hash);
    if (used) await mfaRepository.clearTotpFailures(client, userId);
    return used;
  }
  return false;
}

// The callback must create the formal token pair inside this transaction.
// Neither a challenge nor a consumed factor alone grants API access.
async function completeLoginChallenge(challengeToken, factor, issueSession) {
  if (typeof issueSession !== 'function') throw new Error('Session issuer is required.');
  const result = await withTransaction(async (client) => {
    const { authState, challenge } = await lockChallenge(client, challengeToken, 'login');
    const totp = await mfaRepository.findTotpForUpdate(client, authState.id);
    if (!totp?.enabledAt || !totp.secret) throw invalidChallenge();

    const accepted = await consumeSecondFactor(client, authState.id, totp, factor);
    if (!accepted) {
      await mfaRepository.recordChallengeFailure(client, challenge.id);
      if (factor?.type === 'totp') {
        await mfaRepository.recordTotpFailure(client, authState.id);
      }
      return { status: 'invalid' };
    }
    if (!await mfaRepository.consumeChallenge(client, challenge.id)) throw invalidChallenge();
    const session = await issueSession(client, {
      authState,
      challenge,
      mfaAt: Math.floor(Date.now() / 1000),
    });
    return { status: 'complete', session };
  });
  if (result.status === 'invalid') throw invalidFactor();
  return result.session;
}

async function changeEnabledFactor(userId, accessToken, factor, operation) {
  const result = await withTransaction(async (client) => {
    const state = await lockActiveUser(client, userId);
    requireRecentMfaSession(accessToken, state);
    if (operation === 'disable' && state.roles.includes('admin')) {
      throw new AppError(403, 'ADMIN_MFA_REQUIRED', 'Admin 2FA cannot be disabled here.');
    }
    const totp = await mfaRepository.findTotpForUpdate(client, userId);
    if (!totp?.enabledAt || !totp.secret) {
      throw new AppError(409, 'MFA_NOT_ENABLED', '2FA is not enabled.');
    }

    const accepted = await consumeSecondFactor(client, userId, totp, factor);
    if (!accepted) {
      if (factor?.type === 'totp') await mfaRepository.recordTotpFailure(client, userId);
      return { status: 'invalid' };
    }
    if (operation === 'disable') {
      if (!await mfaRepository.deleteEnabledTotp(client, userId)) {
        throw new AppError(403, 'ADMIN_MFA_REQUIRED', '2FA cannot be disabled.');
      }
      await revokeSessionsAfterMfaChange(client, userId);
      return { status: 'complete', disabled: true };
    }

    const recovery = generateRecoveryCodes();
    if (!await mfaRepository.replaceRecoveryCodeHashes(client, userId, recovery.hashes)) {
      throw new AppError(409, 'MFA_NOT_ENABLED', '2FA is not enabled.');
    }
    await revokeSessionsAfterMfaChange(client, userId);
    return { status: 'complete', recoveryCodes: recovery.codes };
  });
  if (result.status === 'invalid') throw invalidFactor();
  disconnectUserSockets(userId);
  return operation === 'disable'
    ? { disabled: true }
    : { recoveryCodes: result.recoveryCodes };
}

async function disable(userId, accessToken, factor) {
  return changeEnabledFactor(userId, accessToken, factor, 'disable');
}

async function rotateRecoveryCodes(userId, accessToken, factor) {
  return changeEnabledFactor(userId, accessToken, factor, 'rotate');
}

module.exports = {
  completeLoginChallenge,
  confirmAdminEnrollment,
  confirmEnrollment,
  createLoginChallenge,
  disable,
  getStatus,
  rotateRecoveryCodes,
  startAdminEnrollment,
  startEnrollment,
};
