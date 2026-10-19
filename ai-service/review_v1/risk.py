"""Contract 1.0 cannot establish review-specific fraud evidence."""

from dataclasses import dataclass

from .contracts import ReviewRequest

RISK_VERSION = "review-risk-v1.1"
ADVISORY_THRESHOLD = 0.7


@dataclass(frozen=True)
class RiskAssessment:
    score: float
    suspicious: bool
    reasons: tuple[str, ...]
    volume_context: str  # Internal context only; never a wire fraud reason.


def assess_risk(request: ReviewRequest) -> RiskAssessment:
    """Separate provider volume context from evidence about this review.

    No supported input independently or jointly proves coordinated activity.
    Therefore all validated Contract 1.0 requests receive zero rule evidence.
    Zero does not certify authenticity or indicate a calibrated probability.
    """
    count = request.signals.providerReviewsLast24Hours
    context = "under_20"
    for boundary, band in ((20, "20_to_49"), (50, "50_to_99"), (100, "100_or_more")):
        if count >= boundary:
            context = band
    score = 0.0
    # Advisory threshold remains explicit and independent of Backend policy.
    return RiskAssessment(score, score >= ADVISORY_THRESHOLD, (), context)
