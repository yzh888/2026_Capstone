"""Application service for validated recommendation-event logging."""

from datetime import datetime, timezone
from uuid import uuid4

from app.interactions.models import EventType, RecommendationEvent
from app.interactions.repository import RecommendationEventRepository
from app.schemas import FactorScores


def log_recommendation_event(
    repository: RecommendationEventRepository,
    *,
    request_id: str,
    provider_id: str,
    displayed_rank: int,
    final_score: float,
    event_type: EventType | str,
    user_id: str | None = None,
    event_id: str | None = None,
    timestamp: datetime | None = None,
    ranking_version: str = "recommendation-v2",
    factor_scores: FactorScores | dict[str, float] | None = None,
    distance_km: float | None = None,
) -> RecommendationEvent:
    """Validate, append, and return one provider-level recommendation event."""
    event = RecommendationEvent(
        event_id=event_id or str(uuid4()),
        request_id=request_id,
        user_id=user_id,
        provider_id=provider_id,
        displayed_rank=displayed_rank,
        final_score=final_score,
        event_type=event_type,
        timestamp=timestamp or datetime.now(timezone.utc),
        ranking_version=ranking_version,
        factor_scores=factor_scores,
        distance_km=distance_km,
    )
    repository.append(event)
    return event
