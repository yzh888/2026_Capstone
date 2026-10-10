jest.mock('../src/config/env', () => ({
  getGeoapifyConfig: jest.fn(),
}));

const {
  getGeoapifyConfig,
} = require('../src/config/env');

const {
  resolveGeoapifyPlace,
  resolveLocationSelectionToken,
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