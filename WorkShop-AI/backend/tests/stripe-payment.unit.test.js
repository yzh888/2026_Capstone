/**
 * Stripe sandbox payments (unit tests, no network, no Postgres).
 * The Stripe SDK client, the repositories and the notification service are
 * jest mocks, so these run without the `stripe` package or real keys.
 */
jest.mock('../src/services/stripe-client.service', () => ({ getStripe: jest.fn() }));
jest.mock('../src/repositories/workflow.repository', () => ({ findBookingById: jest.fn() }));
jest.mock('../src/repositories/stripe-payment.repository', () => ({
  PROCESSOR: 'stripe',
  applyStatus: jest.fn(),
  attachExternalId: jest.fn(),
  createPendingPayment: jest.fn(),
  findStripePaymentByExternalId: jest.fn(),
  findStripePaymentById: jest.fn(),
  hasSucceededPayment: jest.fn(),
}));
jest.mock('../src/services/notification.service', () => ({
  notifyUsers: jest.fn(),
  NOTIFICATION_TYPES: { PAYMENT_SUCCEEDED: 'payment_succeeded' },
}));

const { getStripe } = require('../src/services/stripe-client.service');
const workflowRepository = require('../src/repositories/workflow.repository');
const repo = require('../src/repositories/stripe-payment.repository');
const { notifyUsers } = require('../src/services/notification.service');
const service = require('../src/services/stripe-payment.service');

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = '22222222-2222-4222-8222-222222222222';
const PROVIDER_USER = '33333333-3333-4333-8333-333333333333';
const PAYMENT_ID = '44444444-4444-4444-8444-444444444444';
const STRANGER = '55555555-5555-4555-8555-555555555555';

const booking = {
  id: BOOKING_ID,
  customerId: CUSTOMER,
  providerId: '66666666-6666-4666-8666-666666666666',
  agreedPriceMinor: 12500,
  currency: 'AUD',
  status: 'confirmed',
};

const pendingPayment = {
  id: PAYMENT_ID,
  bookingId: BOOKING_ID,
  payerId: CUSTOMER,
  processor: 'stripe',
  externalPaymentId: 'pi_test_123',
  amountMinor: 12500,
  currency: 'AUD',
  status: 'pending',
};

function record(payment = pendingPayment) {
  return { payment, customerUserId: CUSTOMER, providerUserId: PROVIDER_USER };
}

function intent(status, extra = {}) {
  return { id: 'pi_test_123', status, client_secret: 'pi_test_123_secret_abc', ...extra };
}

const mastercardCharge = {
  payment_method_details: { card: { brand: 'mastercard', last4: '4444', exp_month: 12, exp_year: 2034 } },
};

let stripe;
const ENV_KEYS = ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET'];
const savedEnv = {};

beforeAll(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test_unit';
  process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_unit';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_unit';
  stripe = {
    paymentIntents: { create: jest.fn(), confirm: jest.fn(), retrieve: jest.fn() },
    webhooks: { constructEvent: jest.fn() },
  };
  getStripe.mockReturnValue(stripe);
  repo.hasSucceededPayment.mockResolvedValue(false);
  repo.createPendingPayment.mockResolvedValue({ ...pendingPayment, externalPaymentId: null });
  repo.attachExternalId.mockResolvedValue(pendingPayment);
  repo.findStripePaymentById.mockResolvedValue(record());
  repo.applyStatus.mockImplementation(async (id, status) => ({ ...pendingPayment, status }));
});

describe('localStatusFor', () => {
  test.each([
    ['succeeded', {}, 'succeeded'],
    ['canceled', {}, 'cancelled'],
    ['requires_capture', {}, 'authorized'],
    ['processing', {}, 'pending'],
    ['requires_payment_method', {}, 'pending'],
    ['requires_payment_method', { last_payment_error: { code: 'card_declined' } }, 'failed'],
  ])('%s %j -> %s', (status, extra, expected) => {
    expect(service.localStatusFor({ status, ...extra })).toBe(expected);
  });
});

