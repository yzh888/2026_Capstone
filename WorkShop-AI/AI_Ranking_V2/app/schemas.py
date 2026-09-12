"""Validated Personnel 1/Personnel 2 integration models."""

from datetime import date as Date
from datetime import time as Time
from math import isclose
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    FiniteFloat,
    field_validator,
    model_validator,
)


Score = Annotated[FiniteFloat, Field(ge=0, le=1)]
NonNegative = Annotated[FiniteFloat, Field(ge=0)]
NonEmptyString = Annotated[str, Field(min_length=1)]
PreferredTime = Annotated[
    str,
    Field(
        min_length=1,
        pattern=r"^\d{2}:\d{2}(?:-\d{2}:\d{2})?$",
    ),
]


class Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, frozen=True
    )


class JobRequest(Model):
    # Optional only to keep V1 callers valid. New integration messages should
    # always provide this upstream correlation identifier.
    request_id: NonEmptyString | None = Field(
        default=None,
        description="Optional upstream correlation identifier.",
        examples=["REQ-2026-00042"],
    )
    category: NonEmptyString = Field(
        description="Canonical service category identified by Personnel 1.",
        examples=["plumbing"],
    )
    latitude: Annotated[FiniteFloat, Field(ge=-90, le=90)] = Field(
        description="Requested service latitude in decimal degrees.",
        examples=[-33.8688],
    )
    longitude: Annotated[FiniteFloat, Field(ge=-180, le=180)] = Field(
        description="Requested service longitude in decimal degrees.",
        examples=[151.2093],
    )
    budget_min: NonNegative | None = Field(
        default=None,
        description="Optional lower budget preference in the shared currency.",
        examples=[100.0],
    )
    budget_max: NonNegative | None = Field(
        default=None,
        description="Optional upper budget preference in the shared currency.",
        examples=[250.0],
    )
    preferred_date: Date | None = Field(
        default=None,
        description="Optional preferred local service date in ISO YYYY-MM-DD form.",
        examples=["2026-09-12"],
    )
    preferred_time: PreferredTime | None = Field(
        default=None,
        description="Optional local point time HH:MM or range HH:MM-HH:MM.",
        examples=["09:00-12:00"],
    )
    urgency: Literal["low", "normal", "high"] = Field(
        default="normal",
        description="Structured urgency label supplied by Personnel 1.",
        examples=["normal"],
    )

    @field_validator("preferred_time")
    @classmethod
    def check_preferred_time(cls, value: str | None) -> str | None:
        if value is None:
            return value
        start_text, separator, end_text = value.partition("-")
        try:
            start = Time.fromisoformat(start_text)
            end = Time.fromisoformat(end_text) if separator else None
        except ValueError as exc:
            raise ValueError(
                "preferred_time must use HH:MM or HH:MM-HH:MM"
            ) from exc
        if end is not None and start >= end:
            raise ValueError(
                "preferred_time range start must be earlier than end"
            )
        return value

    @model_validator(mode="after")
    def check_budget_range(self) -> "JobRequest":
        if (
            self.budget_min is not None
            and self.budget_max is not None
            and self.budget_min > self.budget_max
        ):
            raise ValueError("budget_min must not exceed budget_max")
        return self


class AvailabilitySlot(Model):
    """A same-day provider availability interval using local service time."""

    date: Date = Field(
        description="Local calendar date for this slot.",
        examples=["2026-09-12"],
    )
    start_time: Time = Field(
        description="Inclusive local slot start without a UTC offset.",
        examples=["09:00"],
    )
    end_time: Time = Field(
        description="Exclusive local slot end without a UTC offset.",
        examples=["14:00"],
    )

    @model_validator(mode="after")
    def check_time_range(self) -> "AvailabilitySlot":
        if self.start_time.tzinfo is not None or self.end_time.tzinfo is not None:
            raise ValueError("availability times must be local times without offsets")
        if self.start_time >= self.end_time:
            raise ValueError("start_time must be earlier than end_time")
        return self


