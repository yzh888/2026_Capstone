const crypto = require('node:crypto');

const { getGeoapifyConfig } = require('../config/env');
const { AppError } = require('../utils/app-error');

const GEOAPIFY_AUTOCOMPLETE_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';
const GEOAPIFY_PLACE_DETAILS_URL = 'https://api.geoapify.com/v2/place-details';
const LOCATION_SELECTION_TOKEN_VERSION = 'v1';
const LOCATION_SELECTION_TOKEN_PURPOSE = 'service-location';
const MAX_LOCATION_SELECTION_TOKEN_LENGTH = 8192;
const MAX_LOCATION_SELECTION_TOKEN_LIFETIME_SECONDS = 3600;
const SUGGESTION_LIMIT = 5;
// Without a type, Geoapify can return only amenities for a query such as
// "Camperdown, Sydney" and never the suburb itself. type=city asks Geoapify for
// city-level places (towns, suburbs and districts); the result-type filter
// below still guards what is returned.
const SERVICE_AREA_GEOAPIFY_TYPE = 'city';
const SERVICE_AREA_FETCH_LIMIT = 20;

// Geoapify result types that describe an administrative area rather than a
// building, street, amenity or postcode. Only these may become a public
// provider service area, so a house-level selection can never be published.
const SERVICE_AREA_RESULT_TYPES = new Set([
  'city',
  'county',
  'district',
  'suburb',
]);

function optionalText(value) {
  return typeof value === 'string'
    ? value.trim()
    : '';
}

function firstText(...values) {
  for (const value of values) {
    const normalized = optionalText(value);

    if (normalized) {
      return normalized;
    }
  }

  return '';
}

function normalizeCoordinates(
  latitudeValue,
  longitudeValue,
) {
  if (
    latitudeValue === null
    || latitudeValue === undefined
    || longitudeValue === null
    || longitudeValue === undefined
  ) {
    return null;
  }

  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);

  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || latitude < -90
    || latitude > 90
    || longitude < -180
    || longitude > 180
  ) {
    return null;
  }

  return {
    latitude,
    longitude,
  };
}

function normalizeResolvedLocation(
  properties,
  requestedPlaceId,
) {
  const coordinates = normalizeCoordinates(
    properties.lat,
    properties.lon,
  );

  if (!coordinates) {
    return null;
  }

  const countryCode =
    optionalText(properties.country_code)
      .toUpperCase();

  // Inner-city suburbs (for example Camperdown NSW) often come back from
  // Geoapify with only a suburb or district and no city/town/county. Fall back
  // to that name so the place is not discarded; the district check below then
  // drops the duplicate district value.
  const city = firstText(
    properties.city,
    properties.town,
    properties.village,
    properties.municipality,
    properties.county,
    properties.suburb,
    properties.district,
    properties.city_district,
  );

  const districtCandidate = firstText(
    properties.suburb,
    properties.district,
    properties.city_district,
  );

  const district =
    districtCandidate
    && districtCandidate.toLocaleLowerCase()
      !== city.toLocaleLowerCase()
      ? districtCandidate
      : null;

  const address = firstText(
    properties.formatted,
    properties.address_line1,
    properties.name,
  );

  const externalPlaceId = firstText(
    properties.place_id,
    requestedPlaceId,
  );

  if (
    !/^[A-Z]{2}$/.test(countryCode)
    || !city
    || city.length > 120
    || (district && district.length > 120)
    || !address
    || address.length > 1000
    || !externalPlaceId
    || externalPlaceId.length > 1000
  ) {
    return null;
  }

  return {
    countryCode,
    city,
    district,
    address,
    ...coordinates,
    geocodingProvider: 'geoapify',
    externalPlaceId,
  };
}

function createInvalidLocationSelectionError(
  message = 'The selected location is invalid.',
) {
  return new AppError(
    400,
    'INVALID_LOCATION_SELECTION',
    message,
  );
}

