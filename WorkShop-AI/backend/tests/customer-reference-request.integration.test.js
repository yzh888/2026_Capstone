const request = require('supertest');

const { dropTestSchema, installTestSchema } = require('./helpers/test-schema');

const { Client } = require('pg');
const { app } = require('../src/app');
const { closePool } = require('../src/config/database');
const { getDatabaseConfig } = require('../src/config/env');
const supportRepository = require('../src/repositories/support.repository');
const notificationService = require('../src/services/notification.service');

jest.setTimeout(120_000);

let db;
let location;
let bookingSequence = 0;

const actors = {};

function authorization(actor) {
  return {
    Authorization: `Bearer ${actor.accessToken}`,
  };
}

async function registerActor(key, name) {
  const password =
    `${name.replace(/\s+/g, '-')}-Secure-Password-42`;

  const response = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name,
      email: `${key.toLowerCase()}@reference.test`,
      password,
    });

  expect(response.status).toBe(201);

  actors[key] = {
    accessToken: response.body.tokens.accessToken,
    refreshToken: response.body.tokens.refreshToken,
    user: response.body.user,
    password,
  };
}

async function makeProvider(key, businessName) {
  const creation = await request(app)
    .post('/api/v1/providers')
    .set(authorization(actors[key]))
    .send({
      businessName,
      experienceYears: 5,
    });

  expect(creation.status).toBe(201);

  actors[key].provider = creation.body.provider;

  // 创建 provider 后，旧 token 里还没有 provider role，
  // 所以必须刷新 token。
  const refresh = await request(app)
    .post('/api/v1/auth/refresh')
    .send({
      refreshToken: actors[key].refreshToken,
    });

  expect(refresh.status).toBe(200);

  actors[key].accessToken =
    refresh.body.tokens.accessToken;

  actors[key].refreshToken =
    refresh.body.tokens.refreshToken;
}

async function createServiceRequest(
  customerKey,
  providerKey,
  overrides = {},
) {
  const response = await request(app)
    .post('/api/v1/service-requests')
    .set(authorization(actors[customerKey]))
    .send({
      rawQuery:
        'Please provide a quote for a household repair.',
      locationId: location.id,
      providerId: actors[providerKey].provider.id,
      currency: 'AUD',
      urgency: 'normal',
      ...overrides,
    });

  expect(response.status).toBe(201);

  return response.body.serviceRequest;
}

async function createQuote(
  serviceRequestId,
  providerKey,
) {
  const response = await request(app)
    .post(
      `/api/v1/service-requests/` +
      `${serviceRequestId}/quotes`,
    )
    .set(authorization(actors[providerKey]))
    .send({
      amountMinor: 12000,
      currency: 'AUD',
      message: 'Standard service quotation.',
    });

  expect(response.status).toBe(201);

  return response.body.quote;
}

async function acceptQuote(
  quoteId,
  customerKey,
) {
  const response = await request(app)
    .patch(`/api/v1/quotes/${quoteId}`)
    .set(authorization(actors[customerKey]))
    .send({
      status: 'accepted',
    });

  expect(response.status).toBe(200);

  return response.body.quote;
}

