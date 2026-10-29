const { z } = require('zod');
const {
  dateSchema,
  idParams,
  moneyMinorSchema,
  paginatedQuery,
  supportedCurrencySchema,
  timeSchema,
  uuidSchema,
} = require('./common.validators');
const { servicePricingInputSchema } = require('../pricing/service-pricing');

const serviceStatuses = ['draft', 'active', 'inactive', 'archived'];
const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
      return true;
    } catch (_error) {
      return false;
    }
  }, 'Use a valid IANA time zone.');

const categoryListQuerySchema = paginatedQuery({
  active: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
});
const categoryParamsSchema = idParams();

const serviceFields = {
  categoryId: uuidSchema,
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().min(1).max(5000),
  priceMinor: moneyMinorSchema,
  currency: supportedCurrencySchema.optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  status: z.enum(serviceStatuses).optional(),
  pricing: servicePricingInputSchema.optional(),
};
const createServiceBodySchema = z.object(serviceFields).strict();
const generateServiceDescriptionBodySchema = z
  .object({
    categoryName: z.string().trim().min(2).max(120),
    title: z.string().trim().min(2).max(160),
    skills: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    serviceDetails: z.string().trim().max(1500).optional(),
    tone: z.enum(['professional', 'friendly', 'concise']).default('professional'),
    language: z.enum(['en', 'tr']).default('en'),
  })
  .strict();
const updateServiceBodySchema = z
  .object(Object.fromEntries(Object.entries(serviceFields).map(([key, schema]) => [key, schema.optional()])))
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one service field.');
const serviceParamsSchema = idParams();
const serviceListQuerySchema = paginatedQuery({
  categoryId: uuidSchema.optional(),
  providerId: uuidSchema.optional(),
  status: z.enum(serviceStatuses).optional(),
});

const coordinateFields = {
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
};
const locationFields = {
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code.')
    .transform((value) => value.toUpperCase()),
  city: z.string().trim().min(1).max(120),
  district: z.string().trim().min(1).max(120).nullable().optional(),
  address: z.string().trim().min(1).max(1000).nullable().optional(),
  ...coordinateFields,
};
function coordinatesArePaired(value) {
  const hasLatitude = value.latitude !== undefined && value.latitude !== null;
  const hasLongitude = value.longitude !== undefined && value.longitude !== null;
  return hasLatitude === hasLongitude;
}
const createLocationBodySchema = z
  .object(locationFields)
  .strict()
  .refine(coordinatesArePaired, 'Latitude and longitude must be supplied together.');

const resolveLocationSelectionBodySchema = z
  .object({
    selectionToken: z
      .string()
      .trim()
      .min(
        1,
        'A location selection token is required.',
      )
      .max(
        8192,
        'The location selection token is too long.',
      ),
  })
  .strict();

const updateLocationBodySchema = z
  .object(Object.fromEntries(Object.entries(locationFields).map(([key, schema]) => [key, schema.optional()])))
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one location field.')
  .refine(coordinatesArePaired, 'Latitude and longitude must be supplied together.');
const locationParamsSchema = idParams();
const locationListQuerySchema = paginatedQuery({
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code.')
    .transform((value) => value.toUpperCase())
    .optional(),
  city: z.string().trim().min(1).max(120).optional(),
});

const providerIdParamsSchema = idParams('providerId');
const serviceAreaParamsSchema = idParams();
// Exactly one location source: a verified Geoapify selection (preferred), or an
// existing public location that already has trusted coordinates.
const createServiceAreaBodySchema = z
  .object({
    locationId: uuidSchema.optional(),
    selectionToken: z.string().trim().min(1).max(8192).optional(),
    radiusKm: z.number().positive().max(10_000),
  })
  .strict()
  .refine(
    (body) => (body.locationId === undefined) !== (body.selectionToken === undefined),
    { message: 'Provide either locationId or selectionToken, not both.', path: ['selectionToken'] },
  );
const updateServiceAreaBodySchema = z
  .object({ radiusKm: z.number().positive().max(10_000) })
  .strict();
const serviceAreaListQuerySchema = paginatedQuery();

const availabilityFields = {
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: timeSchema,
  endTime: timeSchema,
  timezone: timezoneSchema.optional(),
  validFrom: dateSchema.nullable().optional(),
  validUntil: dateSchema.nullable().optional(),
  isAvailable: z.boolean().optional(),
};
function validAvailabilityWindow(value) {
  return value.startTime === undefined || value.endTime === undefined || value.endTime > value.startTime;
}
function validDateWindow(value) {
  return !value.validFrom || !value.validUntil || value.validUntil >= value.validFrom;
}
const createAvailabilityBodySchema = z
  .object({ ...availabilityFields, timezone: timezoneSchema })
  .strict()
  .refine(validAvailabilityWindow, 'End time must be later than start time.')
  .refine(validDateWindow, 'Valid-until must not be earlier than valid-from.');
const updateAvailabilityBodySchema = z
  .object(Object.fromEntries(Object.entries(availabilityFields).map(([key, schema]) => [key, schema.optional()])))
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one availability field.')
  .refine(validAvailabilityWindow, 'End time must be later than start time.')
  .refine(validDateWindow, 'Valid-until must not be earlier than valid-from.');
const availabilityParamsSchema = idParams();
const availabilityListQuerySchema = paginatedQuery({
  available: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
});

module.exports = {
  availabilityListQuerySchema,
  availabilityParamsSchema,
  categoryListQuerySchema,
  categoryParamsSchema,
  createAvailabilityBodySchema,
  createLocationBodySchema,
  createServiceAreaBodySchema,
  createServiceBodySchema,
  generateServiceDescriptionBodySchema,
  locationListQuerySchema,
  locationParamsSchema,
  resolveLocationSelectionBodySchema,
  providerIdParamsSchema,
  serviceAreaListQuerySchema,
  serviceAreaParamsSchema,
  serviceListQuerySchema,
  serviceParamsSchema,
  updateAvailabilityBodySchema,
  updateLocationBodySchema,
  updateServiceAreaBodySchema,
  updateServiceBodySchema,
};
