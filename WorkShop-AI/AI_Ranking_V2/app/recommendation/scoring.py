"""Pure feature scoring functions; numeric inputs come from validated models."""

from app.recommendation.availability import availability_match_score
from app.recommendation.candidate_filter import haversine_distance_km
from app.recommendation.config import EXPERIENCE_FULL_SCORE_YEARS
from app.schemas import FactorScores, JobRequest, Provider


def _unit_interval(value: float) -> float:
    return max(0.0, min(1.0, value))


def semantic_score(upstream_score: float) -> float:
    """Pass through Personnel 1's already normalized semantic score."""
    return _unit_interval(upstream_score)


def location_score(distance_km: float, service_radius_km: float) -> float:
    """Linear decay from 1 at the provider to 0 at its service-radius edge."""
    if service_radius_km == 0:
        return 1.0 if distance_km == 0 else 0.0
    return _unit_interval(1.0 - distance_km / service_radius_km)


def availability_score(available: bool) -> float:
    return float(available)


def rating_score(rating: float) -> float:
    """Ratings use a 0-5 scale."""
    return _unit_interval(rating / 5.0)


def price_score(
    price_min: float,
    price_max: float,
    budget_min: float | None,
    budget_max: float | None,
) -> float:
    """Score interval overlap as 1; otherwise penalize the nearest price gap.

    Missing budget bounds are open. With no budget, every provider scores 1.
    A gap is divided by max(budget_max or budget_min, 1 monetary unit).
    """
    gap = 0.0
    if budget_max is not None and price_min > budget_max:
        gap = price_min - budget_max
    elif budget_min is not None and price_max < budget_min:
        gap = budget_min - price_max
    reference = budget_max if budget_max is not None else budget_min
    scale = max(reference if reference is not None else 1.0, 1.0)
    return _unit_interval(1.0 - gap / scale)


def price_score_v2(
    price_min: float,
    price_max: float,
    budget_min: float | None,
    budget_max: float | None,
) -> float:
    """Score range coverage and midpoint closeness, penalizing over-budget gaps.

    With two bounds, score = (0.6 * overlap + 0.4 * closeness) * above_penalty.
    See README.md for definitions. One-sided and absent budgets use explicit
    simpler rules because they do not define a finite target interval.
    """
    if budget_min is None and budget_max is None:
        return 1.0
    if budget_max is None:
        if budget_min == 0:
            return 1.0
        return _unit_interval(price_max / budget_min)

    lower = budget_min if budget_min is not None else 0.0
    upper = budget_max
    provider_width = price_max - price_min
    budget_width = upper - lower
    intersection = max(0.0, min(price_max, upper) - max(price_min, lower))

    if provider_width == 0:
        overlap = float(lower <= price_min <= upper)
    elif budget_width == 0:
        overlap = float(price_min <= lower <= price_max)
    else:
        overlap = intersection / min(provider_width, budget_width)

    provider_midpoint = (price_min + price_max) / 2
    budget_midpoint = (lower + upper) / 2
    closeness_scale = max(budget_width, budget_midpoint, 1.0)
    closeness = _unit_interval(
        1.0 - abs(provider_midpoint - budget_midpoint) / closeness_scale
    )
    above_gap = max(0.0, price_min - upper)
    above_penalty = 1.0 - _unit_interval(above_gap / max(upper, 1.0))
    return _unit_interval((0.6 * overlap + 0.4 * closeness) * above_penalty)


def experience_score(experience_years: float) -> float:
    """Ten years or more receives full credit in this baseline."""
    return _unit_interval(experience_years / EXPERIENCE_FULL_SCORE_YEARS)


def verification_score(verified: bool) -> float:
    return float(verified)


def calculate_factor_scores(job: JobRequest, provider: Provider) -> FactorScores:
    distance = haversine_distance_km(
        job.latitude, job.longitude, provider.latitude, provider.longitude
    )
    return FactorScores(
        semantic=semantic_score(provider.semantic_score),
        location=location_score(distance, provider.service_radius_km),
        availability=availability_score(provider.available),
        rating=rating_score(provider.rating),
        price=price_score(
            provider.price_min, provider.price_max, job.budget_min, job.budget_max
        ),
        experience=experience_score(provider.experience_years),
        verification=verification_score(provider.verified),
    )


def calculate_factor_scores_v2(
    job: JobRequest, provider: Provider
) -> FactorScores:
    """Calculate V2 factors while retaining the same seven-factor contract."""
    distance = haversine_distance_km(
        job.latitude, job.longitude, provider.latitude, provider.longitude
    )
    return FactorScores(
        semantic=semantic_score(provider.semantic_score),
        location=location_score(distance, provider.service_radius_km),
        availability=availability_match_score(job, provider),
        rating=rating_score(provider.rating),
        price=price_score_v2(
            provider.price_min, provider.price_max, job.budget_min, job.budget_max
        ),
        experience=experience_score(provider.experience_years),
        verification=verification_score(provider.verified),
    )