function nextBookingWindow() {
  bookingSequence += 1;

  const startsAt = new Date(
    Date.UTC(
      2035,
      0,
      bookingSequence,
      9,
      0,
      0,
    ),
  );

  const endsAt = new Date(
    startsAt.getTime() + 60 * 60 * 1000,
  );

  return {
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

async function createBooking(
  quoteId,
  customerKey,
) {
  const window = nextBookingWindow();

  const response = await request(app)
    .post('/api/v1/bookings')
    .set(authorization(actors[customerKey]))
    .send({
      quoteId,
      locationId: location.id,
      startsAt: window.startsAt,
      endsAt: window.endsAt,
    });

  expect(response.status).toBe(201);

  return response.body.booking;
}

async function updateBookingStatus(
  bookingId,
  providerKey,
  status,
) {
  const response = await request(app)
    .patch(`/api/v1/bookings/${bookingId}`)
    .set(authorization(actors[providerKey]))
    .send({
      status,
    });

  expect(response.status).toBe(200);

  return response.body.booking;
}

async function payBooking(bookingId, customerKey) {
  const created = await request(app)
    .post(`/api/v1/bookings/${bookingId}/payments`)
    .set(authorization(actors[customerKey]))
    .send({});
  expect(created.status).toBe(201);

  const confirmed = await request(app)
    .post(`/api/v1/payments/${created.body.payment.id}/confirm`)
    .set(authorization(actors[customerKey]));
  expect(confirmed.status).toBe(200);
}

async function createHistoricalBooking(
  customerKey,
  providerKey,
  finalStatus,
) {
  const serviceRequest = await createServiceRequest(
    customerKey,
    providerKey,
  );

  const quote = await createQuote(
    serviceRequest.id,
    providerKey,
  );

  await acceptQuote(
    quote.id,
    customerKey,
  );

  let booking = await createBooking(
    quote.id,
    customerKey,
  );

  if (finalStatus === 'pending') {
    return booking;
  }

  if (finalStatus === 'cancelled') {
    return updateBookingStatus(
      booking.id,
      providerKey,
      'cancelled',
    );
  }

  booking = await updateBookingStatus(
    booking.id,
    providerKey,
    'confirmed',
  );

  if (finalStatus === 'confirmed') {
    return booking;
  }

  await payBooking(booking.id, customerKey);

  booking = await updateBookingStatus(
    booking.id,
    providerKey,
    'in_progress',
  );

  if (finalStatus === 'in_progress') {
    return booking;
  }

  return updateBookingStatus(
    booking.id,
    providerKey,
    'completed',
  );
}

async function createReferenceRequest(
  serviceRequestId,
  actorKey = 'requester',
) {
  return request(app)
    .post(
      `/api/v1/service-requests/` +
      `${serviceRequestId}/reference-requests`,
    )
    .set(authorization(actors[actorKey]))
    .send({
      message:
        'Could you share your experience with this provider?',
    });
}

async function getReferenceRow(referenceRequestId) {
  const result = await db.query(
    `
      SELECT *
      FROM customer_reference_requests
      WHERE id = $1
    `,
    [referenceRequestId],
  );

  return result.rows[0];
}

function actorForUserId(userId) {
  return Object.values(actors).find(
    (actor) => actor.user.id === userId,
  );
}

async function getReferenceCustomerActor(
  referenceRequestId,
) {
  const row = await getReferenceRow(
    referenceRequestId,
  );

  return actorForUserId(
    row.reference_customer_id,
  );
}

async function findReferenceNotifications(
  userId,
  referenceRequestId,
  type,
) {
  return db.query(
    `
      SELECT *
      FROM notifications
      WHERE user_id = $1
        AND type = $2
        AND metadata ->> 'referenceRequestId' = $3
      ORDER BY created_at DESC
    `,
    [
      userId,
      type,
      referenceRequestId,
    ],
  );
}

function expectNoPrivateReferenceFields(
  referenceRequest,
) {
  expect(referenceRequest)
    .not.toHaveProperty('requesterCustomerId');

  expect(referenceRequest)
    .not.toHaveProperty('referenceCustomerId');

  expect(referenceRequest)
    .not.toHaveProperty('referenceBookingId');
}

function expectSafeNotificationMetadata(
  metadata,
  referenceRequestId,
  providerId,
) {
  expect(metadata).toEqual({
    referenceRequestId,
    providerId,
  });

  expect(metadata)
    .not.toHaveProperty('requesterCustomerId');

  expect(metadata)
    .not.toHaveProperty('referenceCustomerId');

  expect(metadata)
    .not.toHaveProperty('referenceBookingId');

  expect(metadata)
    .not.toHaveProperty('email');

  expect(metadata)
    .not.toHaveProperty('phone');
}

function expectReferenceNotification(
  notification,
  type,
  referenceRequestId,
  providerId,
) {
  expect(notification.type).toBe(type);
  expect(notification.dedupe_key).toBe(
    `${type}:${referenceRequestId}`,
  );
  expectSafeNotificationMetadata(
    notification.metadata,
    referenceRequestId,
    providerId,
  );
  expect(notification.title).toBeTruthy();
  expect(notification.body).toBeTruthy();
  expect(notification.body)
    .not.toContain('Reference Requester');
  expect(notification.body)
    .not.toContain('Previous Customer One');
}

async function withFailedNotification(work) {
  const notificationSpy = jest
    .spyOn(supportRepository, 'createNotification')
    .mockRejectedValueOnce(
      new Error('Simulated notification write failure'),
    );
  const errorLogSpy = jest
    .spyOn(console, 'error')
    .mockImplementation(() => {});

  try {
    return await work();
  } finally {
    notificationSpy.mockRestore();
    errorLogSpy.mockRestore();
  }
}

beforeAll(async () => {
  await installTestSchema();

  db = new Client(getDatabaseConfig());
  await db.connect();

  location = (
    await db.query(
      `
        INSERT INTO locations (
          country_code,
          city,
          district,
          address,
          latitude,
          longitude
        )
        VALUES (
          'AU',
          'Sydney',
          'Parramatta',
          '1 Reference Test Street',
          -33.815,
          151.001
        )
        RETURNING *
      `,
    )
  ).rows[0];

  await registerActor(
    'requester',
    'Reference Requester',
  );

  await registerActor(
    'outsider',
    'Unrelated Customer',
  );

  await registerActor(
    'oldCustomerOne',
    'Previous Customer One',
  );

  await registerActor(
    'oldCustomerTwo',
    'Previous Customer Two',
  );

  await registerActor(
    'oldCustomerThree',
    'Previous Customer Three',
  );

  await registerActor(
    'oldCustomerFour',
    'Previous Customer Four',
  );

  await registerActor(
    'pendingCustomer',
    'Pending Booking Customer',
  );

  await registerActor(
    'confirmedCustomer',
    'Confirmed Booking Customer',
  );

  await registerActor(
    'cancelledCustomer',
    'Cancelled Booking Customer',
  );

  await registerActor(
    'mainProvider',
    'Main Reference Provider',
  );

  await registerActor(
    'ineligibleProvider',
    'Ineligible Reference Provider',
  );

  await registerActor(
    'selfOnlyProvider',
    'Self Only Provider',
  );

  await makeProvider(
    'mainProvider',
    'Main Reference Services',
  );

  await makeProvider(
    'ineligibleProvider',
    'Ineligible Reference Services',
  );

  await makeProvider(
    'selfOnlyProvider',
    'Self Reference Services',
  );

  // mainProvider 有四位合资格的历史客户。
  for (const customerKey of [
    'oldCustomerOne',
    'oldCustomerTwo',
    'oldCustomerThree',
    'oldCustomerFour',
  ]) {
    await createHistoricalBooking(
      customerKey,
      'mainProvider',
      'completed',
    );
  }

  // 这些 booking 都不是 completed，因此不能作为参考资格。
  await createHistoricalBooking(
    'pendingCustomer',
    'ineligibleProvider',
    'pending',
  );

  await createHistoricalBooking(
    'confirmedCustomer',
    'ineligibleProvider',
    'confirmed',
  );

  await createHistoricalBooking(
    'cancelledCustomer',
    'ineligibleProvider',
    'cancelled',
  );

  // selfOnlyProvider 唯一的历史客户就是 requester 自己。
  await createHistoricalBooking(
    'requester',
    'selfOnlyProvider',
    'completed',
  );
});

afterAll(async () => {
  await closePool();

  if (db) {
    await db.end();
  }

  await dropTestSchema();
});

describe(
  'customer reference request creation',
  () => {
    test(
      'selects a completed-booking customer and creates a safe notification',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const response =
          await createReferenceRequest(
            serviceRequest.id,
          );

        expect(response.status).toBe(201);

        expect(
          response.body.referenceRequest,
        ).toMatchObject({
          providerId:
            actors.mainProvider.provider.id,
          serviceRequestId:
            serviceRequest.id,
          status: 'pending',
          requestMessage:
            'Could you share your experience with this provider?',
          responseText: null,
        });

        expectNoPrivateReferenceFields(
          response.body.referenceRequest,
        );

        const referenceRequest =
          response.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        expect(referenceCustomer)
          .toBeDefined();

        expect(referenceCustomer.user.id)
          .not.toBe(actors.requester.user.id);

        const notifications =
          await findReferenceNotifications(
            referenceCustomer.user.id,
            referenceRequest.id,
            'reference_request_received',
          );

        expect(notifications.rowCount).toBe(1);

        expectReferenceNotification(
          notifications.rows[0],
          'reference_request_received',
          referenceRequest.id,
          actors.mainProvider.provider.id,
        );

        const duplicate = await notificationService.createNotification(
          referenceCustomer.user.id,
          notificationService.NOTIFICATION_TYPES.REFERENCE_REQUEST_RECEIVED,
          {
            metadata: {
              referenceRequestId: referenceRequest.id,
              providerId: actors.mainProvider.provider.id,
            },
            dedupeKey: `reference_request_received:${referenceRequest.id}`,
          },
        );
        expect(duplicate).toBeNull();
        const afterDuplicate = await findReferenceNotifications(
          referenceCustomer.user.id,
          referenceRequest.id,
          'reference_request_received',
        );
        expect(afterDuplicate.rowCount).toBe(1);
      },
    );

    test(
      'rejects a request created for another customer service request',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const response =
          await createReferenceRequest(
            serviceRequest.id,
            'outsider',
          );

        expect(response.status).toBe(403);
        expect(response.body.error.code)
          .toBe('FORBIDDEN');
      },
    );

    test(
      'allows an open or quoted service request',
      async () => {
        const openRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const openResponse =
          await createReferenceRequest(
            openRequest.id,
          );

        expect(openResponse.status).toBe(201);

        const quotedRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        await createQuote(
          quotedRequest.id,
          'mainProvider',
        );

        const quotedResponse =
          await createReferenceRequest(
            quotedRequest.id,
          );

        expect(quotedResponse.status).toBe(201);
      },
    );

    test(
      'rejects a closed service request',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        await db.query(
          `
            UPDATE service_requests
            SET status = 'closed'
            WHERE id = $1
          `,
          [serviceRequest.id],
        );

        const response =
          await createReferenceRequest(
            serviceRequest.id,
          );

        expect(response.status).toBe(409);

        expect(response.body.error.code)
          .toBe('REFERENCE_REQUEST_NOT_ALLOWED');
      },
    );

    test(
      'does not select pending, confirmed or cancelled booking customers',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'ineligibleProvider',
          );

        const response =
          await createReferenceRequest(
            serviceRequest.id,
          );

        expect(response.status).toBe(409);

        expect(response.body.error.code)
          .toBe(
            'NO_REFERENCE_CUSTOMER_AVAILABLE',
          );
      },
    );

    test(
      'does not select the requester as their own reference',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'selfOnlyProvider',
          );

        const response =
          await createReferenceRequest(
            serviceRequest.id,
          );

        expect(response.status).toBe(409);

        expect(response.body.error.code)
          .toBe(
            'NO_REFERENCE_CUSTOMER_AVAILABLE',
          );
      },
    );

    test(
      'limits one service request to three previous customers',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        for (let index = 0; index < 3; index += 1) {
          const response =
            await createReferenceRequest(
              serviceRequest.id,
            );

          expect(response.status).toBe(201);
        }

        const fourth =
          await createReferenceRequest(
            serviceRequest.id,
          );

        expect(fourth.status).toBe(409);

        expect(fourth.body.error.code)
          .toBe(
            'REFERENCE_REQUEST_LIMIT_REACHED',
          );

        const rows = await db.query(
          `
            SELECT reference_customer_id
            FROM customer_reference_requests
            WHERE service_request_id = $1
          `,
          [serviceRequest.id],
        );

        expect(rows.rowCount).toBe(3);

        const distinctCustomers = new Set(
          rows.rows.map(
            (row) =>
              row.reference_customer_id,
          ),
        );

        expect(distinctCustomers.size).toBe(3);
      },
    );

    test(
      'serializes concurrent creation and chooses different customers',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const responses = await Promise.all([
          createReferenceRequest(
            serviceRequest.id,
          ),
          createReferenceRequest(
            serviceRequest.id,
          ),
        ]);

        expect(
          responses.map(
            (response) => response.status,
          ),
        ).toEqual([201, 201]);

        const rows = await db.query(
          `
            SELECT reference_customer_id
            FROM customer_reference_requests
            WHERE service_request_id = $1
          `,
          [serviceRequest.id],
        );

        expect(rows.rowCount).toBe(2);

        const distinctCustomers = new Set(
          rows.rows.map(
            (row) =>
              row.reference_customer_id,
          ),
        );

        expect(distinctCustomers.size).toBe(2);
      },
    );
  },
);

