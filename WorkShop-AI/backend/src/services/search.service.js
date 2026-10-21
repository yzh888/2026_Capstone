const searchRepository = require('../repositories/search.repository');
const marketplaceRepository = require('../repositories/marketplace.repository');
const { parseSearchText } = require('./nlp-search.service');
const { recordInteraction } = require('./interaction.service');
const { paginationMeta } = require('../validators/common.validators');
const { AppError } = require('../utils/app-error');

// Week 6 personalization needs a history of what was searched for, not of who
// searched or where they stood. The raw q text and the exact lat/lng are left
// out on purpose; hasLocation records that a point was supplied without
// recording the point itself. Fields the caller did not use are omitted.
function buildSearchMetadata(filters, effectiveFilters, resultCount) {
  const metadata = {
    hasLocation: filters.lat !== undefined && filters.lng !== undefined,
    sort: effectiveFilters.sort,
    resultCount,
  };

  const optionalFields = {
    categorySlug: effectiveFilters.categorySlug,
    radiusKm: filters.radiusKm,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    minRating: filters.minRating,
    availableOn: effectiveFilters.availableOn,
    availableTime: effectiveFilters.availableTime,
    verificationStatus: filters.verificationStatus,
  };

  for (const [field, value] of Object.entries(optionalFields)) {
    if (value !== undefined) metadata[field] = value;
  }

  return metadata;
}

async function search(filters, userId = null) {
  let parsed = {};
  if (filters.q) {
    const categories = await marketplaceRepository.listAvailableCategoryTerms();
    parsed = parseSearchText(filters.q, new Date(), categories);
  }

  let inferredSort = parsed.sort; // "affordable" -> price_asc

  if (parsed.nearMe) {
    if (filters.lat === undefined || filters.lng === undefined) {
      throw new AppError(400, 'LOCATION_REQUIRED', '"near me" requires lat and lng.');
    }
    inferredSort = 'distance_asc'; // near me wins over affordable when both are present
  }

  const effectiveFilters = {
    ...filters,
    categorySlug: filters.categoryId ? undefined : parsed.categorySlug,
    availableOn: filters.availableOn ?? parsed.availableOn,
    availableTime: filters.availableTime ?? parsed.availableTime,
    sort: filters.sort ?? inferredSort ?? 'newest',
    q: parsed.keywords || undefined,
  };

  const result = await searchRepository.search(effectiveFilters);

  try {
    await recordInteraction({
      type: 'search',
      userId,
      categoryId: filters.categoryId ?? null,
      metadata: buildSearchMetadata(filters, effectiveFilters, result.total),
    });
  } catch (_error) {
    // Logging is best effort. A search that succeeded must never be turned into
    // an error because its interaction could not be written.
  }

  return { results: result.items, pagination: paginationMeta(filters, result.total) };
}

module.exports = { search };
