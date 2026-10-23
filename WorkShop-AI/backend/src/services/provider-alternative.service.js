const marketplaceRepository = require('../repositories/marketplace.repository');
const providerRepository = require('../repositories/provider.repository');
const searchRepository = require('../repositories/search.repository');
const { parseSearchText } = require('./nlp-search.service');
const { AppError } = require('../utils/app-error');

// The provider details page shows at most three alternative cards.
const MAX_ALTERNATIVES = 3;

// The customer's service need, taken from the most reliable source available.
// Nothing is invented: if none of the three sources gives a category, the
// request fails instead of falling back to "popular" or "any" providers.
async function resolveCategory(query, parsed, providerId) {
  if (query.categoryId) {
    return { categoryId: query.categoryId, categorySlug: null };
  }

  if (query.serviceId) {
    const service = await marketplaceRepository.findPublicServiceById(query.serviceId);
    // serviceId is meant to be the service the customer is looking at on this
    // provider's page, so it has to exist, still be on sale, and belong to that
    // provider. All three failures give the same 404, so a caller cannot use
    // this endpoint to probe which service ids exist or who owns them.
    if (!service || service.status !== 'active' || service.providerId !== providerId) {
      throw new AppError(
        404,
        'SERVICE_NOT_FOUND',
        'No active service with that id belongs to this provider.',
      );
    }
    return { categoryId: service.categoryId, categorySlug: null };
  }

  if (parsed.categorySlug) {
    return { categoryId: null, categorySlug: parsed.categorySlug };
  }

  // Same error code the AI recommendation endpoint already uses for this case.
  throw new AppError(400, 'CATEGORY_REQUIRED', 'Please specify a supported service category.');
}

// With coordinates the repository can check that the provider's service area
// really covers the customer, so sorting by distance is meaningful. Without
// coordinates nothing at all can be said about distance, so we sort by rating
// and return ratingCount too, so a card can show how many reviews that average
// is based on. No new score is calculated here.
function chooseSort(query) {
  if (query.lat !== undefined && query.lng !== undefined) {
    return 'distance_asc';
  }
  return 'rating_desc';
}

async function listAlternatives(providerId, query) {
  const provider = await providerRepository.findPublicProviderById(providerId);
  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider was not found.');
  }

  // The same parser the search endpoint uses, so "I need an electrician
  // tomorrow morning" is understood the same way in both places. An explicit
  // query parameter always wins over a value read out of the free text.
  let parsed = {};
  if (query.q) {
    const categories = await marketplaceRepository.listAvailableCategoryTerms();
    parsed = parseSearchText(query.q, new Date(), categories);
  }

  // "near me" is the customer asking for nearby providers. Without coordinates
  // we cannot answer that, and quietly returning a rating-based list instead
  // would look like an answer to a question we never checked. Same rule, and
  // same error code, as the search endpoint.
  if (parsed.nearMe && (query.lat === undefined || query.lng === undefined)) {
    throw new AppError(400, 'LOCATION_REQUIRED', '"near me" requires lat and lng.');
  }

  const category = await resolveCategory(query, parsed, providerId);

  const availableOn = query.availableOn ?? parsed.availableOn ?? null;
  // A time of day is only usable together with a date.
  const availableTime = availableOn
    ? (query.availableTime ?? parsed.availableTime ?? null)
    : null;
  const sort = chooseSort(query);

  const alternatives = await searchRepository.findAlternativeProviders({
    excludeProviderId: providerId,
    categoryId: category.categoryId,
    categorySlug: category.categorySlug,
    lat: query.lat,
    lng: query.lng,
    radiusKm: query.radiusKm,
    availableOn,
    availableTime,
    sort,
    limit: MAX_ALTERNATIVES,
  });

  return {
    alternatives,
    // What the list was actually built from, so the frontend can label the
    // cards truthfully instead of guessing why a provider is shown.
    criteria: {
      categoryId: category.categoryId,
      categorySlug: category.categorySlug,
      sort,
      hasLocation: query.lat !== undefined && query.lng !== undefined,
      availableOn,
      availableTime,
    },
  };
}

module.exports = { MAX_ALTERNATIVES, listAlternatives };
