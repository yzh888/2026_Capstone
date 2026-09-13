"""Pydantic event models for future recommendation learning and evaluation."""

from enum import Enum
from typing import Annotated

from pydantic import AwareDatetime, Field

from app.schemas import FactorScores, Model, NonEmptyString, NonNegative, Score


class EventType(str, Enum):
    """Supported stages in the recommendation interaction funnel."""

    RECOMMENDATION_IMPRESSION = "recommendation_impression"
    PROFILE_CLICK = "profile_click"
    FAVORITE = "favorite"
    MESSAGE = "message"
    QUOTE_REQUEST = "quote_request"
    BOOKING = "booking"


class RecommendationEvent(Model):
    """One immutable provider-level event attributed to a ranked impression."""

    schema_version: Annotated[str, Field(pattern=r"^\d+\.\d+$")] = Field(
        default="1.0",
        description="Event contract version for future migrations.",
        examples=["1.0"],
    )
    event_id: NonEmptyString = Field(
        description="Globally unique idempotency identifier for this event.",
        examples=["7a2e0b95-b6eb-49ba-83f7-52e69c352bc2"],
    )
    request_id: NonEmptyString = Field(
        description="Recommendation request that produced the displayed provider.",
        examples=["REQ-2026-00042"],
    )
    user_id: NonEmptyString | None = Field(
        default=None,
        description="Optional pseudonymous user identifier; omit when unavailable.",
        examples=["user_8f15a2"],
    )
    provider_id: NonEmptyString = Field(
        description="Provider associated with this impression or interaction.",
        examples=["P001"],
    )
    displayed_rank: Annotated[int, Field(ge=1, strict=True)] = Field(
        description="Provider rank in the originating recommendation response.",
        examples=[1],
    )
    final_score: Score = Field(
        description="Personnel 2 final score at the time of ranking.",
        examples=[0.91],
    )
    event_type: EventType = Field(
        description="Observed recommendation-funnel event.",
        examples=[EventType.PROFILE_CLICK.value],
    )
    timestamp: AwareDatetime = Field(
        description="Timezone-aware ISO 8601 event time, stored in UTC by default.",
        examples=["2026-09-08T10:15:30Z"],
    )
    ranking_version: NonEmptyString = Field(
        default="recommendation-v2",
        description="Ranking policy that produced the displayed score and rank.",
        examples=["recommendation-v2"],
    )
    factor_scores: FactorScores | None = Field(
        default=None,
        description=(
            "Optional ranking-time feature snapshot. Strongly recommended for "
            "impressions so later training does not use changed provider data."
        ),
    )
    distance_km: NonNegative | None = Field(
        default=None,
        description="Optional ranking-time Haversine distance in kilometres.",
        examples=[2.4],
    )