function signLocationSelectionPayload(
  encodedPayload,
  secret,
) {
  return crypto
    .createHmac('sha256', secret)
    .update(
      `${LOCATION_SELECTION_TOKEN_VERSION}.${encodedPayload}`,
      'utf8',
    )
    .digest('base64url');
}

function normalizeResultType(value) {
  const resultType = optionalText(value).toLowerCase();

  return /^[a-z_]{1,32}$/.test(resultType)
    ? resultType
    : null;
}

function createLocationSelectionToken(
  location,
  config,
  resultType = null,
) {
  const secret =
    config.selectionTokenSecret;

  const ttlSeconds =
    config.selectionTokenTtlSeconds;

  if (
    typeof secret !== 'string'
    || secret.length < 32
    || !Number.isInteger(ttlSeconds)
    || ttlSeconds < 60
    || ttlSeconds
      > MAX_LOCATION_SELECTION_TOKEN_LIFETIME_SECONDS
  ) {
    throw new AppError(
      500,
      'LOCATION_SELECTION_CONFIGURATION_ERROR',
      'Location selection is not configured correctly.',
    );
  }

  const issuedAt =
    Math.floor(Date.now() / 1000);

  const payload = {
    purpose:
      LOCATION_SELECTION_TOKEN_PURPOSE,
    provider: 'geoapify',
    issuedAt,
    expiresAt:
      issuedAt + ttlSeconds,
    location: {
      countryCode:
        location.countryCode,
      city:
        location.city,
      district:
        location.district,
      address:
        location.address,
      latitude:
        location.latitude,
      longitude:
        location.longitude,
      externalPlaceId:
        location.externalPlaceId,
      // Signed so the server, not the client, decides whether a selection
      // is coarse enough to be published as a provider service area.
      resultType:
        normalizeResultType(resultType),
    },
  };

  const encodedPayload =
    Buffer
      .from(
        JSON.stringify(payload),
        'utf8',
      )
      .toString('base64url');

  const signature =
    signLocationSelectionPayload(
      encodedPayload,
      secret,
    );

  return [
    LOCATION_SELECTION_TOKEN_VERSION,
    encodedPayload,
    signature,
  ].join('.');
}

function normalizeTokenLocation(location) {
  if (
    !location
    || typeof location !== 'object'
    || Array.isArray(location)
  ) {
    return null;
  }

  return normalizeResolvedLocation(
    {
      country_code:
        location.countryCode,
      city:
        location.city,
      district:
        location.district,
      formatted:
        location.address,
      lat:
        location.latitude,
      lon:
        location.longitude,
      place_id:
        location.externalPlaceId,
    },
    location.externalPlaceId,
  );
}

