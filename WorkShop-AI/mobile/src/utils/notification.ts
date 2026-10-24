import type { Notification } from '../api/support';
import i18n, { formatLocale } from '../i18n';
import { formatMoney } from './format';

// Mobile copy of the Web logic in frontend/src/utils/notification.ts.

type Params = Record<string, unknown>;
type BodyRule = { key: string; needs: string[]; equals?: Record<string, string> };

function statusRule(status: string): BodyRule {
  return { key: `booking_${status}_with_id`, needs: ['bookingId', 'status'], equals: { status } };
}

// Ordered from most to least specific; the first rule whose parameters are all
// present (and equal to `equals`, when given) is used. Types without a rule here
// have a single fixed body.
const BODY_RULES: Record<string, BodyRule[]> = {
  quote_received: [
    { key: 'quote_received_amount', needs: ['providerName', 'amountMinor', 'currency'] },
    { key: 'quote_received', needs: ['providerName'] },
  ],
  quote_accepted: [{ key: 'quote_accepted', needs: ['customerName'] }],
  quote_rejected: [{ key: 'quote_rejected', needs: ['customerName'] }],
  quote_withdrawn: [{ key: 'quote_withdrawn', needs: ['providerName'] }],
  message_received: [{ key: 'message_received', needs: ['senderName'] }],
  request_information_requested: [{ key: 'request_information_requested', needs: ['providerName'] }],
  request_declined: [{ key: 'request_declined', needs: ['providerName'] }],
  booking_created: [
    { key: 'booking_created_from_quote', needs: ['origin'], equals: { origin: 'accepted_quote' } },
    { key: 'booking_created', needs: ['startsAt'] },
  ],
  booking_confirmed: [statusRule('confirmed'), { key: 'booking_confirmed', needs: ['startsAt'] }],
  booking_in_progress: [statusRule('in_progress'), { key: 'booking_in_progress', needs: ['startsAt'] }],
  booking_completed: [statusRule('completed')],
  booking_cancelled: [statusRule('cancelled'), { key: 'booking_cancelled', needs: ['startsAt'] }],
  booking_rescheduled: [{ key: 'booking_rescheduled', needs: ['startsAt'] }],
  booking_reminder: [{ key: 'booking_reminder', needs: ['startsAt'] }],
  payment_succeeded: [{ key: 'payment_succeeded', needs: ['amountMinor', 'currency'] }],
  payment_refunded: [{ key: 'payment_refunded', needs: ['amountMinor', 'currency'] }],
};

const STATUS_CHANGE_TYPES = new Set(['booking_confirmed', 'booking_in_progress', 'booking_completed', 'booking_cancelled']);

const FIXED_BODY_TYPES = new Set([
  'review_reminder',
  'reference_request_received',
  'reference_request_accepted',
  'reference_request_declined',
  'reference_response_received',
]);

function isObject(value: unknown): value is Params {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validParam(name: string, value: unknown) {
  if (name === 'amountMinor') return typeof value === 'number' && Number.isFinite(value);
  if (name === 'startsAt') return typeof value === 'string' && !Number.isNaN(new Date(value).getTime());
  return typeof value === 'string' && value.trim() !== '';
}

function notificationParams(notification: Notification): Params {
  const metadata = notification.metadata;
  if (!metadata) return {};
  const params = isObject(metadata.params) ? { ...metadata.params } : {};
  // Booking reminders stored the start time in metadata before params existed.
  if (notification.type === 'booking_reminder' && params.startsAt === undefined) {
    params.startsAt = metadata.startsAt;
  }
  // Status changes stored the booking id and status in metadata before params existed.
  if (STATUS_CHANGE_TYPES.has(notification.type) && params.bookingId === undefined && params.status === undefined) {
    params.bookingId = metadata.bookingId;
    params.status = metadata.status;
  }
  return params;
}

/** The server writes booking times in UTC, so they are shown in UTC with the zone named. */
export function formatNotificationTime(value: string) {
  return new Intl.DateTimeFormat(formatLocale(), {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'UTC', timeZoneName: 'short',
  }).format(new Date(value));
}

function text(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function interpolation(params: Params) {
  return {
    providerName: text(params.providerName),
    customerName: text(params.customerName),
    senderName: text(params.senderName),
    bookingId: text(params.bookingId),
    amount: typeof params.amountMinor === 'number' && typeof params.currency === 'string'
      ? formatMoney(params.amountMinor, params.currency)
      : undefined,
    when: typeof params.startsAt === 'string' ? formatNotificationTime(params.startsAt) : undefined,
  };
}

function genericKey(notification: Notification) {
  if (notification.type === 'quote_rejected' && notification.metadata?.reason === 'another_quote_accepted') {
    return 'quote_not_selected';
  }
  return notification.type;
}

/** Title in the current language; types this app does not know keep the stored title. */
export function notificationTitle(notification: Notification): string {
  return i18n.t(`notifications.titles.${notification.type}`, { defaultValue: notification.title });
}

/**
 * Body text for a notification in the current language. Uses the stored
 * parameters when present, a generic text for the type when they are missing,
 * and the stored body for types this app does not know.
 */
export function notificationBody(notification: Notification): string {
  const { type } = notification;
  if (FIXED_BODY_TYPES.has(type)) return i18n.t(`notifications.bodies.${type}`, { defaultValue: notification.body });
  const rules = BODY_RULES[type];
  if (!rules) return notification.body;

  const params = notificationParams(notification);
  const rule = rules.find(({ needs, equals = {} }) =>
    needs.every((name) => validParam(name, params[name]) && (equals[name] === undefined || equals[name] === params[name])));
  if (rule) return i18n.t(`notifications.bodies.${rule.key}`, { ...interpolation(params), defaultValue: notification.body });

  // The provider's own question is stored as the body of this type.
  if (type === 'request_information_requested') return notification.body;
  return i18n.t(`notifications.genericBodies.${genericKey(notification)}`, { defaultValue: notification.body });
}
