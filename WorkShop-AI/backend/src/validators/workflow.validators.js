const { z } = require('zod');
const {
  currencySchema,
  dateTimeSchema,
  idParams,
  moneyMinorSchema,
  paginatedQuery,
  uuidSchema,
} = require('./common.validators');

const requestStatuses = ['draft', 'open', 'matched', 'quoted', 'booked', 'cancelled', 'closed'];
const requestFields = {
  rawQuery: z
    .string()
    .max(4000)
    .refine((value) => value.trim().length > 0, 'Raw query must contain non-whitespace text.'),
  description: z.string().trim().min(1).max(5000).nullable().optional(),
  categoryId: uuidSchema.nullable().optional(),
  locationId: uuidSchema,
  // Week 7: a request is addressed to exactly one provider. serviceId is
  // optional, but when supplied it must be an active service owned by that
  // provider (checked in workflow.service.js). Neither may change after
  // creation, which is why updateServiceRequestBodySchema does not list them.
  providerId: uuidSchema,
  serviceId: uuidSchema.optional(),
  // Optional idempotency key. Reuse the same value when retrying one
  // submission; a fresh submission needs a fresh key.
  submissionId: uuidSchema.optional(),
  budgetMinMinor: moneyMinorSchema.nullable().optional(),
  budgetMaxMinor: moneyMinorSchema.nullable().optional(),
  currency: currencySchema.optional(),
  preferredStartAt: dateTimeSchema.nullable().optional(),
  preferredEndAt: dateTimeSchema.nullable().optional(),
  urgency: z.enum(['low', 'normal', 'high', 'emergency']).optional(),
  status: z.enum(['draft', 'open']).optional(),
};

const providerResponseStatuses = [
  'pending',
  'needs_information',
  'declined',
];

const declineReasons = [
  'unavailable_time',
  'service_area',
  'service_scope',
  'agreement',
  'other',
];

const updateProviderResponseBodySchema =
  z.discriminatedUnion('status', [
    z
      .object({
        status: z.literal('declined'),
        reason: z.enum(declineReasons).optional(),
        note: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .nullable()
          .optional(),
      })
      .strict(),
    z
      .object({
        status: z.literal('pending'),
      })
      .strict(),
  ]);

const requestInformationBodySchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1)
      .max(5000),
  })
  .strict();

function validBudgetRange(value) {
  return value.budgetMinMinor == null
    || value.budgetMaxMinor == null
    || value.budgetMaxMinor >= value.budgetMinMinor;
}
function validDateTimeWindow(value, startField, endField) {
  return value[startField] == null
    || value[endField] == null
    || new Date(value[endField]) > new Date(value[startField]);
}
function validDateTimePair(value, startField, endField) {
  const hasStart = value[startField] != null;
  const hasEnd = value[endField] != null;
  return hasStart === hasEnd;
}
const createServiceRequestBodySchema = z
  .object(requestFields)
  .strict()
  .refine(validBudgetRange, 'Budget maximum must be at least the budget minimum.')
  .refine(
    (value) => validDateTimeWindow(value, 'preferredStartAt', 'preferredEndAt'),
    'Preferred end time must be later than the start time.',
  );
const updateServiceRequestBodySchema = z
  .object({
    description: requestFields.description,
    categoryId: requestFields.categoryId,
    locationId: requestFields.locationId.optional(),
    budgetMinMinor: requestFields.budgetMinMinor,
    budgetMaxMinor: requestFields.budgetMaxMinor,
    currency: requestFields.currency,
    preferredStartAt: requestFields.preferredStartAt,
    preferredEndAt: requestFields.preferredEndAt,
    urgency: requestFields.urgency,
    status: z.enum(['open', 'cancelled', 'closed']).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one request field.')
  .refine(validBudgetRange, 'Budget maximum must be at least the budget minimum.')
  .refine(
    (value) => validDateTimeWindow(value, 'preferredStartAt', 'preferredEndAt'),
    'Preferred end time must be later than the start time.',
  );
const serviceRequestParamsSchema = idParams();
const requestQuoteParamsSchema = idParams('requestId');
const serviceRequestListQuerySchema = paginatedQuery({
  status: z.enum(requestStatuses).optional(),
  excludeStatus: z.enum(requestStatuses).optional(),
  categoryId: uuidSchema.optional(),
  providerResponseStatus: z
    .enum(providerResponseStatuses)
    .optional(),
});

const quoteFields = {
  serviceId: uuidSchema.nullable().optional(),
  amountMinor: moneyMinorSchema,
  currency: currencySchema.optional(),
  message: z.string().trim().min(1).max(3000).nullable().optional(),
  proposedStartAt: dateTimeSchema.nullable().optional(),
  proposedEndAt: dateTimeSchema.nullable().optional(),
  confirmOutsideAvailability: z.boolean().optional(),
  expiresAt: dateTimeSchema.nullable().optional(),
};
const createQuoteBodySchema = z
  .object(quoteFields)
  .strict()
  .refine(
    (value) => validDateTimePair(value, 'proposedStartAt', 'proposedEndAt'),
    'Proposed start and end time must be provided together.',
  )
  .refine(
    (value) => validDateTimeWindow(value, 'proposedStartAt', 'proposedEndAt'),
    'Proposed end time must be later than the start time.',
  );
const updateQuoteBodySchema = z
  .object({
    serviceId: quoteFields.serviceId,
    amountMinor: quoteFields.amountMinor.optional(),
    currency: quoteFields.currency,
    message: quoteFields.message,
    proposedStartAt: quoteFields.proposedStartAt,
    proposedEndAt: quoteFields.proposedEndAt,
    confirmOutsideAvailability: quoteFields.confirmOutsideAvailability,
    expiresAt: quoteFields.expiresAt,
    status: z.enum(['accepted', 'rejected', 'withdrawn']).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one quote field.')
  .refine(
    (value) => validDateTimeWindow(value, 'proposedStartAt', 'proposedEndAt'),
    'Proposed end time must be later than the start time.',
  );
const quoteParamsSchema = idParams();
const quoteListQuerySchema = paginatedQuery({
  status: z.enum(['pending', 'accepted', 'rejected', 'withdrawn', 'expired']).optional(),
});

const createBookingBodySchema = z
  .object({
    quoteId: uuidSchema,
    locationId: uuidSchema,
    startsAt: dateTimeSchema,
    endsAt: dateTimeSchema,
  })
  .strict()
  .refine(
    (value) => validDateTimeWindow(value, 'startsAt', 'endsAt'),
    'Booking end time must be later than the start time.',
  );
const updateBookingBodySchema = z
  .object({ status: z.enum(['confirmed', 'in_progress', 'completed', 'cancelled']) })
  .strict();
const bookingParamsSchema = idParams();
const bookingListQuerySchema = paginatedQuery({
  status: z.enum(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled']).optional(),
});

module.exports = {
  bookingListQuerySchema,
  bookingParamsSchema,
  createBookingBodySchema,
  createQuoteBodySchema,
  createServiceRequestBodySchema,
  quoteListQuerySchema,
  quoteParamsSchema,
  requestQuoteParamsSchema,
  serviceRequestListQuerySchema,
  serviceRequestParamsSchema,
  updateBookingBodySchema,
  updateQuoteBodySchema,
  updateServiceRequestBodySchema,
  updateProviderResponseBodySchema,
  requestInformationBodySchema,
};
