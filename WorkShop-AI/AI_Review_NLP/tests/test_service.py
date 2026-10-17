import asyncio

import pytest

from ai_review_nlp import NLPResult, ReviewNLPAnalyzer, analyze
from ai_review_nlp.service import create_analyzer_from_env, reset_default_analyzer


@pytest.mark.asyncio
async def test_positive_review_extracts_strengths() -> None:
    result = await analyze(
        "The provider arrived on time, explained the repair clearly and did great work.",
        timeout_seconds=1,
    )

    assert result.sentiment == "positive"
    assert 0 <= result.sentiment_score <= 1
    assert "punctuality" in result.strengths
    assert "communication" in result.strengths
    assert "service quality" in result.strengths


@pytest.mark.asyncio
async def test_negative_review_extracts_complaints() -> None:
    result = await analyze(
        "The provider was late, rude and overcharged me. The repair was terrible.",
        timeout_seconds=1,
    )

    assert result.sentiment == "negative"
    assert {"punctuality", "professionalism", "price", "service quality"}.issubset(
        result.complaints
    )


@pytest.mark.asyncio
async def test_mixed_review_keeps_both_sides() -> None:
    result = await analyze(
        "The repair was excellent and the provider was friendly, but they arrived very late.",
        timeout_seconds=1,
    )

    assert result.sentiment == "mixed"
    assert "punctuality" in result.complaints
    assert "service quality" in result.strengths
    assert "professionalism" in result.strengths


@pytest.mark.asyncio
async def test_neutral_review() -> None:
    result = await analyze(
        "The appointment took place on Tuesday afternoon.", timeout_seconds=1
    )
    assert result.sentiment == "neutral"
    assert result.complaints == ()
    assert result.strengths == ()


@pytest.mark.asyncio
async def test_basic_chinese_review() -> None:
    result = await analyze("师傅迟到，而且价格太贵。", timeout_seconds=1)
    assert result.sentiment == "negative"
    assert "punctuality" in result.complaints
    assert "price" in result.complaints


@pytest.mark.asyncio
@pytest.mark.parametrize("text", ["", "   "])
async def test_empty_review_is_rejected(text: str) -> None:
    with pytest.raises(ValueError, match="must not be empty"):
        await analyze(text, timeout_seconds=1)


class SlowBackend:
    def __init__(self) -> None:
        self.cancelled = False

    async def analyze(self, _review_text: str) -> NLPResult:
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            self.cancelled = True
            raise
        raise AssertionError("unreachable")


@pytest.mark.asyncio
async def test_timeout_cancels_backend() -> None:
    backend = SlowBackend()
    analyzer = ReviewNLPAnalyzer(backend)

    with pytest.raises(TimeoutError):
        await analyzer.analyze("A valid review", timeout_seconds=0.01)
    assert backend.cancelled is True


@pytest.mark.asyncio
async def test_caller_cancellation_propagates() -> None:
    backend = SlowBackend()
    analyzer = ReviewNLPAnalyzer(backend)
    task = asyncio.create_task(
        analyzer.analyze("A valid review", timeout_seconds=5)
    )
    await asyncio.sleep(0)
    task.cancel()

    with pytest.raises(asyncio.CancelledError):
        await task
    assert backend.cancelled is True


class DictionaryBackend:
    backend_name = "dictionary-test"

    async def analyze(self, _review_text: str) -> dict[str, object]:
        return {
            "sentiment": "positive",
            "sentimentScore": 0.9,
            "complaints": [],
            "strengths": ["communication"],
            "modelVersion": "injected-model-v1",
        }


@pytest.mark.asyncio
async def test_model_backend_can_be_injected_without_contract_changes() -> None:
    analyzer = ReviewNLPAnalyzer(DictionaryBackend())
    result = await analyzer.analyze("Helpful provider", timeout_seconds=1)
    assert result.model_version == "injected-model-v1"


def test_environment_defaults_to_offline_backend(monkeypatch) -> None:
    monkeypatch.delenv("AI_REVIEW_NLP_BACKEND", raising=False)
    reset_default_analyzer()
    assert create_analyzer_from_env().backend_name == "lexicon"


def test_unknown_backend_is_rejected(monkeypatch) -> None:
    monkeypatch.setenv("AI_REVIEW_NLP_BACKEND", "unknown")
    with pytest.raises(RuntimeError, match="lexicon, openai"):
        create_analyzer_from_env()


def test_invalid_redaction_setting_is_rejected(monkeypatch) -> None:
    monkeypatch.setenv("AI_REVIEW_NLP_BACKEND", "openai")
    monkeypatch.setenv("AI_REVIEW_REDACT_CONTACT_DETAILS", "sometimes")
    with pytest.raises(RuntimeError, match="must be true or false"):
        create_analyzer_from_env()
