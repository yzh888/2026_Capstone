const { randomUUID } = require('node:crypto');

const recommendationRepository = require(
  '../repositories/recommendation.repository'
);
const {
  requestAiRecommendations,
} = require('./ai-recommendation-client.service');
const {
  parseSearchText,
} = require('./nlp-search.service');
const { AppError } = require('../utils/app-error');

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
  const parsed = parseSearchText(body.text);

  const categorySlug =
    body.categorySlug || parsed.categorySlug;

  if (!categorySlug) {
    throw new AppError(
      400,
      'CATEGORY_REQUIRED',
      'Please specify a supported service category.',
    );
  }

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
        preferredDate,
        preferredTime,
      },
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
      category: categorySlug,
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

  const results = rankingResults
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

  return {
    requestId,
    userId,
    recommendationMethod: 'ai_v2',

    parsedRequest: {
      categorySlug,
      preferredDate,
      preferredTime,
      urgency: body.urgency,
      budgetMinMinor:
        body.budgetMinMinor ?? null,
      budgetMaxMinor:
        body.budgetMaxMinor ?? null,
    },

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