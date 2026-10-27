const mfaRepository = require('../repositories/mfa.repository');
const userRepository = require('../repositories/user.repository');
const { verifyAccessToken } = require('../services/token.service');
const { AppError } = require('../utils/app-error');

async function authenticate(request, _response, next) {
  const authorization = request.get('authorization');
  const match = authorization && authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return next(new AppError(
      401,
      'AUTHENTICATION_REQUIRED',
      'Authentication is required.',
    ));
  }

  let payload;

  try {
    payload = verifyAccessToken(match[1]);
  } catch (_error) {
    return next(new AppError(
      401,
      'INVALID_ACCESS_TOKEN',
      'Access token is invalid or expired.',
    ));
  }

  let authState;

  try {
    authState = await userRepository.findAuthStateById(payload.sub);
  } catch (error) {
    return next(error);
  }

  if (
    !authState
    || authState.accountStatus !== 'active'
    || authState.authVersion !== payload.authVersion
  ) {
    return next(new AppError(
      401,
      'ACCOUNT_NOT_AVAILABLE',
      'The authenticated account is unavailable.',
    ));
  }

  let mfaStatus;
  try {
    mfaStatus = await mfaRepository.getTotpStatus(authState.id);
  } catch (error) {
    return next(error);
  }

  // Apply the current database policy to existing sessions too. An admin
  // without enrollment and an enabled user with a pre-MFA token cannot use
  // ordinary API routes, even if that token has not expired yet.
  if (
    (authState.roles.includes('admin') || mfaStatus.enabled)
    && (!mfaStatus.enabled || payload.mfaAt === null)
  ) {
    return next(new AppError(
      401,
      'MFA_REQUIRED',
      'Sign in again to complete two-factor authentication.',
    ));
  }

  const currentRoles = new Set(authState.roles);

  if (payload.roles.includes('admin') && !currentRoles.has('admin')) {
    return next(new AppError(
      401,
      'ACCOUNT_NOT_AVAILABLE',
      'The authenticated account is unavailable.',
    ));
  }

  request.auth = {
    userId: authState.id,
    roles: payload.roles.filter((role) => currentRoles.has(role)),
  };

  return next();
}

function optionalAuthenticate(request, response, next) {
  if (!request.get('authorization')) {
    return next();
  }

  return authenticate(request, response, next);
}

module.exports = { authenticate, optionalAuthenticate };
