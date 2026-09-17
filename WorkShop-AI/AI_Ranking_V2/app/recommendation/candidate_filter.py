"""Transparent eligibility rules, independent of upstream semantic retrieval."""

from collections.abc import Iterable
from math import asin, cos, radians, sin, sqrt

from app.recommendation.availability import availability_match_score
from app.schemas import JobRequest, Provider


EARTH_RADIUS_KM = 6371.0088
ALL_CATEGORIES = "__all__"


def haversine_distance_km(
    latitude_a: float,
    longitude_a: float,
    latitude_b: float,
    longitude_b: float,
) -> float:
    """Great-circle distance in kilometres for validated degree coordinates."""
    lat_a, lon_a, lat_b, lon_b = map(
        radians, (latitude_a, longitude_a, latitude_b, longitude_b)
    )
    term = (
        sin((lat_b - lat_a) / 2) ** 2
        + cos(lat_a) * cos(lat_b) * sin((lon_b - lon_a) / 2) ** 2
    )
    # Rounding at antipodal coordinates must not take asin outside its domain.
    return 2 * EARTH_RADIUS_KM * asin(sqrt(min(1.0, max(0.0, term))))


def filter_candidates(
    job: JobRequest,
    providers: Iterable[Provider],
    *,
    require_availability: bool = True,
) -> list[Provider]:
    """Keep eligible nearby providers, optionally across every category."""
    candidates = []
    requested_category = job.category.casefold()
    for provider in providers:
        if (
            requested_category != ALL_CATEGORIES
            and provider.category.casefold() != requested_category
        ):
            continue
        if require_availability and availability_match_score(job, provider) <= 0:
            continue
        distance = haversine_distance_km(
            job.latitude, job.longitude, provider.latitude, provider.longitude
        )
        if distance > provider.service_radius_km:
            continue
        candidates.append(provider)
    return candidates
