"""Transparent Fake Review Detection V1 baseline.

The score is a screening signal, not proof that a review is fraudulent. It uses
only facts available in Backend Contract 1.0 and returns bounded reasons that
can be audited by the team.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from math import fsum

from .contract import ReviewAnalysisRequest
from .models import NLPResult


RISK_MODEL_VERSION = "fake-risk-v1"
_TOKEN = re.compile(r"[a-z]+(?:'[a-z]+)?", re.IGNORECASE)
_PROMOTIONAL_PHRASES = (
    "best ever",
    "highly recommended",
    "five stars",
    "5 stars",
    "guaranteed",
    "must try",
)


@dataclass(frozen=True, slots=True)
class FakeRiskResult:
    score: float
    reasons: tuple[str, ...]
    model_version: str = RISK_MODEL_VERSION


def _rating_sentiment_risk(overall: float, sentiment: str, confidence: float) -> tuple[float, str | None]:
    if overall >= 4 and sentiment == "negative":
        return 0.30 * confidence, "High rating conflicts with negative review sentiment."
    if overall <= 2 and sentiment == "positive":
        return 0.30 * confidence, "Low rating conflicts with positive review sentiment."
    return 0.0, None


def _rating_consistency_risk(request: ReviewAnalysisRequest) -> tuple[float, str | None]:
    values = (
        request.ratings.service_quality,
        request.ratings.communication,
        request.ratings.price_satisfaction,
        request.ratings.punctuality,
    )
    mean = fsum(values) / len(values)
    if abs(request.ratings.overall - mean) >= 2.5:
        return 0.12, "Overall rating differs substantially from the detailed ratings."
    return 0.0, None


def _text_risks(text: str) -> list[tuple[float, str]]:
    normalized = " ".join(text.casefold().split())
    tokens = _TOKEN.findall(normalized)
    risks: list[tuple[float, str]] = []
    if len(tokens) < 4:
        risks.append((0.12, "Review text is too short to provide much supporting detail."))
    elif len(tokens) >= 8:
        unique_ratio = len(set(tokens)) / len(tokens)
        if unique_ratio < 0.45:
            risks.append((0.12, "Review text contains unusually repetitive wording."))
    if sum(phrase in normalized for phrase in _PROMOTIONAL_PHRASES) >= 2:
        risks.append((0.10, "Review contains several generic promotional phrases."))
    return risks


def calculate_fake_risk(request: ReviewAnalysisRequest, nlp: NLPResult) -> FakeRiskResult:
    """Return a deterministic risk score in [0, 1] and factual reasons."""
    contributions: list[tuple[float, str]] = []

    conflict_score, conflict_reason = _rating_sentiment_risk(
        request.ratings.overall, nlp.sentiment, nlp.sentiment_score
    )
    if conflict_reason:
        contributions.append((conflict_score, conflict_reason))

    consistency_score, consistency_reason = _rating_consistency_risk(request)
    if consistency_reason:
        contributions.append((consistency_score, consistency_reason))

    signals = request.signals
    if signals.reviewer_previous_review_count == 0:
        contributions.append((0.08, "Reviewer has no earlier reviews in the available history."))
    if signals.provider_reviews_last_24_hours >= 10:
        contributions.append((0.22, "Provider received an unusually high number of reviews in 24 hours."))
    elif signals.provider_reviews_last_24_hours >= 6:
        contributions.append((0.10, "Provider received several reviews in a 24-hour period."))
    if (
        signals.minutes_after_booking_completion is not None
        and signals.minutes_after_booking_completion < 2
    ):
        contributions.append((0.16, "Review was submitted very soon after booking completion."))

    contributions.extend(_text_risks(request.review_text))
    score = round(min(1.0, fsum(value for value, _ in contributions)), 4)
    return FakeRiskResult(score=score, reasons=tuple(reason for _, reason in contributions))

