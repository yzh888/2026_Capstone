jest.mock('../src/config/env', () => ({
  getGeoapifyConfig: jest.fn(
    () => ({
      apiKey: 'test-geoapify-key',
      timeoutMs: 5000,
      countryCodes: 'au',
    }),
  ),
}));

const {
  suggestLocations,
} = require(
  '../src/services/location-suggestion.service',
);

const originalFetch = global.fetch;

beforeEach(() => {
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.clearAllMocks();
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe('location suggestion service', () => {
  test('normalizes Geoapify results', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            place_id: 'geoapify-place-1',
            formatted:
              'Bondi Junction NSW 2022, Australia',
            address_line1:
              'Bondi Junction',
            address_line2:
              'New South Wales, Australia',
            lat: -33.891,
            lon: 151.247,
            result_type: 'suburb',
          },
        ],
      }),
    });

    const result =
      await suggestLocations({
        q: 'Bondi',
      });

    expect(result).toEqual({
      suggestions: [
        {
          placeId:
            'geoapify-place-1',
          label:
            'Bondi Junction NSW 2022, Australia',
          mainText:
            'Bondi Junction',
          secondaryText:
            'New South Wales, Australia',
          latitude: -33.891,
          longitude: 151.247,
          resultType: 'suburb',
        },
      ],
    });
  });

  test('sends the country filter', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [],
      }),
    });

    await suggestLocations({
      q: 'Bondi',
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
  });

  test('drops results without valid coordinates', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            place_id: 'invalid',
            formatted:
              'Invalid location',
            lat: null,
            lon: null,
          },
        ],
      }),
    });

    const result =
      await suggestLocations({
        q: 'Invalid',
      });

    expect(result.suggestions).toEqual(
      [],
    );
  });

  test('maps provider errors safely', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 429,
    });

    await expect(
      suggestLocations({
        q: 'Bondi',
      }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'LOCATION_PROVIDER_ERROR',
    });
  });
});