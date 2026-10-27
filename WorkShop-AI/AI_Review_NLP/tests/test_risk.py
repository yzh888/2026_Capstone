from uuid import uuid4

from ai_review_nlp.contract import ReviewAnalysisRequest
from ai_review_nlp.models import NLPResult
from ai_review_nlp.risk import calculate_fake_risk


def request(**overrides: object) -> ReviewAnalysisRequest:
    data: dict[str, object] = {
        "contractVersion": "1.0",
        "reviewId": str(uuid4()),
        "reviewText": "The provider explained the repair clearly and arrived on time.",
        "ratings": {
            "overall": 5,
            "serviceQuality": 5,
            "communication": 5,
            "priceSatisfaction": 4,
            "punctuality": 5,
        },
        "signals": {
            "minutesAfterBookingCompletion": None,
            "reviewerPreviousReviewCount": 3,
            "providerReviewsLast24Hours": 2,
        },
    }
    data.update(overrides)
    return ReviewAnalysisRequest.model_validate(data)


def nlp(sentiment: str = "positive", score: float = 0.9) -> NLPResult:
    return NLPResult(
        sentiment=sentiment,
        sentimentScore=score,
        complaints=[],
        strengths=["communication"],
        modelVersion="test-nlp-v1",
    )


def test_consistent_detailed_review_has_zero_baseline_risk() -> None:
    result = calculate_fake_risk(request(), nlp())
    assert result.score == 0
    assert result.reasons == ()


def test_combines_independent_risk_signals_without_exceeding_one() -> None:
    suspicious = request(
        reviewText="BEST EVER FIVE STARS",
        ratings={
            "overall": 5,
            "serviceQuality": 1,
            "communication": 1,
            "priceSatisfaction": 1,
            "punctuality": 1,
        },
        signals={
            "minutesAfterBookingCompletion": 0.5,
            "reviewerPreviousReviewCount": 0,
            "providerReviewsLast24Hours": 20,
        },
    )
    result = calculate_fake_risk(suspicious, nlp("negative", 0.95))
    assert 0.9 <= result.score <= 1
    assert len(result.reasons) >= 5


def test_rating_sentiment_conflict_uses_classification_confidence() -> None:
    result = calculate_fake_risk(request(), nlp("negative", 0.8))
    assert result.score == 0.24
    assert result.reasons == ("High rating conflicts with negative review sentiment.",)
