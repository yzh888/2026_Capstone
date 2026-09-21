const { z } = require('zod');
const {
  dateSchema,
  idParams,
  timeSchema,
  uuidSchema,
} = require('./common.validators');

// GET /api/v1/providers/:providerId/alternatives
// The provider the customer is currently looking at comes from the path.
const alternativeProviderParamsSchema = idParams('providerId');

// Everything here is optional context the customer may already have entered.
// The service need still has to come from categoryId, serviceId or q: if none
// of them gives a category the service returns 400 CATEGORY_REQUIRED instead of
// guessing one. There is no budget filter and no price sorting in this version.
const alternativeProviderQuerySchema = z
  .object({
    categoryId: uuidSchema.optional(),
    serviceId: uuidSchema.optional(),
    q: z.string().trim().min(1).max(200).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().positive().max(10_000).optional(),
    availableOn: dateSchema.optional(),
    availableTime: timeSchema.optional(),
  })
  .strict()
  .refine(
    (query) => (query.lat === undefined) === (query.lng === undefined),
    { message: 'lat and lng must be supplied together.', path: ['lat'] },
  )
  .refine(
    (query) => query.radiusKm === undefined || (query.lat !== undefined && query.lng !== undefined),
    { message: 'radiusKm requires lat and lng.', path: ['radiusKm'] },
  )
  .refine(
    (query) => query.availableTime === undefined || query.availableOn !== undefined,
    { message: 'availableTime requires availableOn.', path: ['availableTime'] },
  );

module.exports = {
  alternativeProviderParamsSchema,
  alternativeProviderQuerySchema,
};
