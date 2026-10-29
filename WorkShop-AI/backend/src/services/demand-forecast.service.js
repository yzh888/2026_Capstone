const { serverConfig } = require('../config/env');
const { AppError } = require('../utils/app-error');

async function requestDemand(pathname, query = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), serverConfig.aiServiceTimeoutMs);
  const queryString = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== null),
  ).toString();

  try {
    const response = await fetch(
      `${serverConfig.aiServiceUrl}${pathname}${queryString ? `?${queryString}` : ''}`,
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new AppError(
        response.status === 422 ? 422 : 502,
        response.status === 422 ? 'DEMAND_FORECAST_INPUT_INVALID' : 'AI_REQUEST_FAILED',
        String(body?.detail || 'Demand forecasting service returned an error.'),
      );
    }
    if (!body || typeof body !== 'object') {
      throw new AppError(502, 'AI_INVALID_RESPONSE', 'Demand forecasting returned an invalid response.');
    }
    return body;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error.name === 'AbortError') {
      throw new AppError(504, 'AI_TIMEOUT', 'Demand forecasting timed out.');
    }
    throw new AppError(502, 'AI_UNAVAILABLE', 'Demand forecasting is unavailable.');
  } finally {
    clearTimeout(timeout);
  }
}

async function getCatalogue() {
  const result = await requestDemand('/ai/demand-forecast/catalogue');
  if (!Array.isArray(result.categories) || !Array.isArray(result.regions)
      || !Array.isArray(result.supportedCategories)) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Demand catalogue is incomplete.');
  }
  return result;
}

async function getForecast({ category, region, days }) {
  const result = await requestDemand('/ai/demand-forecast', { category, region, days });
  if (!Array.isArray(result.history) || !Array.isArray(result.forecast)
      || !result.model || result.model.isProxy !== true) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Demand forecast is incomplete.');
  }
  return result;
}

module.exports = { getCatalogue, getForecast };