// The single verification path for every selectionToken use. Callers decide
// what the verified selection may be used for.
function verifyLocationSelectionToken(
  selectionToken,
) {
  const token =
    optionalText(selectionToken);

  if (
    !token
    || token.length
      > MAX_LOCATION_SELECTION_TOKEN_LENGTH
  ) {
    throw createInvalidLocationSelectionError();
  }

  const parts = token.split('.');

  if (
    parts.length !== 3
    || parts[0]
      !== LOCATION_SELECTION_TOKEN_VERSION
    || !/^[A-Za-z0-9_-]+$/.test(parts[1])
    || !/^[A-Za-z0-9_-]+$/.test(parts[2])
  ) {
    throw createInvalidLocationSelectionError();
  }

  const [
    version,
    encodedPayload,
    suppliedSignature,
  ] = parts;

  const config = getGeoapifyConfig();

  const expectedSignature =
    signLocationSelectionPayload(
      encodedPayload,
      config.selectionTokenSecret,
    );

  const suppliedSignatureBuffer =
    Buffer.from(
      suppliedSignature,
      'utf8',
    );

  const expectedSignatureBuffer =
    Buffer.from(
      expectedSignature,
      'utf8',
    );

  if (
    suppliedSignatureBuffer.length
      !== expectedSignatureBuffer.length
    || !crypto.timingSafeEqual(
      suppliedSignatureBuffer,
      expectedSignatureBuffer,
    )
  ) {
    throw createInvalidLocationSelectionError();
  }

  let payload;

  try {
    payload = JSON.parse(
      Buffer
        .from(
          encodedPayload,
          'base64url',
        )
        .toString('utf8'),
    );
  } catch {
    throw createInvalidLocationSelectionError();
  }

  const now =
    Math.floor(Date.now() / 1000);

  if (
    !payload
    || typeof payload !== 'object'
    || Array.isArray(payload)
    || payload.purpose
      !== LOCATION_SELECTION_TOKEN_PURPOSE
    || payload.provider !== 'geoapify'
    || !Number.isSafeInteger(
      payload.issuedAt,
    )
    || !Number.isSafeInteger(
      payload.expiresAt,
    )
    || payload.expiresAt
      <= payload.issuedAt
    || payload.expiresAt
      - payload.issuedAt
      > MAX_LOCATION_SELECTION_TOKEN_LIFETIME_SECONDS
    || payload.issuedAt > now + 60
  ) {
    throw createInvalidLocationSelectionError();
  }

  if (payload.expiresAt <= now) {
    throw new AppError(
      400,
      'LOCATION_SELECTION_EXPIRED',
      'The selected location has expired. Please select the address again.',
    );
  }

  const location =
    normalizeTokenLocation(
      payload.location,
    );

  if (!location) {
    throw createInvalidLocationSelectionError(
      'The selected location does not contain a complete supported address.',
    );
  }

  return {
    location,
    resultType:
      normalizeResultType(
        payload.location.resultType,
      ),
  };
}

function resolveLocationSelectionToken(
  selectionToken,
) {
  return verifyLocationSelectionToken(
    selectionToken,
  ).location;
}

// Verifies a selection for use as a public provider service area. Only an
// administrative area is accepted; precise addresses are rejected rather than
// trimmed, because their coordinates would still point at the address. The
// returned location deliberately carries no address text.
function resolveServiceAreaSelectionToken(
  selectionToken,
) {
  const {
    location,
    resultType,
  } = verifyLocationSelectionToken(
    selectionToken,
  );

  if (!SERVICE_AREA_RESULT_TYPES.has(resultType)) {
    throw new AppError(
      400,
      'SERVICE_AREA_LOCATION_NOT_ALLOWED',
      'Select a city or district as a service area, not a specific address.',
    );
  }

  return {
    countryCode: location.countryCode,
    city: location.city,
    district: location.district,
    latitude: location.latitude,
    longitude: location.longitude,
    geocodingProvider: location.geocodingProvider,
    externalPlaceId: location.externalPlaceId,
  };
}

function normalizeGeoapifySuggestion(
  result,
  config,
) {
  const placeId =
    optionalText(result.place_id);

  if (!placeId) {
    return null;
  }

  const location =
    normalizeResolvedLocation(
      result,
      placeId,
    );

  if (!location) {
    return null;
  }

  const label = location.address;

  const mainText =
    optionalText(result.address_line1)
    || optionalText(result.name)
    || label;

  const secondaryText =
    optionalText(result.address_line2)
    || [
      optionalText(result.city),
      optionalText(result.state),
      optionalText(result.country),
    ]
      .filter(Boolean)
      .join(', ');

  return {
    placeId,
    label,
    mainText,
    secondaryText,
    latitude:
      location.latitude,
    longitude:
      location.longitude,
    resultType:
      optionalText(result.result_type)
      || null,
    selectionToken:
      createLocationSelectionToken(
        location,
        config,
        result.result_type,
      ),
  };
}

