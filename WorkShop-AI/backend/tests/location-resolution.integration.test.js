const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');

process.env.NODE_ENV = 'test';

process.env.JWT_ACCESS_SECRET =
  'location-resolution-access-secret-at-least-32-characters';

process.env.JWT_REFRESH_SECRET =
  'location-resolution-refresh-secret-at-least-32-characters';

process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';

process.env.GEOAPIFY_API_KEY =
  'test-geoapify-api-key';

process.env.GEOAPIFY_TIMEOUT_MS = '5000';
process.env.GEOAPIFY_COUNTRY_CODES = '';

process.env.LOCATION_SELECTION_TOKEN_SECRET =
  'location-resolution-selection-secret-at-least-32-characters';

process.env.LOCATION_SELECTION_TOKEN_TTL_SECONDS =
  '900';

const testSchema =
  `workshop_ai_location_resolution_test_${process.pid}_${Date.now()}`
    .toLowerCase();

process.env.DB_SCHEMA = testSchema;

const originalFetch = global.fetch;

const { Client } = require('pg');
const { app } = require('../src/app');
const {
  closePool,
} = require('../src/config/database');

const {
  getDatabaseConfig,
} = require('../src/config/env');

jest.setTimeout(60_000);

let databaseClient;
let category;
let publicLocation;
let privateLocation;
let selectionToken;
let customerRequest;
let otherCustomerRequest;
let customerBooking;

const actors = {};

function authorization(actor) {
  return {
    Authorization:
      `Bearer ${actor.accessToken}`,
  };
}

function getAdminDatabaseConfig() {
  const config = {
    ...getDatabaseConfig(),
  };

  delete config.options;

  return config;
}

async function installTestSchema() {
  databaseClient =
    new Client(
      getAdminDatabaseConfig(),
    );

  await databaseClient.connect();

  await databaseClient.query(
    `CREATE SCHEMA "${testSchema}"`,
  );

  await databaseClient.query(
    `SET search_path TO "${testSchema}", public`,
  );

  const migrationDirectory =
    path.resolve(
      __dirname,
      '../database/migrations',
    );

  const migrations =
    fs.readdirSync(migrationDirectory)
      .filter(
        (filename) =>
          /^\d{3}_[a-z0-9_]+\.sql$/
            .test(filename),
      )
      .sort();

  for (const filename of migrations) {
    await databaseClient.query(
      fs.readFileSync(
        path.join(
          migrationDirectory,
          filename,
        ),
        'utf8',
      ),
    );
  }

  await databaseClient.query(
    fs.readFileSync(
      path.resolve(
        __dirname,
        '../database/seeds/001_roles_and_categories.sql',
      ),
      'utf8',
    ),
  );
}

async function registerActor(
  key,
  name,
) {
  const password =
    `${name.replace(/\s/g, '-')}-Secure-Password-42`;

  const response =
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        name,
        email:
          `${key}@location-resolution.test`,
        password,
      });

  expect(response.status)
    .toBe(201);

  actors[key] = {
    accessToken:
      response.body.tokens.accessToken,
    refreshToken:
      response.body.tokens.refreshToken,
    user:
      response.body.user,
    password,
  };
}

async function makeProvider(
  key,
  businessName,
) {
  const creation =
    await request(app)
      .post('/api/v1/providers')
      .set(
        authorization(
          actors[key],
        ),
      )
      .send({
        businessName,
        experienceYears: 5,
      });

  expect(creation.status)
    .toBe(201);

  actors[key].provider =
    creation.body.provider;

  const refresh =
    await request(app)
      .post('/api/v1/auth/refresh')
      .send({
        refreshToken:
          actors[key].refreshToken,
      });

  expect(refresh.status)
    .toBe(200);

  actors[key].accessToken =
    refresh.body.tokens.accessToken;

  actors[key].refreshToken =
    refresh.body.tokens.refreshToken;
}

