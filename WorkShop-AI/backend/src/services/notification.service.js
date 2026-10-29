const supportRepository = require('../repositories/support.repository');
const { formatMinorAmount } = require('../utils/currency');

/**
 * All notification types used by the platform.
 * Add new types here first, then add a template below.
 */
const NOTIFICATION_TYPES = Object.freeze({
    // quotes
    QUOTE_RECEIVED: 'quote_received',
    QUOTE_ACCEPTED: 'quote_accepted',
    QUOTE_REJECTED: 'quote_rejected',
    QUOTE_WITHDRAWN: 'quote_withdrawn',
    MESSAGE_RECEIVED: 'message_received',
    SERVICE_REQUEST_RECEIVED: 'service_request_received',
    // requests
    REQUEST_INFORMATION_REQUESTED: 'request_information_requested',
    REQUEST_DECLINED: 'request_declined',
    // bookings
    BOOKING_CREATED: 'booking_created',
    BOOKING_CONFIRMED: 'booking_confirmed',
    BOOKING_IN_PROGRESS: 'booking_in_progress',
    BOOKING_COMPLETED: 'booking_completed',
    BOOKING_CANCELLED: 'booking_cancelled',
    BOOKING_RESCHEDULED: 'booking_rescheduled',
    BOOKING_REMINDER: 'booking_reminder',
    // reviews / payments
    REVIEW_REMINDER: 'review_reminder',
    PAYMENT_SUCCEEDED: 'payment_succeeded',
    PAYMENT_REFUNDED: 'payment_refunded',
    // customer references
    REFERENCE_REQUEST_RECEIVED: 'reference_request_received',
    REFERENCE_REQUEST_ACCEPTED: 'reference_request_accepted',
    REFERENCE_REQUEST_DECLINED: 'reference_request_declined',
    REFERENCE_RESPONSE_RECEIVED: 'reference_response_received',
});

