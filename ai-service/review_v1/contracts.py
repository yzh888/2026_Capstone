"""Strict wire models matching the current-main Backend response validator."""

import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

MAX_SAFE_INTEGER = 2**53 - 1
# ECMAScript String.trim set used by Zod, including BOM (Python strip differs).
JS_WHITESPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
UUID_PATTERN = re.compile(
    r"^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$",
    re.IGNORECASE,
)


def bounded_text(value: str, limit: int, *, trim: bool = True) -> str:
    text = value.strip(JS_WHITESPACE) if trim else value
    # JavaScript/Zod measures UTF-16 code units, including astral characters.
    if not text.strip(JS_WHITESPACE) or len(text.encode("utf-16-le")) // 2 > limit:
        raise ValueError("Text is empty or exceeds the contract limit")
    return text


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


Rating = Annotated[StrictInt, Field(ge=1, le=5)]
Count = Annotated[StrictInt, Field(ge=0, le=MAX_SAFE_INTEGER)]
Score = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Sentiment = Literal["positive", "negative", "neutral", "mixed"]


class Ratings(StrictModel):
    overall: Rating
    serviceQuality: Rating
    communication: Rating
    priceSatisfaction: Rating
    punctuality: Rating


class Signals(StrictModel):
    # Current Backend has no reliable completion timestamp. Never infer one.
    minutesAfterBookingCompletion: None
    reviewerPreviousReviewCount: Count
    providerReviewsLast24Hours: Count


class ReviewRequest(StrictModel):
    contractVersion: Literal["1.0"]
    reviewId: str
    reviewText: str
    ratings: Ratings
    signals: Signals

    @field_validator("reviewId")
    @classmethod
    def valid_uuid(cls, value: str) -> str:
        if not UUID_PATTERN.fullmatch(value):
            raise ValueError("Invalid UUID")
        return value  # Preserve spelling/case exactly for Backend identity checks.

    @field_validator("reviewText")
    @classmethod
    def valid_review_text(cls, value: str) -> str:
        return bounded_text(value, 5000, trim=False)


class NLPResult(StrictModel):
    """Personnel 1 supplies these five fields, never risk or review identity."""

    sentiment: Sentiment
    sentimentScore: Score  # Classification confidence, not sentiment polarity.
    complaints: list[str] = Field(max_length=20)
    strengths: list[str] = Field(max_length=20)
    modelVersion: str

    @field_validator("complaints", "strengths")
    @classmethod
    def valid_labels(cls, values: list[str]) -> list[str]:
        return [bounded_text(value, 100) for value in values]

    @field_validator("modelVersion")
    @classmethod
    def valid_nlp_version(cls, value: str) -> str:
        # Leave room for the risk-rule version in the wire modelVersion.
        return bounded_text(value, 80)


class ReviewResponse(StrictModel):
    contractVersion: Literal["1.0"]
    reviewId: str
    sentiment: Sentiment
    sentimentScore: Score
    complaints: list[str] = Field(max_length=20)
    strengths: list[str] = Field(max_length=20)
    fakeRiskScore: Score
    suspicious: bool
    suspiciousReasons: list[str] = Field(max_length=20)
    modelVersion: str

    @field_validator("reviewId")
    @classmethod
    def valid_uuid(cls, value: str) -> str:
        return ReviewRequest.valid_uuid(value)

    @field_validator("complaints", "strengths")
    @classmethod
    def valid_labels(cls, values: list[str]) -> list[str]:
        return NLPResult.valid_labels(values)

    @field_validator("suspiciousReasons")
    @classmethod
    def valid_reasons(cls, values: list[str]) -> list[str]:
        return [bounded_text(value, 300) for value in values]

    @field_validator("modelVersion")
    @classmethod
    def valid_version(cls, value: str) -> str:
        return bounded_text(value, 100)