function mockGeoapifyAutocomplete() {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({
      results: [
        {
          place_id:
            'geoapify-istanbul-location-1',
          formatted:
            '1 Istiklal Avenue, Beyoglu, Istanbul, Türkiye',
          address_line1:
            '1 Istiklal Avenue',
          address_line2:
            'Beyoglu, Istanbul, Türkiye',
          country_code: 'tr',
          country: 'Türkiye',
          city: 'Istanbul',
          suburb: 'Beyoglu',
          housenumber: '1',
          lat: 41.034,
          lon: 28.9784,
          result_type: 'building',
        },
      ],
    }),
  });
}

function createServiceRequest(
  actor,
  locationId,
  rawQuery,
) {
  return request(app)
    .post('/api/v1/service-requests')
    .set(
      authorization(actor),
    )
    .send({
      rawQuery,
      categoryId: category.id,
      locationId,
      providerId:
        actors.provider.provider.id,
      currency: 'TRY',
      urgency: 'normal',
    });
}

async function createAcceptedQuote(
  customerActor,
  serviceRequestId,
) {
  const quoteResponse =
    await request(app)
      .post(
        `/api/v1/service-requests/${serviceRequestId}/quotes`,
      )
      .set(
        authorization(
          actors.provider,
        ),
      )
      .send({
        amountMinor: 10000,
        currency: 'TRY',
        message:
          'Location integration test quote.',
      });

  expect(quoteResponse.status)
    .toBe(201);

  const accepted =
    await request(app)
      .patch(
        `/api/v1/quotes/${quoteResponse.body.quote.id}`,
      )
      .set(
        authorization(
          customerActor,
        ),
      )
      .send({
        status: 'accepted',
      });

  expect(accepted.status)
    .toBe(200);

  return accepted.body.quote;
}

beforeAll(async () => {
  global.fetch = jest.fn();

  await installTestSchema();

  category = (
    await databaseClient.query(
      `
        SELECT id, name, slug
        FROM categories
        WHERE slug = 'electrician'
      `,
    )
  ).rows[0];

  await registerActor(
    'customer',
    'Location Customer',
  );

  await registerActor(
    'otherCustomer',
    'Other Location Customer',
  );

  await registerActor(
    'provider',
    'Location Provider',
  );

  await makeProvider(
    'provider',
    'Istanbul Electrical Services',
  );

  const publicLocationResponse =
    await request(app)
      .post('/api/v1/locations')
      .set(
        authorization(
          actors.provider,
        ),
      )
      .send({
        countryCode: 'TR',
        city: 'Istanbul',
        district: 'Beyoglu',
        address:
          'Public Istanbul Service Area',
        latitude: 41.035,
        longitude: 28.979,
      });

  expect(publicLocationResponse.status)
    .toBe(201);

  publicLocation =
    publicLocationResponse.body.location;
});

afterAll(async () => {
  global.fetch = originalFetch;

  await closePool();

  if (databaseClient) {
    await databaseClient.query(
      'SET search_path TO public',
    );

    await databaseClient.query(
      `DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`,
    );

    await databaseClient.end();
  }
});

