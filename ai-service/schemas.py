from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )


class RankingJobRequest(StrictModel):
    request_id: str | None = None
    category: str = Field(min_length=1)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    budget_min: float | None = Field(default=None, ge=0)
    budget_max: float | None = Field(default=None, ge=0)
    preferred_date: str | None = None
    preferred_time: str | None = None
    urgency: Literal["low", "normal", "high"] = "normal"


class AvailabilitySlot(StrictModel):
    date: str
    start_time: str
    end_time: str


class SemanticProviderCandidate(StrictModel):
    provider_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    category: str = Field(min_length=1)

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    service_radius_km: float = Field(ge=0)

    price_min: float = Field(ge=0)
    price_max: float = Field(ge=0)

    rating: float = Field(ge=0, le=5)
    available: bool
    available_slots: list[AvailabilitySlot] | None = None
    verified: bool
    experience_years: float = Field(ge=0)

    # to develop embedding , won.t send to Ranking V2
    semantic_text: str = Field(min_length=1)


class IntegratedRecommendationRequest(StrictModel):
    text: str = Field(min_length=1)
    job_request: RankingJobRequest
    provider_candidates: list[SemanticProviderCandidate]
    k: int = Field(default=3, gt=0, le=40)
    require_availability: bool = True


class FactorScores(StrictModel):
    semantic: float
    location: float
    availability: float
    rating: float
    price: float
    experience: float
    verification: float


class RankingResult(StrictModel):
    provider_id: str
    name: str
    rank: int
    final_score: float
    factor_scores: FactorScores
    distance_km: float
    location_score: float
    ranking_reasons: list[str]