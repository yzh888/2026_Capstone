jest.mock('../src/config/env', () => ({
  getGeoapifyConfig: jest.fn(),
}));

const {
  getGeoapifyConfig,
} = require('../src/config/env');

const crypto = require('node:crypto');

const {
  resolveGeoapifyPlace,
  resolveLocationSelectionToken,
  resolveServiceAreaSelectionToken,
  suggestLocations,
} = require(
  '../src/services/location-suggestion.service',
);

const originalFetch = global.fetch;

const TEST_SELECTION_SECRET =
  'test-location-selection-secret-with-at-least-32-characters';

function buildGeoapifyResult(overrides = {}) {
  return {
    place_id: 'geoapify-place-1',
    formatted:
      '1 Martin Place, Sydney CBD, Sydney NSW 2000, Australia',
    address_line1:
      '1 Martin Place',
    address_line2:
      'Sydney CBD, Sydney NSW 2000, Australia',
    country_code: 'au',
    country: 'Australia',
    state: 'New South Wales',
    city: 'Sydney',
    suburb: 'Sydney CBD',
    housenumber: '1',
    lat: -33.867751,
    lon: 151.2079466,
    result_type: 'building',
    ...overrides,
  };
}

function mockAutocompleteResponse(
  results,
) {
  global.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      results,
    }),
  });
}

function captureThrownError(callback) {
  try {
    callback();
  } catch (error) {
    return error;
  }

  throw new Error(
    'Expected the callback to throw an error.',
  );
}

