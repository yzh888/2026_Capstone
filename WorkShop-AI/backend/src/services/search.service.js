const searchRepository = require('../repositories/search.repository');
const { parseSearchText } = require('./nlp-search.service');
const { paginationMeta } = require('../validators/common.validators');

async function search(filters) {
  const parsed = filters.q ? parseSearchText(filters.q) : {};

  const effectiveFilters = {
    ...filters,
    availableOn: filters.availableOn ?? parsed.availableOn,
    availableTime: filters.availableTime ?? parsed.availableTime,
    q: parsed.keywords || undefined,
  };

  const result = await searchRepository.search(effectiveFilters);
  return { results: result.items, pagination: paginationMeta(filters, result.total) };
}

module.exports = { search };
