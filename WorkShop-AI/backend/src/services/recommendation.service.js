const { randomUUID } = require('node:crypto');

const recommendationRepository = require(
  '../repositories/recommendation.repository'
);
const marketplaceRepository = require(
  '../repositories/marketplace.repository'
);
const {
  parseRequestWithAi,
  requestAiRecommendations,
} = require('./ai-recommendation-client.service');
const {
  parseSearchText,
} = require('./nlp-search.service');

const ALL_CATEGORIES = '__all__';
const CLARIFICATION_CONFIDENCE_THRESHOLD = 0.2;

const CLARIFICATION_SUGGESTIONS = Object.freeze([
  {
    label: 'Water leak or plumbing',
    query: 'I need help with a water leak.',
  },
  {
    label: 'Electrical or power problem',
    query: 'I have an electrical power problem.',
  },
  {
    label: 'Home or office cleaning',
    query: 'I need my home or office cleaned.',
  },
  {
    label: 'Door lock or lost keys',
    query: 'I am locked out and need help with my door.',
  },
]);

const CLARIFICATION_QUESTION =
  'What kind of help do you need? Please describe the problem or choose an example below.';

const AI_CATEGORY_TO_SLUG = Object.freeze({
  Plumbing: 'plumbing',
  Electrical: 'electrician',
  Cleaning: 'cleaning',
  Locksmith: 'locksmith',
  'Air Conditioning': 'air-conditioner-maintenance',
  'Appliance Repair': 'home-appliance-repair',
});

function calendarDayOfWeek(dateText) {
  return new Date(`${dateText}T00:00:00.000Z`)
    .getUTCDay();
}

function buildAvailability(candidate, preferredDate) {
  const rows = candidate.availability;

  if (!preferredDate) {
    return {
      available: rows.length > 0,
      availableSlots: null,
    };
  }

  const requestedDay = calendarDayOfWeek(preferredDate);

  const matchingRows = rows.filter(
    (row) => Number(row.dayOfWeek) === requestedDay,
  );

  return {
    available: matchingRows.length > 0,
    availableSlots: matchingRows.map((row) => ({
      date: preferredDate,
      start_time: row.startTime,
      end_time: row.endTime,
    })),
  };
}

function buildSemanticText(candidate) {
  return [
    candidate.categoryName,
    candidate.title,
    candidate.description,
    candidate.skills.join(' '),
    candidate.profileDescription,
  ]
    .filter(Boolean)
    .join('. ');
}

function buildAiCandidate(candidate, preferredDate) {
  const availability = buildAvailability(
    candidate,
    preferredDate,
  );

  return {
    provider_id: candidate.providerId,
    name: candidate.businessName,
    category: candidate.categorySlug,

    latitude: candidate.location.latitude,
    longitude: candidate.location.longitude,
    service_radius_km:
      candidate.location.serviceRadiusKm,

    // The Demo data currently has only one fixed service price.
    price_min: candidate.priceMinor,
    price_max: candidate.priceMinor,

    rating: candidate.ratingAverage,
    available: availability.available,
    available_slots: availability.availableSlots,

    verified:
      candidate.verificationStatus === 'verified',

    experience_years: candidate.experienceYears,

    semantic_text: buildSemanticText(candidate),
  };
}

function buildPublicResult(candidate, ranking) {
  return {
    serviceId: candidate.serviceId,
    providerId: candidate.providerId,
    businessName: candidate.businessName,

    title: candidate.title,
    description: candidate.description,
    skills: candidate.skills,

    categoryId: candidate.categoryId,
    categoryName: candidate.categoryName,
    categorySlug: candidate.categorySlug,

    priceMinor: candidate.priceMinor,
    currency: candidate.currency,

    ratingAverage: candidate.ratingAverage,
    ratingCount: candidate.ratingCount,
    verificationStatus: candidate.verificationStatus,

    distanceKm: ranking.distance_km,

    matchedLocation: {
      locationId: candidate.location.locationId,
      countryCode: candidate.location.countryCode,
      city: candidate.location.city,
      district: candidate.location.district,
      latitude: candidate.location.latitude,
      longitude: candidate.location.longitude,
    },

    rank: ranking.rank,
    finalScore: ranking.final_score,
    factorScores: ranking.factor_scores,
    rankingReasons: ranking.ranking_reasons,

    createdAt: candidate.createdAt,
  };
}

