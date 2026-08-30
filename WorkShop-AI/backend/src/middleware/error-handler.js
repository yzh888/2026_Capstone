function errorHandler(error, _request, response, _next) {
  const invalidJson = error instanceof SyntaxError && error.status === 400 && 'body' in error;
  const statusCode = invalidJson
    ? 400
    : Number.isInteger(error.statusCode)
      ? error.statusCode
      : 500;
  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error(error);
  }

  const payload = {
    error: {
      code: invalidJson
        ? 'INVALID_JSON'
        : isServerError
          ? 'INTERNAL_SERVER_ERROR'
          : error.code || 'REQUEST_ERROR',
      message: invalidJson
        ? 'Request body contains invalid JSON.'
        : isServerError
          ? 'An unexpected error occurred.'
          : error.message || 'Request failed.',
    },
  };

  if (!isServerError && error.details) {
    payload.error.details = error.details;
  }

  response.status(statusCode).json(payload);
}

module.exports = { errorHandler };
