const { z } = require('zod');
const {
  dateSchema,
  paginatedQuery,
  supportedCurrencySchema,
  timeSchema,
  uuidSchema,
} = require('./common.validators');

// Mirrors the CHECK constraint on providers.verification_status (migration 003_marketplace.sql).
const verificationStatuses = ['unverified', 'pending', 'verified', 'rejected', 'suspended'];

// V1 sort options. distance_asc only makes sense once lat/lng are supplied (checked below).
const sortOptions = ['newest', 'price_asc', 'price_desc', 'rating_desc', 'distance_asc'];

// GET /api/v1/search query contract.
// Kept intentionally simple for the MVP: plain filters + one combined sort, no relevance scoring yet.
// Query-string values arrive as text, so the minor-unit amounts are coerced
// the same way lat/lng/minRating are.
const queryMoneyMinorSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const searchQuerySchema = paginatedQuery({
  q: z.string().trim().min(1).max(200).optional(), // free-text input for the NL search prototype
  categoryId: uuidSchema.optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().positive().max(10_000).optional(),
  minPrice: queryMoneyMinorSchema.optional(),
  maxPrice: queryMoneyMinorSchema.optional(),
  // Amounts are only compared within one currency: minPrice/maxPrice apply to
  // services in this currency, and price sorts list it first. Defaults to TRY.
  currency: supportedCurrencySchema.optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  availableOn: dateSchema.optional(),
  availableTime: timeSchema.optional(),
  verificationStatus: z.enum(verificationStatuses).optional(),
  sort: z.enum(sortOptions).optional(), // default('newest') moved to search.service.js so an explicit sort can be told apart from an inferred one
})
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
  )
  .refine(
    (query) => query.sort !== 'distance_asc' || (query.lat !== undefined && query.lng !== undefined),
    { message: 'sort=distance_asc requires lat and lng.', path: ['sort'] },
  )
  .refine(
    (query) => query.minPrice === undefined || query.maxPrice === undefined || query.maxPrice >= query.minPrice,
    { message: 'maxPrice must not be less than minPrice.', path: ['maxPrice'] },
  );

module.exports = { searchQuerySchema };