describe('createStripePayment', () => {
  test('creates a pending row and a PaymentIntent for the booking amount', async () => {
    workflowRepository.findBookingById.mockResolvedValue(booking);
    stripe.paymentIntents.create.mockResolvedValue(intent('requires_payment_method'));

    const result = await service.createStripePayment(BOOKING_ID, CUSTOMER);

    expect(repo.createPendingPayment).toHaveBeenCalledWith(booking, CUSTOMER);
    const [params, options] = stripe.paymentIntents.create.mock.calls[0];
    expect(params).toMatchObject({
      amount: 12500,
      currency: 'aud',
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      metadata: { paymentId: PAYMENT_ID, bookingId: BOOKING_ID },
    });
    expect(options).toEqual({ idempotencyKey: `workshop-payment-${PAYMENT_ID}` });
    expect(repo.attachExternalId).toHaveBeenCalledWith(PAYMENT_ID, 'pi_test_123');
    expect(result.stripe).toEqual({
      paymentIntentId: 'pi_test_123',
      status: 'requires_payment_method',
      clientSecret: 'pi_test_123_secret_abc',
      publishableKey: 'pk_test_unit',
    });
  });

  test('404 / 403 / 409 rules run before anything is written', async () => {
    workflowRepository.findBookingById.mockResolvedValueOnce(null);
    await expect(service.createStripePayment(BOOKING_ID, CUSTOMER)).rejects.toMatchObject({ code: 'BOOKING_NOT_FOUND' });

    workflowRepository.findBookingById.mockResolvedValueOnce(booking);
    await expect(service.createStripePayment(BOOKING_ID, STRANGER)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    workflowRepository.findBookingById.mockResolvedValueOnce({ ...booking, status: 'cancelled' });
    await expect(service.createStripePayment(BOOKING_ID, CUSTOMER)).rejects.toMatchObject({ code: 'BOOKING_CANCELLED' });

    workflowRepository.findBookingById.mockResolvedValueOnce(booking);
    repo.hasSucceededPayment.mockResolvedValueOnce(true);
    await expect(service.createStripePayment(BOOKING_ID, CUSTOMER)).rejects.toMatchObject({ code: 'BOOKING_ALREADY_PAID' });

    expect(repo.createPendingPayment).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  test('a Stripe error marks the row failed and returns 502', async () => {
    workflowRepository.findBookingById.mockResolvedValue(booking);
    stripe.paymentIntents.create.mockRejectedValue(new Error('Invalid API Key provided'));

    await expect(service.createStripePayment(BOOKING_ID, CUSTOMER))
      .rejects.toMatchObject({ statusCode: 502, code: 'STRIPE_ERROR' });
    expect(repo.applyStatus).toHaveBeenCalledWith(PAYMENT_ID, 'failed');
    expect(repo.attachExternalId).not.toHaveBeenCalled();
  });

  test('503 STRIPE_NOT_CONFIGURED is passed through from the client', async () => {
    const { AppError } = require('../src/utils/app-error');
    getStripe.mockImplementation(() => {
      throw new AppError(503, 'STRIPE_NOT_CONFIGURED', 'not configured');
    });
    await expect(service.createStripePayment(BOOKING_ID, CUSTOMER)).rejects.toMatchObject({ code: 'STRIPE_NOT_CONFIGURED' });
    expect(workflowRepository.findBookingById).not.toHaveBeenCalled();
  });
});

describe('testConfirmStripePayment', () => {
  test('pays with the Stripe Mastercard test card and notifies both sides once', async () => {
    stripe.paymentIntents.retrieve.mockResolvedValue(intent('succeeded', { latest_charge: mastercardCharge }));

    const result = await service.testConfirmStripePayment(PAYMENT_ID, CUSTOMER, 'mastercard');

    expect(stripe.paymentIntents.confirm).toHaveBeenCalledWith('pi_test_123', { payment_method: 'pm_card_mastercard' });
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith('pi_test_123', { expand: ['latest_charge'] });
    expect(repo.applyStatus).toHaveBeenCalledWith(PAYMENT_ID, 'succeeded');
    expect(result.payment.status).toBe('succeeded');
    expect(result.stripe.card).toEqual({ brand: 'mastercard', last4: '4444', expMonth: 12, expYear: 2034 });
    expect(notifyUsers).toHaveBeenCalledTimes(1);
    expect(notifyUsers).toHaveBeenCalledWith(
      [CUSTOMER, PROVIDER_USER],
      'payment_succeeded',
      expect.objectContaining({ amountMinor: 12500, currency: 'AUD', dedupeKey: `payment_succeeded:${PAYMENT_ID}` }),
    );
  });

  test('uses the Visa test card for card=visa', async () => {
    stripe.paymentIntents.retrieve.mockResolvedValue(intent('succeeded'));
    await service.testConfirmStripePayment(PAYMENT_ID, CUSTOMER, 'visa');
    expect(stripe.paymentIntents.confirm).toHaveBeenCalledWith('pi_test_123', { payment_method: 'pm_card_visa' });
  });

  test('a declined card is a normal result: row failed, no notification', async () => {
    stripe.paymentIntents.confirm.mockRejectedValue(Object.assign(new Error('Your card was declined.'), { type: 'StripeCardError' }));
    stripe.paymentIntents.retrieve.mockResolvedValue(intent('requires_payment_method', {
      last_payment_error: { code: 'card_declined', decline_code: 'generic_decline', message: 'Your card was declined.' },
    }));

    const result = await service.testConfirmStripePayment(PAYMENT_ID, CUSTOMER, 'declined');

    expect(repo.applyStatus).toHaveBeenCalledWith(PAYMENT_ID, 'failed');
    expect(result.payment.status).toBe('failed');
    expect(result.stripe.decline).toEqual({ code: 'generic_decline', message: 'Your card was declined.' });
    expect(notifyUsers).not.toHaveBeenCalled();
  });

  test('other Stripe errors become 502', async () => {
    stripe.paymentIntents.confirm.mockRejectedValue(Object.assign(new Error('boom'), { type: 'StripeAPIError' }));
    await expect(service.testConfirmStripePayment(PAYMENT_ID, CUSTOMER, 'visa'))
      .rejects.toMatchObject({ statusCode: 502, code: 'STRIPE_ERROR' });
  });

  test('refused with a live key', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_live_unit';
    await expect(service.testConfirmStripePayment(PAYMENT_ID, CUSTOMER, 'visa'))
      .rejects.toMatchObject({ code: 'STRIPE_TEST_MODE_ONLY' });
    expect(stripe.paymentIntents.confirm).not.toHaveBeenCalled();
  });

  test('another user gets 404, and a paid payment cannot be confirmed again', async () => {
    await expect(service.testConfirmStripePayment(PAYMENT_ID, STRANGER, 'visa'))
      .rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND' });

    repo.findStripePaymentById.mockResolvedValueOnce(record({ ...pendingPayment, status: 'succeeded' }));
    await expect(service.testConfirmStripePayment(PAYMENT_ID, CUSTOMER, 'visa'))
      .rejects.toMatchObject({ code: 'PAYMENT_NOT_PENDING' });
    expect(stripe.paymentIntents.confirm).not.toHaveBeenCalled();
  });
});

describe('syncStripePayment', () => {
  test('does not notify again when the row was already up to date', async () => {
    repo.findStripePaymentById.mockResolvedValue(record({ ...pendingPayment, status: 'succeeded' }));
    repo.applyStatus.mockResolvedValue(null); // nothing changed
    stripe.paymentIntents.retrieve.mockResolvedValue(intent('succeeded'));

    const result = await service.syncStripePayment(PAYMENT_ID, CUSTOMER);

    expect(result.payment.status).toBe('succeeded');
    expect(notifyUsers).not.toHaveBeenCalled();
  });
});

describe('handleStripeWebhook', () => {
  test('rejects a bad signature with 400', async () => {
    stripe.webhooks.constructEvent.mockImplementation(() => { throw new Error('bad sig'); });
    await expect(service.handleStripeWebhook(Buffer.from('{}'), 't=1,v1=x'))
      .rejects.toMatchObject({ statusCode: 400, code: 'INVALID_STRIPE_SIGNATURE' });
  });

  test('503 when no webhook secret is configured', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = '';
    await expect(service.handleStripeWebhook(Buffer.from('{}'), 'sig'))
      .rejects.toMatchObject({ code: 'STRIPE_WEBHOOK_NOT_CONFIGURED' });
  });

  test('payment_intent.succeeded re-reads the intent and marks the row paid', async () => {
    const raw = Buffer.from('{"id":"evt_1"}');
    stripe.webhooks.constructEvent.mockReturnValue({ type: 'payment_intent.succeeded', data: { object: { id: 'pi_test_123' } } });
    repo.findStripePaymentByExternalId.mockResolvedValue(record());
    stripe.paymentIntents.retrieve.mockResolvedValue(intent('succeeded'));

    const result = await service.handleStripeWebhook(raw, 'sig');

    expect(stripe.webhooks.constructEvent).toHaveBeenCalledWith(raw, 'sig', 'whsec_unit');
    expect(repo.applyStatus).toHaveBeenCalledWith(PAYMENT_ID, 'succeeded');
    expect(result).toEqual({ received: true, handled: true });
  });

  test('ignores other event types and unknown intents', async () => {
    stripe.webhooks.constructEvent.mockReturnValueOnce({ type: 'customer.created', data: { object: { id: 'cus_1' } } });
    expect(await service.handleStripeWebhook(Buffer.from('{}'), 'sig')).toEqual({ received: true, handled: false });

    stripe.webhooks.constructEvent.mockReturnValueOnce({ type: 'payment_intent.succeeded', data: { object: { id: 'pi_other' } } });
    repo.findStripePaymentByExternalId.mockResolvedValueOnce(null);
    expect(await service.handleStripeWebhook(Buffer.from('{}'), 'sig')).toEqual({ received: true, handled: false });

    expect(repo.applyStatus).not.toHaveBeenCalled();
  });
});
