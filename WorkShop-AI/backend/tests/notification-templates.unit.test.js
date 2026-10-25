jest.mock('../src/repositories/support.repository', () => ({
  createNotification: jest.fn(async (userId, notification) => ({ id: 'n1', userId, ...notification })),
}));

const supportRepository = require('../src/repositories/support.repository');
const {
  TEMPLATES,
  createNotification,
  notifyUsers,
  templateParams,
} = require('../src/services/notification.service');
const { buildPushMessage } = require('../src/services/push-content.service');

const BOOKING_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function storedNotification() {
  return supportRepository.createNotification.mock.calls.at(-1)[1];
}

beforeEach(() => {
  supportRepository.createNotification.mockClear();
});

describe('notification template parameters', () => {
  test('keeps the English title and body while storing the inputs used', async () => {
    await createNotification('user-1', 'payment_succeeded', {
      amountMinor: 15050,
      currency: 'USD',
      metadata: { paymentId: 'p1', bookingId: BOOKING_ID },
      dedupeKey: 'payment_succeeded:p1',
    });

    expect(storedNotification()).toEqual({
      type: 'payment_succeeded',
      title: 'Payment successful',
      body: 'Payment of 150.50 USD was received.',
      metadata: {
        paymentId: 'p1',
        bookingId: BOOKING_ID,
        params: { amountMinor: 15050, currency: 'USD' },
      },
      dedupeKey: 'payment_succeeded:p1',
    });
  });

  test('stores booking times as ISO strings', async () => {
    const startsAt = new Date('2026-10-21T09:30:00Z');
    await createNotification('user-1', 'booking_reminder', {
      startsAt,
      metadata: { bookingId: BOOKING_ID, startsAt },
    });

    expect(storedNotification().body).toBe('Reminder: your booking starts at 2026-10-21 09:30 UTC (within 24 hours).');
    expect(storedNotification().metadata.params).toEqual({ startsAt: '2026-10-21T09:30:00.000Z' });
  });

  test('stores names as given and defaults the currency like the template', () => {
    expect(templateParams('quote_received', { providerName: 'Ayşe Usta', amountMinor: '2500' }))
      .toEqual({ providerName: 'Ayşe Usta', amountMinor: 2500, currency: 'TRY' });
    expect(templateParams('quote_accepted', { customerName: 'Can' })).toEqual({ customerName: 'Can' });
    expect(templateParams('message_received', { senderName: 'Deniz' })).toEqual({ senderName: 'Deniz' });
  });

  test('ignores missing, empty and invalid inputs and unrelated payload fields', () => {
    expect(templateParams('booking_confirmed', { startsAt: 'not a date' })).toEqual({});
    expect(templateParams('quote_withdrawn', { providerName: '  ', customerName: 'Can' })).toEqual({});
    expect(templateParams('payment_refunded', {})).toEqual({});
    expect(templateParams('unknown_type', { providerName: 'Ali' })).toEqual({});
  });

  test('leaves metadata unchanged for templates without inputs', async () => {
    const metadata = { referenceRequestId: 'r1', providerId: 'p1' };
    await createNotification('user-1', 'reference_request_received', { metadata });
    expect(storedNotification().metadata).toEqual(metadata);

    await createNotification('user-1', 'review_reminder', {});
    expect(storedNotification().metadata).toBeNull();

    const requestMetadata = { requestId: BOOKING_ID, providerId: 'p1' };
    await createNotification('user-1', 'service_request_received', { metadata: requestMetadata });
    expect(storedNotification()).toMatchObject({
      title: 'New service request',
      body: 'A customer sent you a new service request.',
      metadata: requestMetadata,
    });
  });

  test('new request pushes use the generic text and keep the request id', () => {
    const message = buildPushMessage('ExponentPushToken[x]', {
      id: 'n1',
      type: 'service_request_received',
      metadata: { requestId: BOOKING_ID, providerId: 'not-sent' },
    });
    expect(message.title).toBe('WorkShop AI');
    expect(message.data).toMatchObject({ target: 'notifications', requestId: BOOKING_ID });
    expect(message.data).not.toHaveProperty('providerId');
  });

  test('creates metadata for parameters when none was passed', async () => {
    await createNotification('user-1', 'booking_cancelled', { startsAt: '2026-10-21T09:30:00Z' });
    expect(storedNotification().metadata).toEqual({ params: { startsAt: '2026-10-21T09:30:00.000Z' } });
  });

  test('does not attach parameters to an overridden body', async () => {
    await createNotification('user-1', 'request_information_requested', {
      providerName: 'Ali',
      body: 'Could you share a photo?',
      metadata: { requestId: 'req-1' },
    });
    expect(storedNotification()).toMatchObject({
      body: 'Could you share a photo?',
      metadata: { requestId: 'req-1' },
    });
  });

  test('passes the same parameters to every recipient', async () => {
    await notifyUsers(['customer', 'provider', 'customer'], 'payment_refunded', {
      amountMinor: 900,
      currency: 'TRY',
      metadata: { paymentId: 'p2' },
    });
    expect(supportRepository.createNotification).toHaveBeenCalledTimes(2);
    for (const [, notification] of supportRepository.createNotification.mock.calls) {
      expect(notification.body).toBe('A refund of 9.00 TRY was issued to the original card.');
      expect(notification.metadata).toEqual({ paymentId: 'p2', params: { amountMinor: 900, currency: 'TRY' } });
    }
  });

  test('every template still produces a title and body without inputs', () => {
    for (const template of Object.values(TEMPLATES)) {
      const { title, body } = template({});
      expect(typeof title).toBe('string');
      expect(body.length).toBeGreaterThan(0);
    }
  });

  test('push messages do not carry the stored parameters', () => {
    const message = buildPushMessage('ExponentPushToken[x]', {
      id: 'n1',
      type: 'quote_received',
      metadata: { requestId: BOOKING_ID, params: { providerName: 'Ali', amountMinor: 100, currency: 'TRY' } },
    });
    expect(JSON.stringify(message)).not.toContain('Ali');
    expect(message.data).not.toHaveProperty('params');
  });
});