beforeEach(() => {
  global.fetch = jest.fn();

  getGeoapifyConfig.mockReturnValue({
    apiKey: 'test-geoapify-key',
    timeoutMs: 5000,
    countryCodes: 'au',
    selectionTokenSecret:
      TEST_SELECTION_SECRET,
    selectionTokenTtlSeconds: 900,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe('location suggestion service', () => {
  test(
    'normalizes Geoapify results and signs the selected location',
    async () => {
      mockAutocompleteResponse([
        buildGeoapifyResult(),
      ]);

      const result =
        await suggestLocations({
          q: '1 Martin Place',
        });

      expect(result.suggestions).toEqual([
        {
          placeId:
            'geoapify-place-1',
          label:
            '1 Martin Place, Sydney CBD, Sydney NSW 2000, Australia',
          mainText:
            '1 Martin Place',
          secondaryText:
            'Sydney CBD, Sydney NSW 2000, Australia',
          latitude: -33.867751,
          longitude: 151.2079466,
          resultType: 'building',
          selectionToken:
            expect.stringMatching(/^v1\./),
        },
      ]);

      const location =
        resolveLocationSelectionToken(
          result.suggestions[0]
            .selectionToken,
        );

      expect(location).toEqual({
        countryCode: 'AU',
        city: 'Sydney',
        district: 'Sydney CBD',
        address:
          '1 Martin Place, Sydney CBD, Sydney NSW 2000, Australia',
        latitude: -33.867751,
        longitude: 151.2079466,
        geocodingProvider: 'geoapify',
        externalPlaceId:
          'geoapify-place-1',
      });
    },
  );

  test(
    'sends the configured country filter',
    async () => {
      mockAutocompleteResponse([]);

      await suggestLocations({
        q: 'Sydney',
      });

      const requestUrl =
        global.fetch.mock.calls[0][0];

      expect(requestUrl).toContain(
        'filter=countrycode%3Aau',
      );

      expect(requestUrl).toContain(
        'format=json',
      );

      expect(requestUrl).toContain(
        'limit=5',
      );
    },
  );

  test(
    'drops results without valid coordinates',
    async () => {
      mockAutocompleteResponse([
        buildGeoapifyResult({
          lat: null,
          lon: null,
        }),
      ]);

      const result =
        await suggestLocations({
          q: 'Invalid',
        });

      expect(result.suggestions).toEqual(
        [],
      );
    },
  );

  test(
    'drops results without a complete supported address',
    async () => {
      mockAutocompleteResponse([
        buildGeoapifyResult({
          country_code: undefined,
        }),
      ]);

      const result =
        await suggestLocations({
          q: 'Incomplete',
        });

      expect(result.suggestions).toEqual(
        [],
      );
    },
  );

  test(
    'rejects a tampered location selection token',
    async () => {
      mockAutocompleteResponse([
        buildGeoapifyResult(),
      ]);

      const result =
        await suggestLocations({
          q: '1 Martin Place',
        });

      const token =
        result.suggestions[0]
          .selectionToken;

      const replacement =
        token.endsWith('a')
          ? 'b'
          : 'a';

      const tamperedToken =
        token.slice(0, -1)
        + replacement;

      const error =
        captureThrownError(() =>
          resolveLocationSelectionToken(
            tamperedToken,
          ));

      expect(error).toMatchObject({
        statusCode: 400,
        code:
          'INVALID_LOCATION_SELECTION',
      });
    },
  );

  test(
    'rejects an expired location selection token',
    async () => {
      const startingTime =
        1_800_000_000;

      const dateNowSpy =
        jest
          .spyOn(Date, 'now')
          .mockReturnValue(
            startingTime * 1000,
          );

      mockAutocompleteResponse([
        buildGeoapifyResult(),
      ]);

      const result =
        await suggestLocations({
          q: '1 Martin Place',
        });

      dateNowSpy.mockReturnValue(
        (startingTime + 901) * 1000,
      );

      const error =
        captureThrownError(() =>
          resolveLocationSelectionToken(
            result.suggestions[0]
              .selectionToken,
          ));

      expect(error).toMatchObject({
        statusCode: 400,
        code:
          'LOCATION_SELECTION_EXPIRED',
      });
    },
  );

  test(
    'resolves a place through Geoapify Place Details',
    async () => {
      global.fetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {
                feature_type: 'details',
                place_id:
                  'canonical-place-id',
                country_code: 'au',
                city: 'Sydney',
                suburb: 'Sydney CBD',
                formatted:
                  '1 Martin Place, Sydney NSW 2000, Australia',
                lat: -33.867751,
                lon: 151.2079466,
              },
            },
          ],
        }),
      });

      const location =
        await resolveGeoapifyPlace(
          'requested-place-id',
        );

      expect(location).toEqual({
        countryCode: 'AU',
        city: 'Sydney',
        district: 'Sydney CBD',
        address:
          '1 Martin Place, Sydney NSW 2000, Australia',
        latitude: -33.867751,
        longitude: 151.2079466,
        geocodingProvider: 'geoapify',
        externalPlaceId:
          'canonical-place-id',
      });
    },
  );

  test(
    'rejects a place ID with no Place Details result',
    async () => {
      global.fetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          type: 'FeatureCollection',
          features: [],
        }),
      });

      await expect(
        resolveGeoapifyPlace(
          'unresolvable-place-id',
        ),
      ).rejects.toMatchObject({
        statusCode: 400,
        code:
          'INVALID_LOCATION_SELECTION',
      });
    },
  );

  test(
    'maps provider errors safely',
    async () => {
      global.fetch.mockResolvedValue({
        ok: false,
        status: 429,
      });

      await expect(
        suggestLocations({
          q: 'Sydney',
        }),
      ).rejects.toMatchObject({
        statusCode: 502,
        code:
          'LOCATION_PROVIDER_ERROR',
      });
    },
  );
});

