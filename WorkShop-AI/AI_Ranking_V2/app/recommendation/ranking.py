"""Personnel 2 owns final scores, ordering, and Top-K selection."""

from collections.abc import Iterable
from math import fsum

from app.recommendation.candidate_filter import (
    filter_candidates,
    haversine_distance_km,
)
from app.recommendation.config import DEFAULT_WEIGHTS, RankingWeights
from app.recommendation.scoring import (
    calculate_factor_scores,
    calculate_factor_scores_v2,
)
from app.schemas import (
    FactorScores,
    JobRequest,
    Provider,
    RankingResult,
    Recommendation,
)


def weighted_score(
    factors: FactorScores, weights: RankingWeights = DEFAULT_WEIGHTS
) -> float:
    score = fsum(
        value * getattr(weights, factor)
        for factor, value in factors.model_dump().items()
    )
    # Account for floating-point noise in weights that pass the sum tolerance.
    return min(1.0, max(0.0, score))


def recommend(
    job: JobRequest,
    providers: Iterable[Provider],
    *,
    k: int = 5,
    require_availability: bool = True,
    weights: RankingWeights = DEFAULT_WEIGHTS,
) -> list[Recommendation]:
    """Filter, score, sort, and return at most k uniquely identified providers.

    Ties are resolved by provider_id ascending, independent of input order.
    """
    if isinstance(k, bool) or not isinstance(k, int) or k < 1:
        raise ValueError("k must be a positive integer")

    providers = list(providers)
    ids = [provider.provider_id for provider in providers]
    if len(ids) != len(set(ids)):
        raise ValueError("provider_id values must be unique")

    candidates = filter_candidates(
        job, providers, require_availability=require_availability
    )
    scored = []
    for provider in candidates:
        factors = calculate_factor_scores(job, provider)
        scored.append((provider, factors, weighted_score(factors, weights)))
    scored.sort(key=lambda item: (-item[2], item[0].provider_id))

    return [
        Recommendation(
            provider_id=provider.provider_id,
            name=provider.name,
            rank=rank,
            final_score=score,
            factor_scores=factors,
        )
        for rank, (provider, factors, score) in enumerate(scored[:k], start=1)
    ]


def ranking_reasons(
    job: JobRequest,
    provider: Provider,
    factors: FactorScores,
    distance_km: float,
) -> tuple[str, ...]:
    """Generate deterministic factual explanations from V2 inputs and factors."""
    reasons = []
    if factors.semantic >= 0.8:
        reasons.append("High semantic relevance")
    elif factors.semantic >= 0.6:
        reasons.append("Relevant semantic match")

    reasons.append(f"Within service area ({distance_km:.1f} km away)")

    has_time_preference = job.preferred_date is not None or job.preferred_time is not None
    if (
        has_time_preference
        and provider.available_slots is not None
        and factors.availability == 1
    ):
        reasons.append("Available at the requested time")
    elif (
        has_time_preference
        and provider.available_slots is not None
        and factors.availability > 0
    ):
        reasons.append(
            f"Partially available during the requested time ({factors.availability:.0%} overlap)"
        )
    elif has_time_preference and factors.availability == 1:
        reasons.append("Provider reports general availability")
    elif not has_time_preference and factors.availability == 1:
        reasons.append("Provider reports availability")

    if factors.price >= 0.8:
        reasons.append("Price closely fits the requested budget")
    elif factors.price >= 0.5:
        reasons.append("Price partially fits the requested budget")

    if factors.rating >= 0.9 and factors.verification == 1:
        reasons.append("Highly rated and verified provider")
    elif factors.rating >= 0.8:
        reasons.append("Highly rated provider")
    elif factors.verification == 1:
        reasons.append("Verified provider")
    return tuple(reasons)


def recommend_v2(
    job: JobRequest,
    providers: Iterable[Provider],
    *,
    k: int = 5,
    require_availability: bool = True,
    weights: RankingWeights = DEFAULT_WEIGHTS,
) -> list[RankingResult]:
    """Run V2 filtering, scoring, ordering, explanations, and final Top-K."""
    if isinstance(k, bool) or not isinstance(k, int) or k < 1:
        raise ValueError("k must be a positive integer")

    providers = list(providers)
    ids = [provider.provider_id for provider in providers]
    if len(ids) != len(set(ids)):
        raise ValueError("provider_id values must be unique")

    candidates = filter_candidates(
        job, providers, require_availability=require_availability
    )
    scored = []
    for provider in candidates:
        distance = haversine_distance_km(
            job.latitude, job.longitude, provider.latitude, provider.longitude
        )
        factors = calculate_factor_scores_v2(job, provider)
        scored.append(
            (provider, factors, distance, weighted_score(factors, weights))
        )
    scored.sort(key=lambda item: (-item[3], item[0].provider_id))

    return [
        RankingResult(
            provider_id=provider.provider_id,
            name=provider.name,
            rank=rank,
            final_score=score,
            factor_scores=factors,
            distance_km=distance,
            location_score=factors.location,
            ranking_reasons=ranking_reasons(job, provider, factors, distance),
        )
        for rank, (provider, factors, distance, score) in enumerate(
            scored[:k], start=1
        )
    ]
