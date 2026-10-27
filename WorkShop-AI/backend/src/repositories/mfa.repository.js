const { getPool } = require('../config/database');

function queryable(client) {
  return client || getPool();
}

function mapEncryptedSecret(row, prefix) {
  if (!row[`${prefix}_ciphertext`]) return null;
  return {
    ciphertext: row[`${prefix}_ciphertext`],
    nonce: row[`${prefix}_nonce`],
    authTag: row[`${prefix}_auth_tag`],
    keyId: row[`${prefix}_key_id`],
  };
}

function mapTotp(row) {
  if (!row) return null;
  return {
    userId: row.user_id,
    secret: mapEncryptedSecret(row, 'secret'),
    enabledAt: row.enabled_at,
    lastAcceptedStep: row.last_accepted_step === null
      ? null
      : Number(row.last_accepted_step),
    pendingSecret: mapEncryptedSecret(row, 'pending_secret'),
    pendingExpiresAt: row.pending_expires_at,
    pendingFailedAttempts: row.pending_failed_attempts,
    failedAttempts: row.failed_attempts,
    lockedUntil: row.locked_until,
  };
}

// Use only with a transaction client, after locking the users row. The lock
// order is users -> mfa_challenges -> user_totp -> recovery codes.
async function findTotpForUpdate(client, userId) {
  const result = await client.query(
    'SELECT * FROM user_totp WHERE user_id = $1 FOR UPDATE',
    [userId],
  );
  return mapTotp(result.rows[0]);
}

async function getTotpStatus(userId, client) {
  const result = await queryable(client).query(
    `
      SELECT enabled_at, pending_expires_at,
        (SELECT COUNT(*)::INTEGER
         FROM mfa_recovery_codes
         WHERE user_id = $1 AND used_at IS NULL) AS recovery_codes_remaining
      FROM user_totp
      WHERE user_id = $1
    `,
    [userId],
  );
  const row = result.rows[0];
  if (!row) {
    return {
      enabled: false,
      enabledAt: null,
      pending: false,
      pendingExpiresAt: null,
      recoveryCodesRemaining: 0,
    };
  }

  const pending = row.pending_expires_at instanceof Date
    && row.pending_expires_at > new Date();
  return {
    enabled: Boolean(row.enabled_at),
    enabledAt: row.enabled_at,
    pending,
    pendingExpiresAt: pending ? row.pending_expires_at : null,
    recoveryCodesRemaining: row.recovery_codes_remaining,
  };
}

// An unexpired pending secret cannot be silently replaced to reset its
// failure counter. After expiry, a new setup may replace it.
async function startPendingEnrollment(client, userId, encrypted, expiresAt) {
  const result = await client.query(
    `
      INSERT INTO user_totp (
        user_id, pending_secret_ciphertext, pending_secret_nonce,
        pending_secret_auth_tag, pending_secret_key_id, pending_expires_at
      )
      SELECT $1, $2, $3, $4, $5, $6
      FROM users
      WHERE id = $1 AND account_status = 'active'
        AND $6 > clock_timestamp()
      ON CONFLICT (user_id) DO UPDATE SET
        pending_secret_ciphertext = EXCLUDED.pending_secret_ciphertext,
        pending_secret_nonce = EXCLUDED.pending_secret_nonce,
        pending_secret_auth_tag = EXCLUDED.pending_secret_auth_tag,
        pending_secret_key_id = EXCLUDED.pending_secret_key_id,
        pending_expires_at = EXCLUDED.pending_expires_at,
        pending_failed_attempts = 0
      WHERE user_totp.enabled_at IS NULL
        AND (user_totp.pending_expires_at IS NULL
             OR user_totp.pending_expires_at <= clock_timestamp())
      RETURNING user_id
    `,
    [userId, encrypted.ciphertext, encrypted.nonce, encrypted.authTag,
      encrypted.keyId, expiresAt],
  );
  return result.rowCount > 0;
}

// The service must commit this update even when it returns a failed-code
// response; throwing inside its transaction would roll back the attempt.
async function recordPendingFailure(client, userId) {
  const result = await client.query(
    `
      UPDATE user_totp
      SET pending_failed_attempts = pending_failed_attempts + 1
      WHERE user_id = $1 AND enabled_at IS NULL
        AND pending_secret_ciphertext IS NOT NULL
        AND pending_expires_at > clock_timestamp()
        AND pending_failed_attempts < 5
      RETURNING pending_failed_attempts
    `,
    [userId],
  );
  return result.rows[0]?.pending_failed_attempts ?? null;
}