describe(
  'customer reference request transitions',
  () => {
    test(
      'accepts once and creates exactly one accepted notification',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const accepted = await request(app)
          .patch(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/decision`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            decision: 'accepted',
          });

        expect(accepted.status).toBe(200);

        expect(
          accepted.body.referenceRequest.status,
        ).toBe('accepted');

        expectNoPrivateReferenceFields(
          accepted.body.referenceRequest,
        );

        const repeated = await request(app)
          .patch(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/decision`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            decision: 'accepted',
          });

        expect(repeated.status).toBe(409);

        const notifications =
          await findReferenceNotifications(
            actors.requester.user.id,
            referenceRequest.id,
            'reference_request_accepted',
          );

        expect(notifications.rowCount).toBe(1);

        expectReferenceNotification(
          notifications.rows[0],
          'reference_request_accepted',
          referenceRequest.id,
          actors.mainProvider.provider.id,
        );
      },
    );

    test(
      'declines once and cannot later be accepted',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const declined = await request(app)
          .patch(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/decision`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            decision: 'declined',
          });

        expect(declined.status).toBe(200);

        expect(
          declined.body.referenceRequest.status,
        ).toBe('declined');

        const laterAcceptance = await request(app)
          .patch(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/decision`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            decision: 'accepted',
          });

        expect(laterAcceptance.status).toBe(409);

        const notifications =
          await findReferenceNotifications(
            actors.requester.user.id,
            referenceRequest.id,
            'reference_request_declined',
          );

        expect(notifications.rowCount).toBe(1);
        expectReferenceNotification(
          notifications.rows[0],
          'reference_request_declined',
          referenceRequest.id,
          actors.mainProvider.provider.id,
        );
      },
    );

    test(
      'does not allow a response while still pending',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const response = await request(app)
          .post(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/response`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            responseText:
              'This should not be accepted yet.',
          });

        expect(response.status).toBe(409);

        expect(response.body.error.code)
          .toBe(
            'REFERENCE_RESPONSE_NOT_ALLOWED',
          );
      },
    );

    test(
      'answers an accepted request once and notifies the requester once',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const accepted = await request(app)
          .patch(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/decision`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            decision: 'accepted',
          });

        expect(accepted.status).toBe(200);

        const responseText =
          'The provider arrived on time and completed the work successfully.';

        const answered = await request(app)
          .post(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/response`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            responseText,
          });

        expect(answered.status).toBe(200);

        expect(
          answered.body.referenceRequest,
        ).toMatchObject({
          status: 'answered',
          responseText,
        });

        expectNoPrivateReferenceFields(
          answered.body.referenceRequest,
        );

        const repeated = await request(app)
          .post(
            `/api/v1/reference-requests/` +
            `${referenceRequest.id}/response`,
          )
          .set(
            authorization(referenceCustomer),
          )
          .send({
            responseText:
              'A duplicate response.',
          });

        expect(repeated.status).toBe(409);

        const notifications =
          await findReferenceNotifications(
            actors.requester.user.id,
            referenceRequest.id,
            'reference_response_received',
          );

        expect(notifications.rowCount).toBe(1);

        expectReferenceNotification(
          notifications.rows[0],
          'reference_response_received',
          referenceRequest.id,
          actors.mainProvider.provider.id,
        );

        const requesterView = await request(app)
          .get(
            `/api/v1/reference-requests/` +
            referenceRequest.id,
          )
          .set(
            authorization(actors.requester),
          );

        expect(requesterView.status).toBe(200);

        expect(
          requesterView.body.referenceRequest
            .responseText,
        ).toBe(responseText);
      },
    );
  },
);

describe(
  'customer reference permissions and polling',
  () => {
    test(
      'only participants may read a reference request',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const requesterView =
          await request(app)
            .get(
              `/api/v1/reference-requests/` +
              referenceRequest.id,
            )
            .set(
              authorization(actors.requester),
            );

        expect(requesterView.status).toBe(200);

        expect(
          requesterView.body.referenceRequest
            .serviceRequestId,
        ).toBe(serviceRequest.id);

        const referenceCustomerView =
          await request(app)
            .get(
              `/api/v1/reference-requests/` +
              referenceRequest.id,
            )
            .set(
              authorization(referenceCustomer),
            );

        expect(
          referenceCustomerView.status,
        ).toBe(200);

        expect(
          referenceCustomerView.body
            .referenceRequest,
        ).not.toHaveProperty(
          'serviceRequestId',
        );

        const outsiderView =
          await request(app)
            .get(
              `/api/v1/reference-requests/` +
              referenceRequest.id,
            )
            .set(
              authorization(actors.outsider),
            );

        expect(outsiderView.status).toBe(404);

        const providerView =
          await request(app)
            .get(
              `/api/v1/reference-requests/` +
              referenceRequest.id,
            )
            .set(
              authorization(actors.mainProvider),
            );

        expect(providerView.status).toBe(404);
      },
    );

    test(
      'lists only sent or received requests',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const sent = await request(app)
          .get(
            '/api/v1/reference-requests' +
            '?scope=sent&page=1&limit=100',
          )
          .set(
            authorization(actors.requester),
          );

        expect(sent.status).toBe(200);

        expect(
          sent.body.referenceRequests.some(
            (item) =>
              item.id === referenceRequest.id,
          ),
        ).toBe(true);

        const received = await request(app)
          .get(
            '/api/v1/reference-requests' +
            '?scope=received&page=1&limit=100',
          )
          .set(
            authorization(referenceCustomer),
          );

        expect(received.status).toBe(200);

        expect(
          received.body.referenceRequests.some(
            (item) =>
              item.id === referenceRequest.id,
          ),
        ).toBe(true);
      },
    );

    test(
      'polls the notification and follows referenceRequestId to the detail API',
      async () => {
        const serviceRequest =
          await createServiceRequest(
            'requester',
            'mainProvider',
          );

        const created =
          await createReferenceRequest(
            serviceRequest.id,
          );

        const referenceRequest =
          created.body.referenceRequest;

        const referenceCustomer =
          await getReferenceCustomerActor(
            referenceRequest.id,
          );

        const notificationList =
          await request(app)
            .get(
              '/api/v1/notifications' +
              '?unread=true&page=1&limit=100',
            )
            .set(
              authorization(referenceCustomer),
            );

        expect(notificationList.status)
          .toBe(200);

        const notification =
          notificationList.body.notifications
            .find(
              (item) =>
                item.type ===
                  'reference_request_received' &&
                item.metadata
                  .referenceRequestId ===
                  referenceRequest.id,
            );

        expect(notification).toBeDefined();

        expectSafeNotificationMetadata(
          notification.metadata,
          referenceRequest.id,
          actors.mainProvider.provider.id,
        );

        const detail = await request(app)
          .get(
            `/api/v1/reference-requests/` +
            notification.metadata
              .referenceRequestId,
          )
          .set(
            authorization(referenceCustomer),
          );

        expect(detail.status).toBe(200);

        expect(
          detail.body.referenceRequest.id,
        ).toBe(referenceRequest.id);

        const markedRead = await request(app)
          .patch(
            `/api/v1/notifications/` +
            `${notification.id}/read`,
          )
          .set(
            authorization(referenceCustomer),
          );

        expect(markedRead.status).toBe(200);

        expect(
          markedRead.body.notification.readAt,
        ).not.toBeNull();
      },
    );
  },
);

describe('customer reference authorization and validation', () => {
  test('requester and unrelated users cannot decide or answer for the previous customer', async () => {
    const serviceRequest = await createServiceRequest('requester', 'mainProvider');
    const created = await createReferenceRequest(serviceRequest.id);
    const referenceRequestId = created.body.referenceRequest.id;

    for (const actor of [actors.requester, actors.outsider, actors.mainProvider]) {
      const decision = await request(app)
        .patch(`/api/v1/reference-requests/${referenceRequestId}/decision`)
        .set(authorization(actor))
        .send({ decision: 'accepted' });
      expect(decision.status).toBe(404);

      const response = await request(app)
        .post(`/api/v1/reference-requests/${referenceRequestId}/response`)
        .set(authorization(actor))
        .send({ responseText: 'Unauthorized reference.' });
      expect(response.status).toBe(404);
    }

    expect((await getReferenceRow(referenceRequestId)).status).toBe('pending');
    for (const type of [
      'reference_request_accepted',
      'reference_response_received',
    ]) {
      const notifications = await findReferenceNotifications(
        actors.requester.user.id,
        referenceRequestId,
        type,
      );
      expect(notifications.rowCount).toBe(0);
    }
  });

  test('rejects invalid and unexpected input before creating a reference request', async () => {
    const serviceRequest = await createServiceRequest('requester', 'mainProvider');
    const url = `/api/v1/service-requests/${serviceRequest.id}/reference-requests`;

    for (const body of [
      { message: '   ' },
      { referenceCustomerId: actors.oldCustomerOne.user.id },
    ]) {
      const response = await request(app)
        .post(url)
        .set(authorization(actors.requester))
        .send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    const rows = await db.query(
      'SELECT id FROM customer_reference_requests WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    expect(rows.rowCount).toBe(0);
  });

  test('rejects invalid decisions, blank responses, and malformed IDs without a state change', async () => {
    const serviceRequest = await createServiceRequest('requester', 'mainProvider');
    const created = await createReferenceRequest(serviceRequest.id);
    const referenceRequestId = created.body.referenceRequest.id;
    const recipient = await getReferenceCustomerActor(referenceRequestId);

    for (const body of [
      { decision: 'pending' },
      { decision: 'accepted', referenceCustomerId: recipient.user.id },
    ]) {
      const response = await request(app)
        .patch(`/api/v1/reference-requests/${referenceRequestId}/decision`)
        .set(authorization(recipient))
        .send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    const blankAnswer = await request(app)
      .post(`/api/v1/reference-requests/${referenceRequestId}/response`)
      .set(authorization(recipient))
      .send({ responseText: '   ' });
    expect(blankAnswer.status).toBe(400);
    expect(blankAnswer.body.error.code).toBe('VALIDATION_ERROR');

    const invalidId = await request(app)
      .get('/api/v1/reference-requests/not-a-uuid')
      .set(authorization(actors.requester));
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');
    expect((await getReferenceRow(referenceRequestId)).status).toBe('pending');
  });
});

describe('customer reference notification transaction rollback', () => {
  test('failed request notification rolls back creation and permits retry', async () => {
    const serviceRequest = await createServiceRequest('requester', 'mainProvider');
    const failed = await withFailedNotification(() =>
      createReferenceRequest(serviceRequest.id));

    expect(failed.status).toBe(500);
    const rows = await db.query(
      'SELECT id FROM customer_reference_requests WHERE service_request_id = $1',
      [serviceRequest.id],
    );
    expect(rows.rowCount).toBe(0);

    const retry = await createReferenceRequest(serviceRequest.id);
    expect(retry.status).toBe(201);
    const recipient = await getReferenceCustomerActor(retry.body.referenceRequest.id);
    const notifications = await findReferenceNotifications(
      recipient.user.id,
      retry.body.referenceRequest.id,
      'reference_request_received',
    );
    expect(notifications.rowCount).toBe(1);
  });

  test('failed decision notification rolls back acceptance and permits retry', async () => {
    const serviceRequest = await createServiceRequest('requester', 'mainProvider');
    const created = await createReferenceRequest(serviceRequest.id);
    const referenceRequestId = created.body.referenceRequest.id;
    const recipient = await getReferenceCustomerActor(referenceRequestId);
    const decide = () => request(app)
      .patch(`/api/v1/reference-requests/${referenceRequestId}/decision`)
      .set(authorization(recipient))
      .send({ decision: 'accepted' });

    const failed = await withFailedNotification(decide);
    expect(failed.status).toBe(500);
    const row = await getReferenceRow(referenceRequestId);
    expect(row.status).toBe('pending');
    expect(row.decision_at).toBeNull();
    const beforeRetry = await findReferenceNotifications(
      actors.requester.user.id,
      referenceRequestId,
      'reference_request_accepted',
    );
    expect(beforeRetry.rowCount).toBe(0);

    const retry = await decide();
    expect(retry.status).toBe(200);
    const afterRetry = await findReferenceNotifications(
      actors.requester.user.id,
      referenceRequestId,
      'reference_request_accepted',
    );
    expect(afterRetry.rowCount).toBe(1);
  });

  test('failed response notification rolls back answer and permits retry', async () => {
    const serviceRequest = await createServiceRequest('requester', 'mainProvider');
    const created = await createReferenceRequest(serviceRequest.id);
    const referenceRequestId = created.body.referenceRequest.id;
    const recipient = await getReferenceCustomerActor(referenceRequestId);
    const accepted = await request(app)
      .patch(`/api/v1/reference-requests/${referenceRequestId}/decision`)
      .set(authorization(recipient))
      .send({ decision: 'accepted' });
    expect(accepted.status).toBe(200);

    const answer = () => request(app)
      .post(`/api/v1/reference-requests/${referenceRequestId}/response`)
      .set(authorization(recipient))
      .send({ responseText: 'The work was completed on time.' });
    const failed = await withFailedNotification(answer);
    expect(failed.status).toBe(500);
    const row = await getReferenceRow(referenceRequestId);
    expect(row.status).toBe('accepted');
    expect(row.response_text).toBeNull();
    expect(row.answered_at).toBeNull();
    const beforeRetry = await findReferenceNotifications(
      actors.requester.user.id,
      referenceRequestId,
      'reference_response_received',
    );
    expect(beforeRetry.rowCount).toBe(0);

    const retry = await answer();
    expect(retry.status).toBe(200);
    const afterRetry = await findReferenceNotifications(
      actors.requester.user.id,
      referenceRequestId,
      'reference_response_received',
    );
    expect(afterRetry.rowCount).toBe(1);
  });
});
