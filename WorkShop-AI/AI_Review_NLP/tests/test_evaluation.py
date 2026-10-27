import pytest

from ai_review_nlp import ReviewNLPAnalyzer
from ai_review_nlp.evaluation import EvaluationCase, evaluate


class ExactBackend:
    backend_name = "exact-test"

    async def analyze(self, review_text: str):
        if review_text == "good":
            return {
                "sentiment": "positive",
                "sentimentScore": 0.9,
                "complaints": [],
                "strengths": ["service quality"],
                "modelVersion": "exact-v1",
            }
        return {
            "sentiment": "negative",
            "sentimentScore": 0.8,
            "complaints": ["price"],
            "strengths": [],
            "modelVersion": "exact-v1",
        }


@pytest.mark.asyncio
async def test_evaluation_metrics_are_repeatable() -> None:
    cases = [
        EvaluationCase(id="1", text="good", sentiment="positive", strengths=["service quality"]),
        EvaluationCase(id="2", text="bad", sentiment="negative", complaints=["price"]),
    ]
    report = await evaluate(ReviewNLPAnalyzer(ExactBackend()), cases, timeout_seconds=1)
    assert report.sentiment_accuracy == 1
    assert report.aspect_precision == 1
    assert report.aspect_recall == 1
    assert report.aspect_f1 == 1
