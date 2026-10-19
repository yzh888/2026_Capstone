// Lock-screen text is generic on purpose: no message text, names, addresses
// or amounts. The app loads the real content after the user opens it.

const PAYLOAD_VERSION = 1;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Only these metadata ids may leave the server, and only as UUIDs.
const ALLOWED_ID_FIELDS = [
  'bookingId',
  'quoteId',
  'requestId',
  'conversationId',
  'paymentId',
  'referenceRequestId',
];

const GENERIC_TEXT = {
  message: { title: 'New message', body: 'You have a new message. Open WorkShop AI to read it.' },
  quote: { title: 'Quote update', body: 'There is an update on a quote. Open WorkShop AI for details.' },
  request: { title: 'Request update', body: 'There is an update on your service request.' },
  booking: { title: 'Booking update', body: 'There is an update on one of your bookings.' },
  bookingReminder: { title: 'Upcoming booking', body: 'You have a booking coming up soon.' },
  review: { title: 'How was your service?', body: 'Open WorkShop AI to leave a review.' },
  payment: { title: 'Payment update', body: 'There is an update on a payment.' },
  reference: { title: 'Reference request update', body: 'There is an update on a customer reference request.' },
  other: { title: 'WorkShop AI', body: 'You have a new notification.' },
};

// target tells the app which screen to open; requiredId must be present or
// the app falls back to the notification list.
const TYPE_RULES = {
  message_received: { text: 'message', target: 'conversation', requiredId: 'conversationId' },
  request_information_requested: { text: 'message', target: 'conversation', requiredId: 'conversationId' },
  quote_received: { text: 'quote', target: 'service_request', requiredId: 'requestId' },
  quote_accepted: { text: 'quote', target: 'service_request', requiredId: 'requestId' },
  quote_rejected: { text: 'quote', target: 'service_request', requiredId: 'requestId' },
  quote_withdrawn: { text: 'quote', target: 'service_request', requiredId: 'requestId' },
  request_declined: { text: 'request', target: 'service_request', requiredId: 'requestId' },
  booking_created: { text: 'booking', target: 'booking', requiredId: 'bookingId' },
  booking_confirmed: { text: 'booking', target: 'booking', requiredId: 'bookingId' },
  booking_in_progress: { text: 'booking', target: 'booking', requiredId: 'bookingId' },
  booking_completed: { text: 'booking', target: 'booking', requiredId: 'bookingId' },
  booking_cancelled: { text: 'booking', target: 'booking', requiredId: 'bookingId' },
  booking_rescheduled: { text: 'booking', target: 'booking', requiredId: 'bookingId' },
  booking_reminder: { text: 'bookingReminder', target: 'booking', requiredId: 'bookingId' },
  review_reminder: { text: 'review', target: 'booking', requiredId: 'bookingId' },
  payment_succeeded: { text: 'payment', target: 'booking', requiredId: 'bookingId' },
  reference_request_received: { text: 'reference', target: 'reference_request', requiredId: 'referenceRequestId' },
  reference_request_accepted: { text: 'reference', target: 'reference_request', requiredId: 'referenceRequestId' },
  reference_request_declined: { text: 'reference', target: 'reference_request', requiredId: 'referenceRequestId' },
  reference_response_received: { text: 'reference', target: 'reference_request', requiredId: 'referenceRequestId' },
};

function pickAllowedIds(metadata) {
  const ids = {};
  if (!metadata || typeof metadata !== 'object') return ids;
  for (const field of ALLOWED_ID_FIELDS) {
    const value = metadata[field];
    if (typeof value === 'string' && UUID_PATTERN.test(value)) {
      ids[field] = value.toLowerCase();
    }
  }
  return ids;
}

function buildPushData(notification) {
  const rule = TYPE_RULES[notification.type];
  const ids = pickAllowedIds(notification.metadata);
  const target = rule && ids[rule.requiredId] ? rule.target : 'notifications';
  return {
    v: PAYLOAD_VERSION,
    notificationId: notification.id,
    type: notification.type,
    target,
    ...ids,
  };
}

function buildPushMessage(pushToken, notification) {
  const rule = TYPE_RULES[notification.type];
  const text = GENERIC_TEXT[rule ? rule.text : 'other'];
  return {
    to: pushToken,
    title: text.title,
    body: text.body,
    sound: 'default',
    data: buildPushData(notification),
  };
}

module.exports = { ALLOWED_ID_FIELDS, PAYLOAD_VERSION, buildPushData, buildPushMessage };
