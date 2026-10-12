"""Backend Contract 1.0 request and response models."""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat

from .models import NLPResult, Sentiment


UnitScore = Annotated[FiniteFloat, Field(ge=0, le=1)]
Rating = Annotated[FiniteFloat, Field(ge=1, le=5)]
NonNegativeInt = Annotated[int, Field(ge=0)]
Reason = Annotated[str, Field(min_length=1, max_length=300)]


class ContractModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        str_strip_whitespace=True,
    )


class ReviewRatings(ContractModel):
    overall: Rating
    service_quality: Rating = Field(alias="serviceQuality")
    communication: Rating
    price_satisfaction: Rating = Field(alias="priceSatisfaction")
    punctuality: Rating


class ReviewSignals(ContractModel):
    minutes_after_booking_completion: Annotated[FiniteFloat, Field(ge=0)] | None = Field(
        alias="minutesAfterBookingCompletion"
    )
    reviewer_previous_review_count: NonNegativeInt = Field(alias="reviewerPreviousReviewCount")
    provider_reviews_last_24_hours: NonNegativeInt = Field(alias="providerReviewsLast24Hours")


class ReviewAnalysisRequest(ContractModel):
    contract_version: Literal["1.0"] = Field(alias="contractVersion")
    review_id: UUID = Field(alias="reviewId")
    review_text: Annotated[str, Field(min_length=1, max_length=10_000)] = Field(alias="reviewText")
    ratings: ReviewRatings
    signals: ReviewSignals


class ReviewAnalysisResponse(ContractModel):
    contract_version: Literal["1.0"] = Field(alias="contractVersion")
    review_id: UUID = Field(alias="reviewId")
    sentiment: Sentiment
    sentiment_score: UnitScore = Field(alias="sentimentScore")
    complaints: tuple[Annotated[str, Field(min_length=1, max_length=100)], ...] = Field(max_length=20)
    strengths: tuple[Annotated[str, Field(min_length=1, max_length=100)], ...] = Field(max_length=20)
    fake_risk_score: UnitScore = Field(alias="fakeRiskScore")
    suspicious: bool
    suspicious_reasons: tuple[Reason, ...] = Field(alias="suspiciousReasons", max_length=20)
    model_version: Annotated[str, Field(min_length=1, max_length=100)] = Field(alias="modelVersion")

    @classmethod
    def combine(
        cls,
        request: ReviewAnalysisRequest,
        nlp: NLPResult,
        risk: "FakeRiskResult",
        *,
        threshold: float,
    ) -> "ReviewAnalysisResponse":
        from .risk import FakeRiskResult

        if not isinstance(risk, FakeRiskResult):
            raise TypeError("risk must be a FakeRiskResult")
        return cls(
            contractVersion=request.contract_version,
            reviewId=request.review_id,
            sentiment=nlp.sentiment,
            sentimentScore=nlp.sentiment_score,
            complaints=nlp.complaints,
            strengths=nlp.strengths,
            fakeRiskScore=risk.score,
            suspicious=risk.score >= threshold,
            suspiciousReasons=risk.reasons,
            modelVersion=f"{nlp.model_version}+{risk.model_version}",
        )