async function recommend(body, userId = null) {
  const categories = await marketplaceRepository.listAvailableCategoryTerms();
  const availableSlugs = new Set(categories.map((category) => category.slug));
  const parsed = parseSearchText(body.text, new Date(), categories);

  let categorySlug =
    body.categorySlug || parsed.categorySlug;

  let categoryMethod = categorySlug
    ? 'rule_or_explicit'
    : 'ai_fallback';

  if (!categorySlug) {
    try {
      const aiParsed = await parseRequestWithAi(
        body.text,
      );

      const aiCategorySlug = AI_CATEGORY_TO_SLUG[aiParsed.service_category];
      categorySlug = availableSlugs.has(aiCategorySlug) ? aiCategorySlug : null;
    } catch (_error) {
      // Category parsing is an optimisation, not a hard requirement.
      // The semantic ranker can still search across nearby services.
      categorySlug = null;
    }
  }

  if (!categorySlug) {
    categoryMethod = 'semantic_global_fallback';
  }

  const categoryIsUnclear = !categorySlug;

  const preferredDate =
    body.preferredDate || parsed.availableOn || null;

  const preferredTime =
    body.preferredTime || parsed.availableTime || null;

  const candidates = await recommendationRepository.findRecommendationCandidates({
    categorySlug,
    latitude: body.latitude,
    longitude: body.longitude,
    radiusKm:
      body.radiusKm ?? null,
    limit: 50,
  });

  if (candidates.length === 0) {
    return {
      requestId: randomUUID(),
      recommendationMethod: 'ai_v2',
      parsedRequest: {
        categorySlug,
        categoryMethod,
        preferredDate,
        preferredTime,
      },
      needsClarification: categoryIsUnclear,
      message: categoryIsUnclear
        ? 'I could not confidently understand the requested service.'
        : 'No suitable services were found nearby.',
      clarificationQuestion: categoryIsUnclear
        ? CLARIFICATION_QUESTION
        : null,
      suggestedQueries: categoryIsUnclear
        ? CLARIFICATION_SUGGESTIONS
        : [],
      results: [],
      pagination: {
        page: 1,
        limit: body.k,
        total: 0,
        totalPages: 0,
      },
    };
  }

  const requestId = randomUUID();

  const aiPayload = {
    text: body.text,

    job_request: {
      request_id: requestId,
      category: categorySlug || ALL_CATEGORIES,
      latitude: body.latitude,
      longitude: body.longitude,

      budget_min:
        body.budgetMinMinor ?? null,

      budget_max:
        body.budgetMaxMinor ?? null,

      preferred_date: preferredDate,
      preferred_time: preferredTime,
      urgency: body.urgency,
    },

    provider_candidates: candidates.map(
      (candidate) => buildAiCandidate(
        candidate,
        preferredDate,
      ),
    ),

    k: body.k,

    require_availability:
      body.requireAvailability,
  };

  const rankingResults =
    await requestAiRecommendations(aiPayload);

  const candidatesByProviderId = new Map(
    candidates.map((candidate) => [
      candidate.providerId,
      candidate,
    ]),
  );

  let results = rankingResults
    .map((ranking) => {
      const candidate = candidatesByProviderId.get(
        ranking.provider_id,
      );

      if (!candidate) {
        return null;
      }

      return buildPublicResult(candidate, ranking);
    })
    .filter(Boolean);

  const semanticConfidence = rankingResults.reduce(
    (highest, ranking) => Math.max(
      highest,
      ranking.factor_scores.semantic,
    ),
    0,
  );

  const needsClarification =
    categoryIsUnclear &&
    semanticConfidence < CLARIFICATION_CONFIDENCE_THRESHOLD;

  let semanticInferredCategorySlug = null;

  if (categoryIsUnclear && !needsClarification) {
    const strongestSemanticResult = results.reduce(
      (strongest, result) => (
        !strongest ||
        result.factorScores.semantic > strongest.factorScores.semantic
          ? result
          : strongest
      ),
      null,
    );

    semanticInferredCategorySlug =
      strongestSemanticResult?.categorySlug || null;

    results = results
      .filter(
        (result) =>
          result.categorySlug === semanticInferredCategorySlug,
      )
      .map((result, index) => ({
        ...result,
        rank: index + 1,
      }));
  }

  if (needsClarification) {
    results = [];
  }

  return {
    requestId,
    userId,
    recommendationMethod: 'ai_v2',

    parsedRequest: {
      categorySlug,
      categoryMethod,
      semanticInferredCategorySlug,
      preferredDate,
      preferredTime,
      urgency: body.urgency,
      budgetMinMinor:
        body.budgetMinMinor ?? null,
      budgetMaxMinor:
        body.budgetMaxMinor ?? null,
    },

    needsClarification,
    message: needsClarification
      ? 'I found no confident semantic match. Please add one more detail.'
      : 'Suitable services were found.',
    clarificationQuestion: needsClarification
      ? CLARIFICATION_QUESTION
      : null,
    suggestedQueries: needsClarification
      ? CLARIFICATION_SUGGESTIONS
      : [],
    semanticConfidence,

    results,

    pagination: {
      page: 1,
      limit: body.k,
      total: results.length,
      totalPages: results.length > 0 ? 1 : 0,
    },
  };
}

module.exports = {
  recommend,
};
