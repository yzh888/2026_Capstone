const { serverConfig } = require('../config/env');
const { AppError } = require('../utils/app-error');

async function requestAiRecommendations(payload) {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, serverConfig.aiServiceTimeoutMs);

  try {
    const response = await fetch(
      `${serverConfig.aiServiceUrl}/ai/integrated-recommendations`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      },
    );

    const responseText = await response.text();

    let responseBody;
    try {
      responseBody = responseText
        ? JSON.parse(responseText)
        : null;
    } catch {
      throw new AppError(
        502,
        'AI_INVALID_RESPONSE',
        'The AI service returned invalid JSON.',
      );
    }

    if (!response.ok) {
      const details =
        responseBody?.detail ||
        responseBody?.error?.message ||
        `AI service returned HTTP ${response.status}.`;

      throw new AppError(
        502,
        'AI_REQUEST_FAILED',
        String(details),
      );
    }

    if (!Array.isArray(responseBody)) {
      throw new AppError(
        502,
        'AI_INVALID_RESPONSE',
        'The AI service did not return a ranking array.',
      );
    }

    return responseBody;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (error.name === 'AbortError') {
      throw new AppError(
        504,
        'AI_TIMEOUT',
        'The AI recommendation service timed out.',
      );
    }

    throw new AppError(
      502,
      'AI_UNAVAILABLE',
      'The AI recommendation service is unavailable.',
    );
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  requestAiRecommendations,
};