describe(
  'Geoapify location resolution workflow',
  () => {
    test(
      'returns a signed Geoapify selection token',
      async () => {
        mockGeoapifyAutocomplete();

        const response =
          await request(app)
            .get(
              '/api/v1/location-suggestions'
              + '?q=1%20Istiklal%20Avenue',
            );

        expect(response.status)
          .toBe(200);

        expect(response.body.suggestions)
          .toHaveLength(1);

        expect(
          response.body.suggestions[0],
        ).toMatchObject({
          placeId:
            'geoapify-istanbul-location-1',
          label:
            '1 Istiklal Avenue, Beyoglu, Istanbul, Türkiye',
          latitude: 41.034,
          longitude: 28.9784,
        });

        expect(
          response.body.suggestions[0]
            .selectionToken,
        ).toMatch(/^v1\./);

        selectionToken =
          response.body.suggestions[0]
            .selectionToken;
      },
    );

    test(
      'validates and persists a private customer location',
      async () => {
        const unauthenticated =
          await request(app)
            .post(
              '/api/v1/locations/resolve',
            )
            .send({
              selectionToken,
            });

        expect(unauthenticated.status)
          .toBe(401);

        expect(
          unauthenticated.body.error.code,
        ).toBe(
          'AUTHENTICATION_REQUIRED',
        );

        const withClientCoordinates =
          await request(app)
            .post(
              '/api/v1/locations/resolve',
            )
            .set(
              authorization(
                actors.customer,
              ),
            )
            .send({
              selectionToken,
              latitude: 0,
            });

        expect(withClientCoordinates.status)
          .toBe(400);

        expect(
          withClientCoordinates.body.error.code,
        ).toBe('VALIDATION_ERROR');

        const tamperedToken =
          selectionToken.slice(0, -1)
          + (
            selectionToken.endsWith('a')
              ? 'b'
              : 'a'
          );

        const tampered =
          await request(app)
            .post(
              '/api/v1/locations/resolve',
            )
            .set(
              authorization(
                actors.customer,
              ),
            )
            .send({
              selectionToken:
                tamperedToken,
            });

        expect(tampered.status)
          .toBe(400);

        expect(
          tampered.body.error.code,
        ).toBe(
          'INVALID_LOCATION_SELECTION',
        );

        const created =
          await request(app)
            .post(
              '/api/v1/locations/resolve',
            )
            .set(
              authorization(
                actors.customer,
              ),
            )
            .send({
              selectionToken,
            });

        expect(created.status)
          .toBe(201);

        expect(created.body.created)
          .toBe(true);

        expect(created.body.location)
          .toMatchObject({
            countryCode: 'TR',
            city: 'Istanbul',
            district: 'Beyoglu',
            address:
              '1 Istiklal Avenue, Beyoglu, Istanbul, Türkiye',
            latitude: 41.034,
            longitude: 28.9784,
          });

        privateLocation =
          created.body.location;

        const stored = (
          await databaseClient.query(
            `
              SELECT
                visibility,
                owner_user_id,
                geocoding_provider,
                external_place_id
              FROM locations
              WHERE id = $1
            `,
            [privateLocation.id],
          )
        ).rows[0];

        expect(stored).toMatchObject({
          visibility: 'private',
          owner_user_id:
            actors.customer.user.id,
          geocoding_provider:
            'geoapify',
          external_place_id:
            'geoapify-istanbul-location-1',
        });

        const repeated =
          await request(app)
            .post(
              '/api/v1/locations/resolve',
            )
            .set(
              authorization(
                actors.customer,
              ),
            )
            .send({
              selectionToken,
            });

        expect(repeated.status)
          .toBe(200);

        expect(repeated.body.created)
          .toBe(false);

        expect(
          repeated.body.location.id,
        ).toBe(privateLocation.id);

        const publicList =
          await request(app)
            .get(
              '/api/v1/locations'
              + '?countryCode=TR'
              + '&page=1'
              + '&limit=100',
            );

        expect(publicList.status)
          .toBe(200);

        expect(
          publicList.body.locations
            .some(
              (location) =>
                location.id
                === privateLocation.id,
            ),
        ).toBe(false);

        expect(
          publicList.body.locations
            .some(
              (location) =>
                location.id
                === publicLocation.id,
            ),
        ).toBe(true);

        const privateDetail =
          await request(app)
            .get(
              `/api/v1/locations/${privateLocation.id}`,
            );

        expect(privateDetail.status)
          .toBe(404);

        expect(
          privateDetail.body.error.code,
        ).toBe('LOCATION_NOT_FOUND');
      },
    );

    test(
      'allows only the owner to use a private location in a Service Request',
      async () => {
        const foreignRequest =
          await createServiceRequest(
            actors.otherCustomer,
            privateLocation.id,
            'Attempt to use another customer location',
          );

        expect(foreignRequest.status)
          .toBe(400);

        expect(
          foreignRequest.body.error.code,
        ).toBe('INVALID_LOCATION');

        const ownerRequest =
          await createServiceRequest(
            actors.customer,
            privateLocation.id,
            'Repair wiring at my selected address',
          );

        expect(ownerRequest.status)
          .toBe(201);

        expect(
          ownerRequest.body.serviceRequest
            .locationId,
        ).toBe(privateLocation.id);

        expect(
          ownerRequest.body.serviceRequest
            .location,
        ).toMatchObject({
          id: privateLocation.id,
          city: 'Istanbul',
          district: 'Beyoglu',
          address:
            '1 Istiklal Avenue, Beyoglu, Istanbul, Türkiye',
        });

        customerRequest =
          ownerRequest.body.serviceRequest;

        const providerDetail =
          await request(app)
            .get(
              `/api/v1/service-requests/${customerRequest.id}`,
            )
            .set(
              authorization(
                actors.provider,
              ),
            );

        expect(providerDetail.status)
          .toBe(200);

        expect(
          providerDetail.body
            .serviceRequest.location.id,
        ).toBe(privateLocation.id);

        expect(
          providerDetail.body
            .serviceRequest,
        ).not.toHaveProperty(
          'customerId',
        );

        const publicRequest =
          await createServiceRequest(
            actors.otherCustomer,
            publicLocation.id,
            'Legacy public location request',
          );

        expect(publicRequest.status)
          .toBe(201);

        expect(
          publicRequest.body.serviceRequest
            .locationId,
        ).toBe(publicLocation.id);

        expect(
          publicRequest.body.serviceRequest
            .location.id,
        ).toBe(publicLocation.id);

        otherCustomerRequest =
          publicRequest.body.serviceRequest;
      },
    );

    test(
      'keeps the private location through Quote and Booking',
      async () => {
        const customerQuote =
          await createAcceptedQuote(
            actors.customer,
            customerRequest.id,
          );

        const createdBooking =
          await request(app)
            .post('/api/v1/bookings')
            .set(
              authorization(
                actors.customer,
              ),
            )
            .send({
              quoteId:
                customerQuote.id,
              locationId:
                privateLocation.id,
              startsAt:
                '2035-01-01T09:00:00.000Z',
              endsAt:
                '2035-01-01T10:00:00.000Z',
            });

        expect(createdBooking.status)
          .toBe(201);

        expect(
          createdBooking.body.booking
            .locationId,
        ).toBe(privateLocation.id);

        expect(
          createdBooking.body.booking
            .location,
        ).toMatchObject({
          id: privateLocation.id,
          city: 'Istanbul',
          address:
            '1 Istiklal Avenue, Beyoglu, Istanbul, Türkiye',
        });

        customerBooking =
          createdBooking.body.booking;

        const providerBookingDetail =
          await request(app)
            .get(
              `/api/v1/bookings/${customerBooking.id}`,
            )
            .set(
              authorization(
                actors.provider,
              ),
            );

        expect(providerBookingDetail.status)
          .toBe(200);

        expect(
          providerBookingDetail.body.booking
            .location.id,
        ).toBe(privateLocation.id);

        const otherQuote =
          await createAcceptedQuote(
            actors.otherCustomer,
            otherCustomerRequest.id,
          );

        const foreignLocationBooking =
          await request(app)
            .post('/api/v1/bookings')
            .set(
              authorization(
                actors.otherCustomer,
              ),
            )
            .send({
              quoteId:
                otherQuote.id,
              locationId:
                privateLocation.id,
              startsAt:
                '2035-01-01T11:00:00.000Z',
              endsAt:
                '2035-01-01T12:00:00.000Z',
            });

        expect(foreignLocationBooking.status)
          .toBe(400);

        expect(
          foreignLocationBooking.body
            .error.code,
        ).toBe('INVALID_LOCATION');

        const providerBookings =
          await request(app)
            .get(
              '/api/v1/bookings'
              + '?page=1'
              + '&limit=100',
            )
            .set(
              authorization(
                actors.provider,
              ),
            );

        expect(providerBookings.status)
          .toBe(200);

        const matchedBooking =
          providerBookings.body.bookings
            .find(
              (booking) =>
                booking.id
                === customerBooking.id,
            );

        expect(matchedBooking)
          .toBeDefined();

        expect(
          matchedBooking.location.id,
        ).toBe(privateLocation.id);
      },
    );
  },
);