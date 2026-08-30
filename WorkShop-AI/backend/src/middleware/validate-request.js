const { AppError } = require('../utils/app-error');

function formatIssues(error) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

function validateRequest(schemas) {
  return function requestValidationMiddleware(request, _response, next) {
    const validated = {};

    for (const [location, schema] of Object.entries(schemas)) {
      const result = schema.safeParse(request[location]);

      if (!result.success) {
        return next(
          new AppError(
            400,
            'VALIDATION_ERROR',
            'Request validation failed.',
            formatIssues(result.error),
          ),
        );
      }

      validated[location] = result.data;
    }

    request.validated = validated;
    return next();
  };
}

module.exports = { validateRequest };