class Provider(Model):
    """Validated V1 provider data used by the ranking engine."""

    provider_id: NonEmptyString = Field(
        description="Stable provider identifier; unique within one ranking request.",
        examples=["P001"],
    )
    name: NonEmptyString = Field(
        description="Provider display name.", examples=["Harbour Pipeworks"]
    )
    category: NonEmptyString = Field(
        description="Canonical provider service category.", examples=["plumbing"]
    )
    latitude: Annotated[FiniteFloat, Field(ge=-90, le=90)] = Field(
        description="Provider latitude in decimal degrees.", examples=[-33.8688]
    )
    longitude: Annotated[FiniteFloat, Field(ge=-180, le=180)] = Field(
        description="Provider longitude in decimal degrees.", examples=[151.2093]
    )
    service_radius_km: NonNegative = Field(
        description="Maximum straight-line service distance in kilometres.",
        examples=[25.0],
    )
    price_min: NonNegative = Field(
        description="Minimum indicative price in the request's shared currency.",
        examples=[120.0],
    )
    price_max: NonNegative = Field(
        description="Maximum indicative price; must be at least price_min.",
        examples=[280.0],
    )
    rating: Annotated[FiniteFloat, Field(ge=0, le=5)] = Field(
        description="Provider rating on a zero-to-five scale.", examples=[4.8]
    )
    available: bool = Field(
        description="Coarse availability gate and legacy fallback.", examples=[True]
    )
    # None means the legacy Boolean is the only availability information.
    # An empty sequence means structured availability was supplied but has no slots.
    available_slots: tuple[AvailabilitySlot, ...] | None = Field(
        default=None,
        description=(
            "Structured local availability. Null uses the Boolean fallback; "
            "an empty array means no available slots."
        ),
    )
    verified: bool = Field(
        description="Whether the provider passed platform verification.",
        examples=[True],
    )
    experience_years: NonNegative = Field(
        description="Provider experience in years.", examples=[12.0]
    )
    # Required upstream feature from Personnel 1; never computed here.
    semantic_score: Score = Field(
        description=(
            "Request-specific semantic relevance supplied by Personnel 1; "
            "Personnel 2 does not calculate it."
        ),
        examples=[0.94],
    )

    @model_validator(mode="after")
    def check_price_range(self) -> "Provider":
        if self.price_min > self.price_max:
            raise ValueError("price_min must not exceed price_max")
        return self


class ProviderCandidate(Provider):
    """Explicit Personnel 1 input type, compatible with the V1 ranker."""


class FactorScores(Model):
    semantic: Score = Field(description="Normalized upstream semantic factor.")
    location: Score = Field(description="Normalized geographic proximity factor.")
    availability: Score = Field(description="Normalized slot or Boolean availability factor.")
    rating: Score = Field(description="Normalized provider-rating factor.")
    price: Score = Field(description="Normalized V2 price-fit factor.")
    experience: Score = Field(description="Normalized experience factor.")
    verification: Score = Field(description="Normalized verification factor.")


class Recommendation(Model):
    """Backward-compatible V1 ranking response."""

    provider_id: NonEmptyString = Field(description="Selected provider identifier.")
    name: NonEmptyString = Field(description="Selected provider display name.")
    rank: Annotated[int, Field(ge=1)] = Field(
        description="Personnel 2 final rank, starting at one."
    )
    final_score: Score = Field(
        description="Personnel 2 weighted final score in [0, 1]."
    )
    factor_scores: FactorScores = Field(
        description="Normalized factor breakdown used for the final score."
    )


class RankingResult(Recommendation):
    """V2 response owned and populated only by Personnel 2."""

    distance_km: NonNegative = Field(
        description="Haversine distance from the job in kilometres."
    )
    location_score: Score = Field(
        description="Explicit copy of factor_scores.location."
    )
    ranking_reasons: Annotated[tuple[NonEmptyString, ...], Field(min_length=1)] = Field(
        description="Factual rule-based explanations generated by Personnel 2."
    )

    @model_validator(mode="after")
    def check_location_score(self) -> "RankingResult":
        if not isclose(
            self.location_score,
            self.factor_scores.location,
            rel_tol=0.0,
            abs_tol=1e-12,
        ):
            raise ValueError("location_score must match factor_scores.location")
        return self


class RankProvidersRequest(Model):
    """Internal request from Personnel 1 to Personnel 2's ranking endpoint."""

    job_request: JobRequest = Field(
        description="Structured request produced by Personnel 1."
    )
    provider_candidates: tuple[ProviderCandidate, ...] = Field(
        description=(
            "Candidate providers with request-specific semantic scores. "
            "An empty array is valid."
        )
    )
    k: Annotated[int, Field(gt=0, strict=True)] = Field(
        default=5,
        description="Maximum number of final recommendations to return.",
        examples=[3],
    )
    require_availability: bool = Field(
        default=True,
        description="Filter candidates whose availability match score is zero.",
        examples=[True],
    )

    @model_validator(mode="after")
    def check_provider_ids(self) -> "RankProvidersRequest":
        provider_ids = [
            provider.provider_id for provider in self.provider_candidates
        ]
        if len(provider_ids) != len(set(provider_ids)):
            raise ValueError("provider_id values must be unique")
        return self