describe('service area location selection', () => {
  function buildCityResult(overrides = {}) {
    return buildGeoapifyResult({
      place_id: 'geoapify-kadikoy',
      formatted: 'Kadikoy, Istanbul, Turkiye',
      address_line1: 'Kadikoy',
      address_line2: 'Istanbul, Turkiye',
      country_code: 'tr',
      country: 'Turkiye',
      state: 'Istanbul',
      city: 'Istanbul',
      suburb: undefined,
      district: 'Kadikoy',
      housenumber: undefined,
      lat: 40.9906,
      lon: 29.0286,
      result_type: 'district',
      ...overrides,
    });
  }

  async function tokenFor(result) {
    mockAutocompleteResponse([result]);
    const response = await suggestLocations({ q: 'Kadikoy' });
    return response.suggestions[0].selectionToken;
  }

  function signPayload(payload) {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = crypto
      .createHmac('sha256', TEST_SELECTION_SECRET)
      .update(`v1.${encoded}`, 'utf8')
      .digest('base64url');
    return `v1.${encoded}.${signature}`;
  }

  test('accepts an administrative area and returns no address text', async () => {
    const token = await tokenFor(buildCityResult());

    expect(resolveServiceAreaSelectionToken(token)).toEqual({
      countryCode: 'TR',
      city: 'Istanbul',
      district: 'Kadikoy',
      latitude: 40.9906,
      longitude: 29.0286,
      geocodingProvider: 'geoapify',
      externalPlaceId: 'geoapify-kadikoy',
    });
  });

  test.each(['city', 'county', 'district', 'suburb'])(
    'accepts result type %s',
    async (resultType) => {
      const token = await tokenFor(buildCityResult({ result_type: resultType }));
      expect(resolveServiceAreaSelectionToken(token).externalPlaceId).toBe('geoapify-kadikoy');
    },
  );

  test.each(['building', 'street', 'amenity', 'postcode', 'unknown', 'state', 'country'])(
    'rejects result type %s as a service area',
    async (resultType) => {
      const token = await tokenFor(buildCityResult({ result_type: resultType }));
      const error = captureThrownError(() => resolveServiceAreaSelectionToken(token));
      expect(error).toMatchObject({
        statusCode: 400,
        code: 'SERVICE_AREA_LOCATION_NOT_ALLOWED',
      });
    },
  );

  test('a building token still resolves for the customer path unchanged', async () => {
    const token = await tokenFor(buildGeoapifyResult());
    expect(resolveLocationSelectionToken(token)).toMatchObject({
      address: '1 Martin Place, Sydney CBD, Sydney NSW 2000, Australia',
      latitude: -33.867751,
    });
  });

  test('rejects a token whose signed result type was changed', async () => {
    const token = await tokenFor(buildGeoapifyResult());
    const [version, encoded, signature] = token.split('.');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    payload.location.resultType = 'city';
    const forged = [
      version,
      Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url'),
      signature,
    ].join('.');

    const error = captureThrownError(() => resolveServiceAreaSelectionToken(forged));
    expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_LOCATION_SELECTION' });
  });

  test('rejects a validly signed legacy token that has no result type', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signPayload({
      purpose: 'service-location',
      provider: 'geoapify',
      issuedAt: now,
      expiresAt: now + 900,
      location: {
        countryCode: 'TR',
        city: 'Istanbul',
        district: 'Kadikoy',
        address: 'Kadikoy, Istanbul, Turkiye',
        latitude: 40.9906,
        longitude: 29.0286,
        externalPlaceId: 'geoapify-kadikoy',
      },
    });

    expect(resolveLocationSelectionToken(token).city).toBe('Istanbul');
    const error = captureThrownError(() => resolveServiceAreaSelectionToken(token));
    expect(error).toMatchObject({ statusCode: 400, code: 'SERVICE_AREA_LOCATION_NOT_ALLOWED' });
  });

  test('rejects a signed token whose coordinates are out of range', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signPayload({
      purpose: 'service-location',
      provider: 'geoapify',
      issuedAt: now,
      expiresAt: now + 900,
      location: {
        countryCode: 'TR',
        city: 'Istanbul',
        district: null,
        address: 'Istanbul, Turkiye',
        latitude: 95,
        longitude: 29.0286,
        externalPlaceId: 'geoapify-istanbul',
        resultType: 'city',
      },
    });

    const error = captureThrownError(() => resolveServiceAreaSelectionToken(token));
    expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_LOCATION_SELECTION' });
  });

  test('rejects an expired service area token', async () => {
    const start = 1_800_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(start * 1000);
    const token = await tokenFor(buildCityResult());
    nowSpy.mockReturnValue((start + 901) * 1000);

    const error = captureThrownError(() => resolveServiceAreaSelectionToken(token));
    expect(error).toMatchObject({ statusCode: 400, code: 'LOCATION_SELECTION_EXPIRED' });
  });

  test('does not issue a token for an administrative result without coordinates', async () => {
    mockAutocompleteResponse([buildCityResult({ lat: undefined, lon: undefined })]);
    const response = await suggestLocations({ q: 'Kadikoy' });
    expect(response.suggestions).toEqual([]);
  });
});

