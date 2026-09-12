"""Public interface for recommendation interaction logging."""

from app.interactions.models import EventType, RecommendationEvent
from app.interactions.repository import (
    DuplicateEventError,
    InMemoryEventRepository,
    JsonLinesEventRepository,
    RecommendationEventRepository,
)
from app.interactions.service import log_recommendation_event

__all__ = [
    "DuplicateEventError",
    "EventType",
    "InMemoryEventRepository",
    "JsonLinesEventRepository",
    "RecommendationEvent",
    "RecommendationEventRepository",
    "log_recommendation_event",
]