function formatWhen(value) {
    if (!value) return 'the scheduled time';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function formatMoney(minor, currency) {
    if (minor === undefined || minor === null) return '';
    return formatMinorAmount(minor, currency);
}

/**
 * Templates: type -> (payload) => { title, body }
 * payload is free-form; each template only reads what it needs.
 */
const TEMPLATES = {
    quote_received: (p) => ({
        title: 'New quote received',
        body: `${p.providerName || 'A provider'} sent you a quote${p.amountMinor != null ? ` of ${formatMoney(p.amountMinor, p.currency)}` : ''}.`,
    }),
    quote_accepted: (p) => ({
        title: 'Quote accepted',
        body: `${p.customerName || 'The customer'} accepted your quote.`,
    }),
    quote_rejected: (p) => ({
        title: 'Quote rejected',
        body: `${p.customerName || 'The customer'} rejected your quote.`,
    }),
    quote_withdrawn: (p) => ({
        title: 'Quote withdrawn',
        body: `${p.providerName || 'The provider'} withdrew their quote.`,
    }),
    message_received: (p) => ({
        title: 'New message',
        body: `${p.senderName || 'You'} received a new marketplace message.`.replace('You received', 'You received'),
    }),
    service_request_received: () => ({
        title: 'New service request',
        body: 'A customer sent you a new service request.',
    }),
    request_information_requested: (p) => ({
        title: 'More information requested',
        body: `${p.providerName || 'A provider'} asked for more details about your request.`,
    }),
    request_declined: (p) => ({
        title: 'Request declined',
        body: `${p.providerName || 'A provider'} declined your request.`,
    }),
    booking_created: (p) => ({
        title: 'Booking created',
        body: `Your booking is scheduled for ${formatWhen(p.startsAt)}.`,
    }),
    booking_confirmed: (p) => ({
        title: 'Booking confirmed',
        body: `Your booking on ${formatWhen(p.startsAt)} has been confirmed.`,
    }),
    booking_in_progress: (p) => ({
        title: 'Service started',
        body: `Your booking on ${formatWhen(p.startsAt)} is now in progress.`,
    }),
    booking_completed: (p) => ({
        title: 'Service completed',
        body: 'Your booking has been marked as completed.',
    }),
    booking_cancelled: (p) => ({
        title: 'Booking cancelled',
        body: `The booking on ${formatWhen(p.startsAt)} was cancelled.`,
    }),
    booking_rescheduled: (p) => ({
        title: 'Booking rescheduled',
        body: `Your booking was moved to ${formatWhen(p.startsAt)}.`,
    }),
    booking_reminder: (p) => ({
        title: 'Upcoming booking reminder',
        body: `Reminder: your booking starts at ${formatWhen(p.startsAt)} (within 24 hours).`,
    }),
    review_reminder: () => ({
        title: 'How was your service?',
        body: 'Your booking is complete. Leave a review to help other customers.',
    }),
    payment_succeeded: (p) => ({
        title: 'Payment successful',
        body: `Payment of ${formatMoney(p.amountMinor, p.currency)} was received.`,
    }),
    payment_refunded: (p) => ({
        title: 'Payment refunded',
        body: `A refund of ${formatMoney(p.amountMinor, p.currency)} was issued to the original card.`,
    }),
    reference_request_received: () => ({
        title: 'Customer reference requested',
        body: 'Another customer would like to hear about your experience.',
    }),
    reference_request_accepted: () => ({
        title: 'Reference request accepted',
        body: 'A previous customer accepted your reference request.',
    }),
    reference_request_declined: () => ({
        title: 'Reference request declined',
        body: 'A previous customer declined your reference request.',
    }),
    reference_response_received: () => ({
        title: 'Reference response received',
        body: 'A previous customer responded to your reference request.',
    }),
};

const TEMPLATE_PARAMS = {
    quote_received: ['providerName', 'amountMinor', 'currency'],
    quote_accepted: ['customerName'],
    quote_rejected: ['customerName'],
    quote_withdrawn: ['providerName'],
    message_received: ['senderName'],
    request_information_requested: ['providerName'],
    request_declined: ['providerName'],
    payment_succeeded: ['amountMinor', 'currency'],
    payment_refunded: ['amountMinor', 'currency'],
};
const BOOKING_TIME_TYPES = [
    'booking_created',
    'booking_confirmed',
    'booking_in_progress',
    'booking_cancelled',
    'booking_rescheduled',
    'booking_reminder',
];

function templateParamNames(type) {
    if (BOOKING_TIME_TYPES.includes(type)) return ['startsAt'];
    return TEMPLATE_PARAMS[type] || [];
}

function toParamValue(name, value) {
    if (name === 'startsAt') {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
    }
    if (name === 'amountMinor') {
        const amount = Number(value);
        return Number.isFinite(amount) ? amount : undefined;
    }
    return typeof value === 'string' && value.trim() ? value : undefined;
}

/**
 * The template inputs a client needs to render the body in its own language.
 * Only values the template actually used are kept, so an empty object means
 * the client should show its generic text for the type.
 */
function templateParams(type, payload = {}) {
    const params = {};
    for (const name of templateParamNames(type)) {
        if (payload[name] === undefined || payload[name] === null) continue;
        const value = toParamValue(name, payload[name]);
        if (value !== undefined) params[name] = value;
    }
    if (params.amountMinor !== undefined && !params.currency) params.currency = 'TRY';
    return params;
}

/** Adds `params` to the stored metadata when the generated body used any. */
function metadataWithParams(type, payload = {}) {
    const metadata = payload.metadata || null;
    if (payload.body) return metadata;
    const params = templateParams(type, payload);
    if (!Object.keys(params).length) return metadata;
    return { ...(metadata || {}), params };
}

/**
 * Create a notification for one user.
 *
 * @param {string} userId       recipient user id
 * @param {string} type         one of NOTIFICATION_TYPES (or `booking_<status>`)
 * @param {object} payload      template inputs + optional overrides:
 *   - title, body      override generated text
 *   - metadata         stored as JSONB (bookingId, quoteId, requestId, ...);
 *                      the template inputs are added as metadata.params
 *   - dedupeKey        idempotency key; same (user, key) is inserted only once
 * @param {object} client       optional pg client for transactions
 * @returns notification | null (null = duplicate suppressed)
 */
async function createNotification(userId, type, payload = {}, client) {
    const template = TEMPLATES[type];
    if (!template) {
        throw new Error(`Unknown notification type: ${type}`);
    }
    const generated = template(payload);
    return supportRepository.createNotification(
        userId,
        {
            type,
            title: payload.title || generated.title,
            body: payload.body || generated.body,
            metadata: metadataWithParams(type, payload),
            dedupeKey: payload.dedupeKey || null,
        },
        client,
    );
}

/** Send the same notification to several users (e.g. customer + provider). */
async function notifyUsers(userIds, type, payload = {}, client) {
    const unique = [...new Set(userIds.filter(Boolean))];
    return Promise.all(unique.map((id) => createNotification(id, type, payload, client)));
}

/** Helper: booking status change -> `booking_<status>` notification. */
async function notifyBookingStatus(userIds, status, payload = {}, client) {
    return notifyUsers(userIds, `booking_${status}`, payload, client);
}

module.exports = {
    NOTIFICATION_TYPES,
    TEMPLATES,
    templateParams,
    metadataWithParams,
    createNotification,
    notifyUsers,
    notifyBookingStatus,
};
