"""Transparent comparison rankers for offline evaluation only."""

from collections.abc import Iterable

from app.recommendation import recommend_v2
from app.recommendation.candidate_filter import (
    filter_candidates,
    haversine_distance_km,
)
from app.recommendation.scoring import location_score, rating_score
from app.schemas import JobRequest, Provider


def _eligible(
    job: JobRequest,
    providers: Iterable[Provider],
    require_availability: bool,
) -> list[Provider]:
    return filter_candidates(
        job, providers, require_availability=require_availability
    )


def semantic_only(
    job: JobRequest,
    providers: Iterable[Provider],
    k: int,
    require_availability: bool = True,
) -> list[str]:
    candidates = _eligible(job, providers, require_availability)
    candidates.sort(key=lambda provider: (-provider.semantic_score, provider.provider_id))
    return [provider.provider_id for provider in candidates[:k]]


def rating_only(
    job: JobRequest,
    providers: Iterable[Provider],
    k: int,
    require_availability: bool = True,
) -> list[str]:
    candidates = _eligible(job, providers, require_availability)
    candidates.sort(key=lambda provider: (-provider.rating, provider.provider_id))
    return [provider.provider_id for provider in candidates[:k]]


def distance_only(
    job: JobRequest,
    providers: Iterable[Provider],
    k: int,
    require_availability: bool = True,
) -> list[str]:
    candidates = _eligible(job, providers, require_availability)
    candidates.sort(
        key=lambda provider: (
            haversine_distance_km(
                job.latitude,
                job.longitude,
                provider.latitude,
                provider.longitude,
            ),
            provider.provider_id,
        )
    )
    return [provider.provider_id for provider in candidates[:k]]


def simple_hybrid(
    job: JobRequest,
    providers: Iterable[Provider],
    k: int,
    require_availability: bool = True,
) -> list[str]:
    """Early prototype: semantic 60%, rating 25%, and location 15%."""
    candidates = _eligible(job, providers, require_availability)

    def score(provider: Provider) -> float:
        distance = haversine_distance_km(
            job.latitude,
            job.longitude,
            provider.latitude,
            provider.longitude,
        )
        return (
            0.60 * provider.semantic_score
            + 0.25 * rating_score(provider.rating)
            + 0.15 * location_score(distance, provider.service_radius_km)
        )

    candidates.sort(key=lambda provider: (-score(provider), provider.provider_id))
    return [provider.provider_id for provider in candidates[:k]]


def current_personnel2_hybrid(
    job: JobRequest,
    providers: Iterable[Provider],
    k: int,
    require_availability: bool = True,
) -> list[str]:
    """Call the production V2 engine; do not reproduce its scoring here."""
    return [
        result.provider_id
        for result in recommend_v2(
            job,
            providers,
            k=k,
            require_availability=require_availability,
        )
    ]


RANKERS = {
    "semantic_only": semantic_only,
    "rating_only": rating_only,
    "distance_only": distance_only,
    "simple_hybrid": simple_hybrid,
    "current_personnel2_hybrid": current_personnel2_hybrid,
}