// The caller verifies the code and stores its matched time step here in the
// same transaction as recovery-code creation and session revocation.
async function activatePendingEnrollment(client, userId, timeStep) {
  const result = await client.query(
    `
      UPDATE user_totp
      SET secret_ciphertext = pending_secret_ciphertext,
          secret_nonce = pending_secret_nonce,
          secret_auth_tag = pending_secret_auth_tag,
          secret_key_id = pending_secret_key_id,
          enabled_at = clock_timestamp(),
          last_accepted_step = $2,
          pending_secret_ciphertext = NULL,
          pending_secret_nonce = NULL,
          pending_secret_auth_tag = NULL,
          pending_secret_key_id = NULL,
          pending_expires_at = NULL,
          pending_failed_attempts = 0,
          failed_attempts = 0,
          locked_until = NULL
      WHERE user_id = $1 AND enabled_at IS NULL
        AND pending_secret_ciphertext IS NOT NULL
        AND pending_expires_at > clock_timestamp()
        AND pending_failed_attempts < 5
      RETURNING enabled_at
    `,
    [userId, timeStep],
  );
  return result.rows[0]?.enabled_at ?? null;
}

// This conditional write, within the caller's transaction, is the atomic
// replay check. Only one concurrent use of a time step can succeed.
async function acceptTotpStep(client, userId, timeStep) {
  const result = await client.query(
    `
      UPDATE user_totp
      SET last_accepted_step = $2,
          failed_attempts = 0,
          locked_until = NULL
      WHERE user_id = $1 AND enabled_at IS NOT NULL
        AND last_accepted_step < $2
        AND (locked_until IS NULL OR locked_until <= clock_timestamp())
      RETURNING user_id
    `,
    [userId, timeStep],
  );
  return result.rowCount > 0;
}

async function recordTotpFailure(client, userId) {
  const result = await client.query(
    `
      WITH current_state AS (
        SELECT user_id,
          CASE WHEN locked_until IS NOT NULL
                    AND locked_until <= clock_timestamp()
               THEN 1 ELSE failed_attempts + 1 END AS next_attempts
        FROM user_totp
        WHERE user_id = $1 AND enabled_at IS NOT NULL
          AND (locked_until IS NULL OR locked_until <= clock_timestamp())
        FOR UPDATE
      )
      UPDATE user_totp AS totp
      SET failed_attempts = current_state.next_attempts,
          locked_until = CASE WHEN current_state.next_attempts >= 5
            THEN clock_timestamp() + INTERVAL '15 minutes'
            ELSE NULL END
      FROM current_state
      WHERE totp.user_id = current_state.user_id
      RETURNING totp.failed_attempts, totp.locked_until
    `,
    [userId],
  );
  return result.rows[0]
    ? {
      failedAttempts: result.rows[0].failed_attempts,
      lockedUntil: result.rows[0].locked_until,
    }
    : null;
}

async function clearTotpFailures(client, userId) {
  await client.query(
    `
      UPDATE user_totp
      SET failed_attempts = 0, locked_until = NULL
      WHERE user_id = $1 AND enabled_at IS NOT NULL
    `,
    [userId],
  );
}

// Admin self-service disable is blocked here as a second policy check. The
// auth service must also verify recent re-authentication and current roles.
async function deleteEnabledTotp(client, userId) {
  const result = await client.query(
    `
      DELETE FROM user_totp AS totp
      WHERE totp.user_id = $1 AND totp.enabled_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_roles
          JOIN roles ON roles.id = user_roles.role_id
          WHERE user_roles.user_id = totp.user_id AND roles.code = 'admin'
        )
      RETURNING totp.user_id
    `,
    [userId],
  );
  return result.rowCount > 0;
}

async function createChallenge(client, challenge) {
  const result = await client.query(
    `
      INSERT INTO mfa_challenges (
        user_id, token_hash, purpose, first_factor_provider,
        provider_user_id, auth_version_at_issue, expires_at
      )
      SELECT $1, $2, $3, $4, $5, $6, $7
      FROM users
      WHERE id = $1 AND account_status = 'active'
        AND auth_version = $6
        AND $7 > clock_timestamp()
      RETURNING id
    `,
    [challenge.userId, challenge.tokenHash, challenge.purpose,
      challenge.firstFactorProvider, challenge.providerUserId,
      challenge.authVersionAtIssue, challenge.expiresAt],
  );
  return result.rows[0]?.id ?? null;
}

