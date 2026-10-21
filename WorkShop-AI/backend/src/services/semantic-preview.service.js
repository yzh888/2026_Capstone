const searchRepository = require('../repositories/search.repository');
const marketplaceRepository = require('../repositories/marketplace.repository');
const { parseSearchText } = require('./nlp-search.service');
const {
  scoreCandidateTexts,
  parseRequestWithAi,
} = require('./ai-recommendation-client.service');

const MIN_CONFIDENCE = 0.18;

async function previewRecommendations(text, k = 10) {
  const categories = await marketplaceRepository.listAvailableCategoryTerms();
  const categoryNameBySlug = new Map(categories.map((category) => [category.slug, category.name]));
  const parsed = parseSearchText(text, new Date(), categories);
  let categorySlug = parsed.categorySlug;
  if (!categorySlug) {
    try {
      const aiParsed = await parseRequestWithAi(text);
      const aiCategorySlug = {
        Plumbing: 'plumbing',
        Electrical: 'electrician',
        Cleaning: 'cleaning',
        Locksmith: 'locksmith',
        'Air Conditioning': 'air-conditioner-maintenance',
        'Appliance Repair': 'home-appliance-repair',
      }[aiParsed.service_category];
      categorySlug = categoryNameBySlug.has(aiCategorySlug) ? aiCategorySlug : null;
    } catch (_error) {
      categorySlug = null;
    }
  }
  const { items } = await searchRepository.search({
    page: 1,
    limit: 100,
    sort: 'rating_desc',
  });

  if (items.length === 0) {
    return {
      recommendationMethod: 'semantic_preview',
      needsClarification: false,
      messageCode: 'noServices',
      message: 'No services are currently available.',
      results: [],
      pagination: { page: 1, limit: k, total: 0, totalPages: 0 },
    };
  }

  const scores = await scoreCandidateTexts(
    text,
    items.map((item) => [
      item.categoryName,
      item.title,
      item.description,
    ].filter(Boolean).join('. ')),
  );

  const ranked = items
    .map((item, index) => ({ item, score: scores[index] }))
    .filter(({ item }) => !categorySlug ||
      item.categoryName === categoryNameBySlug.get(categorySlug))
    .sort((a, b) => b.score - a.score || b.item.ratingAverage - a.item.ratingAverage);

  const confidence = ranked[0]?.score ?? 0;
  const needsClarification = confidence < MIN_CONFIDENCE;
  const results = needsClarification ? [] : ranked.slice(0, k).map(({ item, score }, index) => ({
    ...item,
    rank: index + 1,
    finalScore: score,
    rankingReasons: ['Semantically relevant to your description', 'Location has not been selected'],
    rankingReasonCodes: [
      { code: 'semanticallyRelevant', params: {} },
      { code: 'locationNotSelected', params: {} },
    ],
  }));

  return {
    recommendationMethod: 'semantic_preview',
    needsClarification,
    messageCode: needsClarification ? 'needsDetail' : 'matchesChooseLocation',
    message: needsClarification
      ? 'Please add a little more detail about the service you need.'
      : 'These services match your description. Choose a location to see nearby providers.',
    results,
    pagination: {
      page: 1,
      limit: k,
      total: results.length,
      totalPages: results.length > 0 ? 1 : 0,
    },
  };
}

module.exports = { previewRecommendations };
