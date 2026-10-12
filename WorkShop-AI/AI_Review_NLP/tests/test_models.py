import pytest
from pydantic import ValidationError

from ai_review_nlp.models import NLPResult


def test_contract_serialization_uses_camel_case() -> None:
    result = NLPResult(
        sentiment="positive",
        sentimentScore=0.91,
        complaints=[],
        strengths=["communication"],
        modelVersion="test-model-v1",
    )

    assert result.to_contract_dict() == {
        "sentiment": "positive",
        "sentimentScore": 0.91,
        "complaints": [],
        "strengths": ["communication"],
        "modelVersion": "test-model-v1",
    }


@pytest.mark.parametrize("score", [-0.01, 1.01, float("nan")])
def test_rejects_invalid_confidence(score: float) -> None:
    with pytest.raises(ValidationError):
        NLPResult(
            sentiment="positive",
            sentimentScore=score,
            complaints=[],
            strengths=[],
            modelVersion="test-model-v1",
        )


def test_rejects_duplicate_labels() -> None:
    with pytest.raises(ValidationError, match="labels must be unique"):
        NLPResult(
            sentiment="negative",
            sentimentScore=0.8,
            complaints=["Price", "price"],
            strengths=[],
            modelVersion="test-model-v1",
        )

