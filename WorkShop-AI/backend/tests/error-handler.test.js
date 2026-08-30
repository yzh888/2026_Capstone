const { errorHandler } = require('../src/middleware/error-handler');

describe('Central API error handling', () => {
  test('does not expose database error codes or details for server errors', () => {
    const response = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };
    const databaseError = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
      constraint: 'sensitive_internal_constraint',
      detail: 'Key (email)=(private@example.test) already exists.',
    });
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      errorHandler(databaseError, {}, response, jest.fn());
    } finally {
      consoleError.mockRestore();
    }

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
  });
});
