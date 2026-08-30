const { AppError } = require('../utils/app-error');

function requireRole(...allowedRoles) {
  const allowed = new Set(allowedRoles);

  return function roleMiddleware(request, _response, next) {
    if (!request.auth) {
      return next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.'));
    }

    if (!request.auth.roles.some((role) => allowed.has(role))) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'));
    }

    return next();
  };
}

module.exports = { requireRole };