async function fetchGeoapifyJson(
  url,
  timeoutMs,
  {
    invalidSelectionOnNotFound = false,
  } = {},
) {
  let response;

  try {
    response = await fetch(
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(
          timeoutMs,
        ),
      },
    );
  } catch (error) {
    if (
      error instanceof Error
      && error.name === 'TimeoutError'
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

  if (
    invalidSelectionOnNotFound
    && (
      response.status === 400
      || response.status === 404
    )
  ) {
    throw new AppError(
      400,
      'INVALID_LOCATION_SELECTION',
      'The selected location is not valid or is no longer available.',
    );
  }

  if (!response.ok) {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_ERROR',
      'The location service could not complete the request.',
    );
  }

  try {
    return await response.json();
  } catch {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_INVALID_RESPONSE',
      'The location service returned an invalid response.',
    );
  }
}

async function suggestLocations({ q, scope }) {
  const config = getGeoapifyConfig();
  const serviceAreaScope = scope === 'service_area';

  const params = new URLSearchParams({
    text: q,
    format: 'json',
    limit: String(serviceAreaScope ? SERVICE_AREA_FETCH_LIMIT : SUGGESTION_LIMIT),
    lang: 'en',
    apiKey: config.apiKey,
  });

  if (config.countryCodes) {
    params.set(
      'filter',
      `countrycode:${config.countryCodes}`,
    );
  }

  if (serviceAreaScope) {
    params.set('type', SERVICE_AREA_GEOAPIFY_TYPE);
  }

  const body = await fetchGeoapifyJson(
    `${GEOAPIFY_AUTOCOMPLETE_URL}?${params.toString()}`,
    config.timeoutMs,
  );

  if (!Array.isArray(body.results)) {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_INVALID_RESPONSE',
      'The location service returned an invalid response.',
    );
  }

  const suggestions = body.results
    .map(
      (result) =>
        normalizeGeoapifySuggestion(
          result,
          config,
        ),
    )
    .filter(Boolean);

  if (serviceAreaScope) {
    return {
      suggestions: suggestions
        .filter((suggestion) => SERVICE_AREA_RESULT_TYPES.has(suggestion.resultType))
        .slice(0, SUGGESTION_LIMIT),
    };
  }

  return {
    suggestions,
  };
}

async function resolveGeoapifyPlace(placeId) {
  const normalizedPlaceId =
    optionalText(placeId);

  if (
    !normalizedPlaceId
    || normalizedPlaceId.length > 1000
  ) {
    throw new AppError(
      400,
      'INVALID_LOCATION_SELECTION',
      'A valid Geoapify place ID is required.',
    );
  }

  const config = getGeoapifyConfig();

  const params = new URLSearchParams({
    id: normalizedPlaceId,
    lang: 'en',
    apiKey: config.apiKey,
  });

  const body = await fetchGeoapifyJson(
    `${GEOAPIFY_PLACE_DETAILS_URL}?${params.toString()}`,
    config.timeoutMs,
    {
      invalidSelectionOnNotFound: true,
    },
  );

  if (!Array.isArray(body.features)) {
    throw new AppError(
      502,
      'LOCATION_PROVIDER_INVALID_RESPONSE',
      'The location service returned an invalid response.',
    );
  }

  const detailsFeature = body.features.find(
    (feature) =>
      feature
      && feature.properties
      && feature.properties.feature_type
        === 'details',
  );

  if (!detailsFeature) {
    throw new AppError(
      400,
      'INVALID_LOCATION_SELECTION',
      'The selected location could not be resolved.',
    );
  }

  const location = normalizeResolvedLocation(
    detailsFeature.properties,
    normalizedPlaceId,
  );

  if (!location) {
    throw new AppError(
      400,
      'INVALID_LOCATION_SELECTION',
      'The selected location does not contain a complete supported address.',
    );
  }

  return location;
}

module.exports = {
  SERVICE_AREA_RESULT_TYPES,
  resolveGeoapifyPlace,
  resolveLocationSelectionToken,
  resolveServiceAreaSelectionToken,
  suggestLocations,
};