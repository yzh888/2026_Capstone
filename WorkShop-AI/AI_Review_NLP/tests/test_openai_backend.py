from types import SimpleNamespace

import pytest

from ai_review_nlp.openai_backend import (
    OpenAIBackendError,
    OpenAINLPBackend,
    OpenAIReviewOutput,
)


class FakeResponses:
    def __init__(self, output):
        self.output = output
        self.kwargs = None

    async def parse(self, **kwargs):
        self.kwargs = kwargs
        return SimpleNamespace(output_parsed=self.output)


class FakeClient:
    def __init__(self, output):
        self.responses = FakeResponses(output)


@pytest.mark.asyncio
async def test_openai_backend_uses_structured_output_and_server_model_version() -> None:
    client = FakeClient(
        OpenAIReviewOutput(
            sentiment="mixed",
            sentiment_score=0.91,
            complaints=("punctuality",),
            strengths=("service quality",),
        )
    )
    backend = OpenAINLPBackend(model="test-model", client=client)

    result = await backend.analyze(
        "Great repair but late. Contact me at person@example.test or +61 400 123 456."
    )

    assert result.sentiment == "mixed"
    assert result.complaints == ("punctuality",)
    assert result.strengths == ("service quality",)
    assert result.model_version == "openai:test-model:review-nlp-v1"
    assert client.responses.kwargs["model"] == "test-model"
    assert client.responses.kwargs["text_format"] is OpenAIReviewOutput
    assert client.responses.kwargs["store"] is False
    submitted = client.responses.kwargs["input"][1]["content"]
    assert "person@example.test" not in submitted
    assert "+61 400 123 456" not in submitted
    assert "[EMAIL]" in submitted
    assert "[PHONE]" in submitted


@pytest.mark.asyncio
async def test_openai_backend_rejects_missing_structured_output() -> None:
    backend = OpenAINLPBackend(model="test-model", client=FakeClient(None))
    with pytest.raises(OpenAIBackendError, match="no structured review analysis"):
        await backend.analyze("A normal synthetic review")


@pytest.mark.asyncio
async def test_openai_backend_wraps_provider_error() -> None:
    class FailedResponses:
        async def parse(self, **_kwargs):
            raise RuntimeError("provider detail")

    client = SimpleNamespace(responses=FailedResponses())
    backend = OpenAINLPBackend(model="test-model", client=client)
    with pytest.raises(OpenAIBackendError, match="OpenAI review analysis failed"):
        await backend.analyze("A normal synthetic review")