// Read only enough to lock the users row first. Recheck the challenge under
// FOR UPDATE afterwards; it may be consumed or expired between these calls.
async function findChallengeUserId(tokenHash, client) {
  const result = await queryable(client).query(
    'SELECT user_id FROM mfa_challenges WHERE token_hash = $1',
    [tokenHash],
  );
  return result.rows[0]?.user_id ?? null;
}

async function findChallengeForUpdate(client, tokenHash) {
  const result = await client.query(
    `
      SELECT id, user_id, purpose, first_factor_provider,
        provider_user_id, auth_version_at_issue, attempts_remaining,
        expires_at, consumed_at
      FROM mfa_challenges
      WHERE token_hash = $1
      FOR UPDATE
    `,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    purpose: row.purpose,
    firstFactorProvider: row.first_factor_provider,
    providerUserId: row.provider_user_id,
    authVersionAtIssue: row.auth_version_at_issue,
    attemptsRemaining: row.attempts_remaining,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
  };
}

// Commit on an invalid second factor; do not throw from the transaction.
async function recordChallengeFailure(client, challengeId) {
  const result = await client.query(
    `
      UPDATE mfa_challenges
      SET attempts_remaining = attempts_remaining - 1
      WHERE id = $1 AND consumed_at IS NULL
        AND expires_at > clock_timestamp() AND attempts_remaining > 0
      RETURNING attempts_remaining
    `,
    [challengeId],
  );
  return result.rows[0]?.attempts_remaining ?? null;
}

async function consumeChallenge(client, challengeId) {
  const result = await client.query(
    `
      UPDATE mfa_challenges
      SET consumed_at = clock_timestamp()
      WHERE id = $1 AND consumed_at IS NULL
        AND expires_at > clock_timestamp() AND attempts_remaining > 0
      RETURNING id
    `,
    [challengeId],
  );
  return result.rowCount > 0;
}

async function invalidateOpenChallengesForUser(client, userId) {
  const result = await client.query(
    `
      UPDATE mfa_challenges
      SET consumed_at = clock_timestamp()
      WHERE user_id = $1 AND consumed_at IS NULL
    `,
    [userId],
  );
  return result.rowCount;
}

// Lock the TOTP row so concurrent rotations cannot leave both code sets valid.
// The caller locks users first and passes only hashes of high-entropy codes.
async function replaceRecoveryCodeHashes(client, userId, codeHashes) {
  if (
    !Array.isArray(codeHashes)
    || codeHashes.length === 0
    || codeHashes.some((hash) => typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))
    || new Set(codeHashes).size !== codeHashes.length
  ) {
    throw new Error('Invalid recovery-code hashes.');
  }

  const lock = await client.query(
    `
      SELECT user_id FROM user_totp
      WHERE user_id = $1 AND enabled_at IS NOT NULL
      FOR UPDATE
    `,
    [userId],
  );
  if (lock.rowCount === 0) return false;

  await client.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [userId]);
  const inserted = await client.query(
    `
      INSERT INTO mfa_recovery_codes (user_id, code_hash)
      SELECT $1, codes.code_hash
      FROM UNNEST($2::TEXT[]) AS codes(code_hash)
      JOIN user_totp ON user_totp.user_id = $1
      WHERE user_totp.enabled_at IS NOT NULL
    `,
    [userId, codeHashes],
  );
  if (inserted.rowCount !== codeHashes.length) {
    throw new Error('Recovery-code rotation was incomplete.');
  }
  return true;
}

// Conditional UPDATE gives at most one success for a code, including across
// concurrent requests. Issue the session in this same transaction.
async function consumeRecoveryCodeHash(client, userId, codeHash) {
  const result = await client.query(
    `
      UPDATE mfa_recovery_codes
      SET used_at = clock_timestamp()
      WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
      RETURNING id
    `,
    [userId, codeHash],
  );
  return result.rowCount > 0;
}

module.exports = {
  acceptTotpStep,
  activatePendingEnrollment,
  clearTotpFailures,
  consumeChallenge,
  consumeRecoveryCodeHash,
  createChallenge,
  deleteEnabledTotp,
  findChallengeForUpdate,
  findChallengeUserId,
  findTotpForUpdate,
  getTotpStatus,
  invalidateOpenChallengesForUser,
  recordChallengeFailure,
  recordPendingFailure,
  recordTotpFailure,
  replaceRecoveryCodeHashes,
  startPendingEnrollment,
};
