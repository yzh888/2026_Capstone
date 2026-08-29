const { verifyAccessToken } = require('../services/token.service');
const { AppError } = require('../utils/app-error');

function authenticate(request, _response, next) {
  const authorization = request.get('authorization');
  const match = authorization && authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.'));
  }

  try {
    const payload = verifyAccessToken(match[1]);
    request.auth = {
      userId: payload.sub,
      roles: payload.roles,
    };
    return next();
  } catch (_error) {
    return next(new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.'));
  }
}

function optionalAuthenticate(request, response, next) {
  if (!request.get('authorization')) {
    return next();
  }

  return authenticate(request, response, next);
}

module.exports = { authenticate, optionalAuthenticate };
