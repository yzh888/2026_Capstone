const argon2 = require('argon2');
const { exchangeCodeForProfile, verifyGoogleIdToken } = require('./google.service');
const { withTransaction } = require('../config/database');
const authRepository = require('../repositories/auth.repository');
const userRepository = require('../repositories/user.repository');
const { AppError } = require('../utils/app-error');
const {
  createTokenPair,
  hashRefreshToken,
  verifyRefreshToken,
} = require('./token.service');

const passwordHashOptions = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

function isUniqueViolation(error, constraint) {
  return error && error.code === '23505' && error.constraint === constraint;
}

async function persistTokenPair(
  client,
  user,
  authAccountId,
  {
    expectedAuthVersion,
    unavailableError = new AppError(
      403,
      'ACCOUNT_NOT_AVAILABLE',
      'This account is not available.',
    ),
  } = {},
) {
  // Hold the users row until this transaction commits. A concurrent admin
  // suspension must wait, then revoke any refresh token issued here.
  const lock = await client.query(
    'SELECT id FROM users WHERE id = $1 FOR SHARE',
    [user.id],
  );
  const authState = lock.rowCount > 0
    ? await userRepository.findAuthStateById(user.id, client)
    : null;

  if (
    !authState
    || authState.accountStatus !== 'active'
    || (
      expectedAuthVersion !== undefined
      && expectedAuthVersion !== authState.authVersion
    )
  ) {
    throw unavailableError;
  }

  const tokens = createTokenPair(
    { id: authState.id, roles: authState.roles },
    authState.authVersion,
  );
  await authRepository.createRefreshToken(client, {
    ...tokens.record,
    authAccountId,
  });

  return {
    ...tokens,
    user: {
      ...user,
      accountStatus: authState.accountStatus,
      roles: authState.roles,
    },
  };
}

async function register({ email, name, password }) {
  const passwordHash = await argon2.hash(password, passwordHashOptions);

  try {
    return await withTransaction(async (client) => {
      const user = await userRepository.createUser(client, {
        displayName: name,
        email,
      });
      const authAccount = await authRepository.createPasswordAccount(client, {
        passwordHash,
        userId: user.id,
      });
      await userRepository.assignRoleByCode(client, user.id, 'customer');
      user.roles = ['customer'];
      const tokens = await persistTokenPair(client, user, authAccount.id);

      return { user: tokens.user, tokens: tokens.response };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'users_email_unique')) {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'An account already uses this email.');
    }
    throw error;
  }
}

async function login({ email, password }) {
  const account = await authRepository.findPasswordAccountByEmail(email);

  if (!account) {
    await argon2.hash(password, passwordHashOptions);
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }

  const passwordMatches = await argon2.verify(account.passwordHash, password);
  if (!passwordMatches || account.user.accountStatus !== 'active') {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }

  const tokenPair = await withTransaction(async (client) => (
    persistTokenPair(client, account.user, account.authAccountId, {
      unavailableError: new AppError(
        401,
        'INVALID_CREDENTIALS',
        'Email or password is incorrect.',
      ),
    })
  ));

  return { user: tokenPair.user, tokens: tokenPair.response };
}

async function refresh(refreshToken) {
  let payload;

  try {
    payload = verifyRefreshToken(refreshToken);
  } catch (_error) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
  }

  const tokenHash = hashRefreshToken(refreshToken);

  return withTransaction(async (client) => {
    // Lock the users row before the refresh-token row. The admin suspension
    // will lock them in the same order when it updates and revokes tokens.
    await client.query(
      'SELECT id FROM users WHERE id = $1 FOR SHARE',
      [payload.sub],
    );

    const storedToken = await authRepository.findRefreshTokenForUpdate(client, tokenHash);
    const now = new Date();

    if (
      !storedToken
      || storedToken.id !== payload.jti
      || storedToken.userId !== payload.sub
      || storedToken.revokedAt
      || storedToken.expiresAt <= now
    ) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
    }

    const user = await userRepository.findUserById(storedToken.userId, client);
    if (!user || user.accountStatus !== 'active') {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
    }

    const nextTokenPair = await persistTokenPair(
      client,
      user,
      storedToken.authAccountId,
      {
        expectedAuthVersion: payload.authVersion,
        unavailableError: new AppError(
          401,
          'INVALID_REFRESH_TOKEN',
          'Refresh token is invalid or expired.',
        ),
      },
    );
    await authRepository.rotateRefreshToken(client, storedToken.id, nextTokenPair.record.id);

    return { user: nextTokenPair.user, tokens: nextTokenPair.response };
  });
}

async function loginWithGoogleProfile(profile) {
  const existing = await authRepository.findOAuthAccount('google', profile.providerUserId);

  if (existing) {
    if (existing.user.accountStatus !== 'active') {
      throw new AppError(403, 'ACCOUNT_NOT_AVAILABLE', 'This account is not available.');
    }
    const tokens = await withTransaction(async (client) => (
      persistTokenPair(client, existing.user, existing.authAccountId)
    ));
    return { user: tokens.user, tokens: tokens.response, isNewUser: false };
  }

  return withTransaction(async (client) => {
    let user = await userRepository.findUserByEmail(profile.email, client);
    // Only a brand-new users row counts as a signup. Linking Google to an
    // account that already exists must never change the roles it already has.
    const isNewUser = !user;

    if (user) {
      if (user.accountStatus !== 'active') {
        throw new AppError(403, 'ACCOUNT_NOT_AVAILABLE', 'This account is not available.');
      }
    } else {
      user = await userRepository.createUser(client, {
        displayName: profile.displayName,
        email: profile.email,
      });
      await userRepository.assignRoleByCode(client, user.id, 'customer');
      user.roles = ['customer'];
    }

    const authAccount = await authRepository.createOAuthAccount(client, {
      userId: user.id,
      provider: 'google',
      providerUserId: profile.providerUserId,
    });

    const tokens = await persistTokenPair(client, user, authAccount.id);
    return { user: tokens.user, tokens: tokens.response, isNewUser };
  });
}

async function loginWithGoogle(code) {
  const profile = await exchangeCodeForProfile(code);
  return loginWithGoogleProfile(profile);
}

async function loginWithGoogleIdToken(idToken) {
  const profile = await verifyGoogleIdToken(idToken);
  return loginWithGoogleProfile(profile);
}

async function logout(refreshToken) {
  try {
    verifyRefreshToken(refreshToken);
  } catch (_error) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
  }

  await authRepository.revokeRefreshTokenByHash(hashRefreshToken(refreshToken));
}

module.exports = {
  login,
  loginWithGoogle,
  loginWithGoogleIdToken,
  logout,
  refresh,
  register,
};