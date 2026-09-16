const {
  getGeoapifyConfig,
} = require('../config/env');
const {
  AppError,
} = require('../utils/app-error');

const GEOAPIFY_AUTOCOMPLETE_URL =
  'https://api.geoapify.com/v1/geocode/autocomplete';

function optionalText(value) {
  return typeof value === 'string'
    ? value.trim()
    : '';
}

function normalizeGeoapifyResult(result) {
  if (result.lat === null || result.lat === undefined || result.lon === null || result.lon === undefined) {
    return null;
  }
  const latitude = Number(result.lat);
  const longitude = Number(result.lon);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const label =
    optionalText(result.formatted) ||
    optionalText(result.address_line1) ||
    optionalText(result.name);

  if (!label) {
    return null;
  }

  const mainText =
    optionalText(result.address_line1) ||
    optionalText(result.name) ||
    label;

  const secondaryText =
    optionalText(result.address_line2) ||
    [
      optionalText(result.city),
      optionalText(result.state),
      optionalText(result.country),
    ]
      .filter(Boolean)
      .join(', ');

  const fallbackId = [
    latitude,
    longitude,
    label,
  ].join(':');

  return {
    placeId:
      optionalText(result.place_id) ||
      fallbackId,
    label,
    mainText,
    secondaryText,
    latitude,
    longitude,
    resultType:
      optionalText(result.result_type) ||
      null,
  };
}

async function suggestLocations({ q }) {
  const config = getGeoapifyConfig();

  const params = new URLSearchParams({
    text: q,
    format: 'json',
    limit: '5',
    lang: 'en',
    apiKey: config.apiKey,
  });

  if (config.countryCodes) {
    params.set(
      'filter',
      `countrycode:${config.countryCodes}`,
    );
  }

  let response;

  try {
    response = await fetch(
      `${GEOAPIFY_AUTOCOMPLETE_URL}?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(
          config.timeoutMs,
        ),
      },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === 'TimeoutError'
    ) {
      throw new AppError(
        504,
        'LOCATION_PROVIDER_TIMEOUT',
        'The location service timed out.',
      );
    }

    throw new AppError(
      502,
      'LOCATION_PROVIDER_UNAVAILABLE',
      'The location service is temporarily unavailable.',
    );
  }

  if (!response.ok) {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_ERROR',
      'The location service could not complete the request.',
    );
  }

  let body;

  try {
    body = await response.json();
  } catch {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_INVALID_RESPONSE',
      'The location service returned an invalid response.',
    );
  }

  if (!Array.isArray(body.results)) {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_INVALID_RESPONSE',
      'The location service returned an invalid response.',
    );
  }

  const suggestions = body.results
    .map(normalizeGeoapifyResult)
    .filter(Boolean);

  return { suggestions };
}

module.exports = {
  suggestLocations,
};