describe('service area suggestion scope', () => {
  function result(index, resultType) {
    return buildGeoapifyResult({
      place_id: `geoapify-${resultType}-${index}`,
      formatted: `Place ${index}, Sydney NSW, Australia`,
      address_line1: `Place ${index}`,
      result_type: resultType,
    });
  }

  test('fetches a wider Geoapify set and returns only areas, at most five', async () => {
    mockAutocompleteResponse([
      result(1, 'amenity'), result(2, 'amenity'), result(3, 'street'), result(4, 'building'),
      result(5, 'amenity'), result(6, 'suburb'), result(7, 'postcode'), result(8, 'city'),
      result(9, 'district'), result(10, 'county'), result(11, 'suburb'), result(12, 'suburb'),
    ]);

    const response = await suggestLocations({ q: 'Camperdown, Sydney', scope: 'service_area' });

    expect(global.fetch.mock.calls[0][0]).toContain('limit=20');
    expect(global.fetch.mock.calls[0][0]).toContain('type=city');
    expect(response.suggestions.map((suggestion) => suggestion.resultType))
      .toEqual(['suburb', 'city', 'district', 'county', 'suburb']);
    expect(response.suggestions.map((suggestion) => suggestion.placeId))
      .toEqual(['geoapify-suburb-6', 'geoapify-city-8', 'geoapify-district-9', 'geoapify-county-10', 'geoapify-suburb-11']);
  });

  test('keeps a suburb that has no city, such as Camperdown NSW, next to the VIC town', async () => {
    mockAutocompleteResponse([
      {
        place_id: 'geoapify-camperdown-vic',
        formatted: 'Camperdown, VIC, Australia',
        address_line1: 'Camperdown',
        address_line2: 'Camperdown, VIC, Australia',
        country_code: 'au',
        city: 'Camperdown',
        name: 'Camperdown',
        lat: -38.2318682,
        lon: 143.1465837,
        result_type: 'city',
      },
      {
        place_id: 'geoapify-camperdown-nsw',
        formatted: 'Camperdown, NSW, Australia',
        address_line1: 'Camperdown',
        address_line2: 'NSW, Australia',
        country_code: 'au',
        suburb: 'Camperdown',
        name: 'Camperdown',
        lat: -33.8896116,
        lon: 151.1800986,
        result_type: 'suburb',
      },
    ]);

    const response = await suggestLocations({ q: 'camperdown', scope: 'service_area' });

    expect(response.suggestions.map((suggestion) => suggestion.label))
      .toEqual(['Camperdown, VIC, Australia', 'Camperdown, NSW, Australia']);

    const nsw = response.suggestions[1];
    expect(nsw).toMatchObject({ resultType: 'suburb', secondaryText: 'NSW, Australia' });
    expect(resolveServiceAreaSelectionToken(nsw.selectionToken)).toMatchObject({
      city: 'Camperdown',
      district: null,
      latitude: -33.8896116,
      longitude: 151.1800986,
    });
  });

  test('keeps ordinary address search unchanged without a scope', async () => {
    mockAutocompleteResponse([result(1, 'amenity'), result(2, 'building')]);

    const response = await suggestLocations({ q: 'Camperdown, Sydney' });

    expect(global.fetch.mock.calls[0][0]).toContain('limit=5');
    expect(global.fetch.mock.calls[0][0]).not.toContain('type=');
    expect(response.suggestions).toHaveLength(2);
  });

  test('accepts only the service_area scope value', () => {
    const { suggestionQuerySchema } = require('../src/validators/location-suggestion.validators');

    expect(suggestionQuerySchema.safeParse({ q: 'Camperdown', scope: 'service_area' }).success).toBe(true);
    expect(suggestionQuerySchema.safeParse({ q: 'Camperdown' }).success).toBe(true);
    expect(suggestionQuerySchema.safeParse({ q: 'Camperdown', scope: 'everything' }).success).toBe(false);
  });
});
