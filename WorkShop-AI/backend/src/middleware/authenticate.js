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

  if (!payload.roles.includes('admin')) {
    request.auth = {
      userId: payload.sub,
      roles: payload.roles,
    };
    return next();
  }

  let user;

  try {
    user = await userRepository.findUserById(payload.sub);
  } catch (error) {
    return next(error);
  }

  if (!user || user.accountStatus !== 'active') {
    return next(new AppError(
      401,
      'ACCOUNT_NOT_AVAILABLE',
      'The authenticated account is unavailable.',
    ));
  }

  const currentRoles = new Set(user.roles);

  request.auth = {
    userId: user.id,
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