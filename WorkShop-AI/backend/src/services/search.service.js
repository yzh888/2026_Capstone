const searchRepository = require('../repositories/search.repository');
const { parseSearchText } = require('./nlp-search.service');
const { paginationMeta } = require('../validators/common.validators');
const { AppError } = require('../utils/app-error');

async function search(filters) {
  const parsed = filters.q ? parseSearchText(filters.q) : {};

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
  return { results: result.items, pagination: paginationMeta(filters, result.total) };
}

module.exports = { search };
