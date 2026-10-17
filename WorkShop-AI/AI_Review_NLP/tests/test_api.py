import asyncio
from uuid import uuid4

import httpx
import pytest

from ai_review_nlp.api import create_app
from ai_review_nlp.errors import NLPConfigurationError
from ai_review_nlp.models import NLPResult
from ai_review_nlp.openai_backend import OpenAIBackendError


def payload(**overrides: object) -> dict[str, object]:
    data: dict[str, object] = {
        "contractVersion": "1.0",
        "reviewId": str(uuid4()),
        "reviewText": "The provider arrived on time and explained the work clearly.",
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
    return data


async def post(app, path: str, *, json: dict[str, object]) -> httpx.Response:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        return await client.post(path, json=json)


@pytest.mark.asyncio
async def test_analyze_returns_exact_backend_contract() -> None:
    body = payload()
    response = await post(create_app(), "/analyze", json=body)

    assert response.status_code == 200
    result = response.json()
    assert set(result) == {
        "contractVersion",
        "reviewId",
        "sentiment",
        "sentimentScore",
        "complaints",
        "strengths",
        "fakeRiskScore",
        "suspicious",
        "suspiciousReasons",
        "modelVersion",
    }
    assert result["reviewId"] == body["reviewId"]
    assert result["contractVersion"] == "1.0"
    assert result["sentiment"] == "positive"
    assert result["fakeRiskScore"] == 0
    assert result["suspicious"] is False


@pytest.mark.asyncio
async def test_unknown_request_field_is_rejected() -> None:
    response = await post(create_app(), "/analyze", json=payload(customerEmail="private@example.test"))
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_unsupported_contract_version_is_rejected() -> None:
    response = await post(create_app(), "/analyze", json=payload(contractVersion="2.0"))
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_timeout_is_reported_as_504() -> None:
    async def timeout_analyzer(_text: str, *, timeout_seconds: float) -> NLPResult:
        del timeout_seconds
        raise TimeoutError

    response = await post(create_app(analyzer=timeout_analyzer), "/analyze", json=payload())
    assert response.status_code == 504
    assert response.json()["detail"]["code"] == "NLP_TIMEOUT"


@pytest.mark.asyncio
async def test_cancellation_is_not_converted_to_http_error() -> None:
    async def cancelled_analyzer(_text: str, *, timeout_seconds: float) -> NLPResult:
        del timeout_seconds
        raise asyncio.CancelledError

    app = create_app(analyzer=cancelled_analyzer)
    with pytest.raises(asyncio.CancelledError):
        await post(app, "/analyze", json=payload())


@pytest.mark.asyncio
async def test_health_endpoint() -> None:
    app = create_app()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "contractVersion": "1.0",
        "backend": "lexicon",
    }


@pytest.mark.asyncio
async def test_provider_failure_is_reported_without_leaking_details() -> None:
    async def failed_analyzer(_text: str, *, timeout_seconds: float) -> NLPResult:
        del timeout_seconds
        raise OpenAIBackendError("secret provider diagnostic")

    response = await post(create_app(analyzer=failed_analyzer), "/analyze", json=payload())
    assert response.status_code == 502
    assert response.json()["detail"] == {
        "code": "NLP_PROVIDER_ERROR",
        "message": "The configured NLP provider failed.",
    }
    assert "secret" not in response.text


@pytest.mark.asyncio
async def test_configuration_failure_is_reported_as_unavailable() -> None:
    async def failed_analyzer(_text: str, *, timeout_seconds: float) -> NLPResult:
        del timeout_seconds
        raise NLPConfigurationError("missing secret")

    response = await post(create_app(analyzer=failed_analyzer), "/analyze", json=payload())
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "NLP_NOT_CONFIGURED"
    assert "secret" not in response.text
