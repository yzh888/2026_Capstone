"""Synthetic offline cases. TestMockNLP is never imported by runtime code."""

import asyncio
from copy import deepcopy
import json
import logging
from pathlib import Path
import shutil
import subprocess
import sys
import time

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

from review_v1.app import MAX_REQUEST_BYTES, create_app
from review_v1.contracts import MAX_SAFE_INTEGER, NLPResult, ReviewRequest, ReviewResponse
from review_v1.risk import ADVISORY_THRESHOLD, RISK_VERSION, assess_risk

REVIEW_ID = "5B0A2F3E-8C1D-4E5F-9A6B-7C8D9E0F1A2B"
WIRE_FIELDS = {
    "contractVersion", "reviewId", "sentiment", "sentimentScore", "complaints",
    "strengths", "fakeRiskScore", "suspicious", "suspiciousReasons", "modelVersion",
}
SYNTHETIC_MARKER = "SYNTHETIC_PRIVATE_REVIEW_SENTINEL"


def request_body():
    return {
        "contractVersion": "1.0", "reviewId": REVIEW_ID,
        "reviewText": f"Synthetic review: tidy work. {SYNTHETIC_MARKER}",
        "ratings": dict(overall=5, serviceQuality=4, communication=5,
                        priceSatisfaction=3, punctuality=4),
        "signals": dict(minutesAfterBookingCompletion=None,
                        reviewerPreviousReviewCount=3, providerReviewsLast24Hours=2),
    }


class TestMockNLP:
    """Explicit offline test mock, with no sentiment algorithm or provider call."""

    __test__ = False

    def __init__(self, overrides=None):
        self.overrides = overrides or {}
        self.calls = []

    async def analyze(self, review_text, *, timeout_seconds):
        self.calls.append((review_text, timeout_seconds))
        return {
            "sentiment": "positive", "sentimentScore": 0.91,
            "complaints": [], "strengths": ["punctuality"],
            "modelVersion": "test-mock-nlp-v1", **self.overrides,
        }


def post(body=None, nlp=None):
    with TestClient(create_app(nlp)) as client:
        return client.post("/ai/reviews/analyze", json=request_body() if body is None else body)


def test_valid_request_exact_response_and_uuid_preservation():
    adapter = TestMockNLP()
    response = post(nlp=adapter)
    assert response.status_code == 200
    result = response.json()
    assert set(result) == WIRE_FIELDS
    assert result["reviewId"] == REVIEW_ID
    assert result["modelVersion"] == f"{RISK_VERSION}/test-mock-nlp-v1"
    assert result["sentimentScore"] == 0.91
    assert adapter.calls[0][0] == request_body()["reviewText"]
    assert 0 < adapter.calls[0][1] <= 8
    ReviewResponse.model_validate(result)


@pytest.mark.parametrize("field", list(request_body()))
def test_every_request_field_is_required(field):
    body = request_body()
    del body[field]
    assert post(body, TestMockNLP()).status_code == 422


@pytest.mark.parametrize("parent", [None, "ratings", "signals"])
def test_unknown_request_fields_are_rejected(parent):
    body = request_body()
    (body if parent is None else body[parent])["unexpected"] = SYNTHETIC_MARKER
    assert post(body, TestMockNLP()).status_code == 422


@pytest.mark.parametrize("field,value", [
    ("contractVersion", "2.0"), ("contractVersion", 1),
    ("reviewId", "not-a-uuid"), ("reviewId", " " + REVIEW_ID),
    ("reviewId", REVIEW_ID.replace("4E5F", "0E5F")), ("reviewId", 123),
    ("reviewText", ""), ("reviewText", " \n\t"), ("reviewText", None),
    ("reviewText", 123), ("reviewText", "x" * 5001),
    ("reviewText", "😀" * 2501), ("ratings", []), ("signals", None),
    ("reviewText", "\ufeff"),
])
def test_invalid_request_values_do_not_call_nlp(field, value):
    body = request_body()
    body[field] = value
    adapter = TestMockNLP()
    response = post(body, adapter)
    assert response.status_code == 422
    assert not adapter.calls
    assert SYNTHETIC_MARKER not in response.text


@pytest.mark.parametrize("rating", list(request_body()["ratings"]))
@pytest.mark.parametrize("value", [0, 6, "5", True, 1.0, None])
def test_all_ratings_require_integers_one_to_five(rating, value):
    body = request_body()
    body["ratings"][rating] = value
    with pytest.raises(ValidationError):
        ReviewRequest.model_validate(body)


@pytest.mark.parametrize("parent", ["ratings", "signals"])
def test_nested_fields_are_all_required(parent):
    for field in request_body()[parent]:
        body = request_body()
        del body[parent][field]
        with pytest.raises(ValidationError):
            ReviewRequest.model_validate(body)


@pytest.mark.parametrize("field", ["reviewerPreviousReviewCount", "providerReviewsLast24Hours"])
@pytest.mark.parametrize("value", [-1, True, "3", 1.5, 1.0, None, MAX_SAFE_INTEGER + 1])
def test_invalid_signal_counts(field, value):
    body = request_body()
    body["signals"][field] = value
    assert post(body, TestMockNLP()).status_code == 422


@pytest.mark.parametrize("value", [0, 5, "0", False])
def test_no_invented_completion_signal(value):
    body = request_body()
    body["signals"]["minutesAfterBookingCompletion"] = value
    assert post(body, TestMockNLP()).status_code == 422


@pytest.mark.parametrize("count,context", [
    (0, "under_20"), (19, "under_20"), (20, "20_to_49"), (49, "20_to_49"),
    (50, "50_to_99"), (99, "50_to_99"), (100, "100_or_more"),
    (MAX_SAFE_INTEGER, "100_or_more"),
])
def test_risk_boundaries_and_determinism(count, context):
    body = request_body()
    body["signals"]["providerReviewsLast24Hours"] = count
    payload = ReviewRequest.model_validate(body)
    risk = assess_risk(payload)
    assert risk.score == 0.0
    assert 0 <= risk.score <= 1
    assert risk.suspicious is False
    assert risk.reasons == ()
    assert risk.volume_context == context
    assert SYNTHETIC_MARKER not in str(risk.reasons)
    assert all(assess_risk(payload) == risk for _ in range(20))


@pytest.mark.parametrize("count", [2, 100])
def test_short_text_new_reviewer_and_rating_disagreement_do_not_add_risk(count):
    baseline = request_body()
    baseline["signals"]["providerReviewsLast24Hours"] = count
    changed = deepcopy(baseline)
    changed["reviewText"] = "Bad."
    changed["signals"]["reviewerPreviousReviewCount"] = 0
    changed["ratings"] = dict.fromkeys(changed["ratings"], 5)
    assert assess_risk(ReviewRequest.model_validate(baseline)) == assess_risk(ReviewRequest.model_validate(changed))


def test_default_app_missing_nlp_is_retryable_and_never_returns_analysis():
    started = time.monotonic()
    response = post()
    assert time.monotonic() - started < 2
    assert response.status_code == 503
    assert response.json() == {"code": "NLP_UNAVAILABLE", "retryable": True}
    assert response.headers["retry-after"] == "30"
    assert not WIRE_FIELDS.intersection(response.json())


@pytest.mark.parametrize("changes", [
    {"sentiment": "happy"}, {"sentimentScore": "0.5"},
    {"sentimentScore": True}, {"sentimentScore": -0.1},
    {"sentimentScore": 1.1}, {"sentimentScore": float("nan")},
    {"sentimentScore": float("inf")}, {"complaints": [42]},
    {"strengths": [" "]}, {"strengths": ["x" * 101]},
    {"strengths": ["😀" * 51]}, {"complaints": ["x"] * 21},
    {"modelVersion": ""}, {"modelVersion": "v" * 81},
    {"fakeRiskScore": 0.9}, {"reviewId": REVIEW_ID},
    {"strengths": ["\ufeff"]}, {"modelVersion": "\ufeff"},
])
def test_invalid_nlp_outputs_are_retryable_service_errors(changes):
    response = post(nlp=TestMockNLP(changes))
    assert response.status_code == 502
    assert response.json() == {"code": "INVALID_NLP_OUTPUT", "retryable": True}


def test_constructed_nlp_models_are_revalidated():
    class BrokenAdapter:
        async def analyze(self, review_text, *, timeout_seconds):
            return NLPResult.model_construct(sentiment="happy", sentimentScore=2,
                complaints=[], strengths=[], modelVersion="test-only-broken")
    assert post(nlp=BrokenAdapter()).status_code == 502


def test_label_trimming_matches_javascript_unicode_whitespace():
    response = post(nlp=TestMockNLP({"strengths": ["\ufeff punctuality \ufeff", "\u0085"],
                                   "modelVersion": "\ufeff test-mock-nlp-v1 \ufeff"}))
    assert response.status_code == 200
    assert response.json()["strengths"] == ["punctuality", "\u0085"]
    assert response.json()["modelVersion"] == f"{RISK_VERSION}/test-mock-nlp-v1"


def test_timeout_cancels_nlp_within_service_budget():
    class SlowTestMock:
        cancelled = False

        async def analyze(self, review_text, *, timeout_seconds):
            try:
                await asyncio.sleep(5)
            finally:
                self.cancelled = True

    adapter = SlowTestMock()
    started = time.monotonic()
    with TestClient(create_app(adapter, timeout_seconds=0.05)) as client:
        response = client.post("/ai/reviews/analyze", json=request_body())
    assert time.monotonic() - started < 1
    assert response.status_code == 504
    assert response.json()["retryable"] is True
    assert adapter.cancelled


def test_default_logs_and_errors_never_contain_raw_text(caplog):
    class FailingTestMock:
        async def analyze(self, review_text, *, timeout_seconds):
            raise RuntimeError(review_text)

    with caplog.at_level(logging.DEBUG):
        responses = [post(), post(nlp=FailingTestMock()), post(nlp=TestMockNLP()),
                     post(nlp=TestMockNLP({"strengths": [SYNTHETIC_MARKER, 4]}))]
        invalid = request_body()
        invalid["unexpected"] = SYNTHETIC_MARKER
        responses.append(post(invalid))
    assert SYNTHETIC_MARKER not in caplog.text
    assert all(SYNTHETIC_MARKER not in response.text for response in responses)
    assert "NLP_UNAVAILABLE" in caplog.text
    assert "ANALYSIS_UNAVAILABLE" in caplog.text


@pytest.mark.parametrize("raw", [
    "{bad json", "[]", "null", "42", '"text"',
    '{"contractVersion":"1.0","contractVersion":"2.0"}',
    '{"x":NaN}', '{"x":Infinity}',
])
def test_malformed_or_ambiguous_json(raw):
    with TestClient(create_app(TestMockNLP())) as client:
        assert client.post("/ai/reviews/analyze", content=raw,
                           headers={"Content-Type": "application/json"}).status_code == 422


def test_content_type_body_limit_and_http_method():
    with TestClient(create_app(TestMockNLP())) as client:
        assert client.post("/ai/reviews/analyze", content="text").status_code == 415
        assert client.post("/ai/reviews/analyze", content=b"x" * (MAX_REQUEST_BYTES + 1),
                           headers={"Content-Type": "application/json"}).status_code == 413
        assert client.get("/ai/reviews/analyze").status_code == 405


@pytest.mark.parametrize("changes", [
    {"extra": True}, {"fakeRiskScore": -0.1}, {"fakeRiskScore": 1.1},
    {"fakeRiskScore": float("nan")}, {"fakeRiskScore": "0.1"},
    {"suspicious": "false"}, {"suspiciousReasons": ["x" * 301]},
    {"suspiciousReasons": ["reason"] * 21}, {"modelVersion": "x" * 101},
])
def test_response_contract_rejects_invalid_values(changes):
    body = post(nlp=TestMockNLP()).json()
    body.update(changes)
    with pytest.raises(ValidationError):
        ReviewResponse.model_validate(body)


def test_response_fields_all_required():
    body = post(nlp=TestMockNLP()).json()
    for key in WIRE_FIELDS:
        invalid = dict(body)
        del invalid[key]
        with pytest.raises(ValidationError):
            ReviewResponse.model_validate(invalid)


def test_exact_backend_validator_and_retryable_http_client():
    """Execute current-main JS validators with an already installed Zod only."""
    node = shutil.which("node")
    if not node:
        pytest.skip("Node is unavailable; no dependencies installed by this test")
    repository = Path(__file__).resolve().parents[3]
    validator = repository / "WorkShop-AI/backend/src/validators/review-analysis.validators.js"
    http_client = repository / "WorkShop-AI/backend/src/services/ai-review-client.service.js"
    probe = subprocess.run([node, "-e", "require(process.argv[1])", str(validator)],
                           capture_output=True, text=True)
    if probe.returncode:
        if "Cannot find module 'zod'" in probe.stderr:
            pytest.skip("Zod unavailable; set NODE_PATH to an existing installation")
        pytest.fail(probe.stderr)
    cases = []
    for sentiment in ("positive", "negative", "neutral", "mixed"):
        for score in (0, 1, 0.123456789):
            body = request_body()
            body["signals"]["providerReviewsLast24Hours"] = 100
            response = post(body, TestMockNLP({"sentiment": sentiment, "sentimentScore": score,
                "strengths": ["\ufeff" + "😀" * 50 + "\ufeff"] * 20,
                "complaints": ["\u0085" + "x" * 99] * 20}))
            assert response.status_code == 200
            cases.append(response.json())
    unavailable = post()
    script = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parseAnalysisResponse } = require(process.argv[1]);
const { requestReviewAnalysis } = require(process.argv[2]);
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
for (const body of data.cases) {
  assert.deepEqual(parseAnalysisResponse(body, data.id), body);
  assert.throws(() => parseAnalysisResponse({...body, extra: true}, data.id));
  assert.throws(() => parseAnalysisResponse({...body, reviewId: body.reviewId.toLowerCase()}, data.id),
    error => error.code === 'REVIEW_ID_MISMATCH');
  for (const key of Object.keys(body)) {
    const missing = {...body}; delete missing[key];
    assert.throws(() => parseAnalysisResponse(missing, data.id));
  }
}
// Test-only fetch mock uses the real ASGI error status/body; no remote calls.
global.fetch = async () => new Response(JSON.stringify(data.error.body), {
  status: data.error.status, headers: {'Retry-After': data.error.retryAfter}
});
(async () => {
  await assert.rejects(requestReviewAnalysis({}, {serviceUrl:'http://offline.test/analyze',timeoutMs:1000}),
    error => error.retryable === true && error.code === 'SERVICE_UNAVAILABLE' && error.retryAfterMs === 30000);
  process.stdout.write(`validated ${data.cases.length} actual endpoint responses and retryable 503`);
})().catch(error => { console.error(error); process.exitCode = 1; });
"""
    result = subprocess.run([node, "-e", script, str(validator), str(http_client)],
        input=json.dumps({"id": REVIEW_ID, "cases": cases, "error": {
            "status": unavailable.status_code, "body": unavailable.json(),
            "retryAfter": unavailable.headers["retry-after"]}}),
        capture_output=True, text=True, timeout=10)
    assert result.returncode == 0, result.stderr
    assert "validated 12" in result.stdout


def test_review_service_does_not_import_embedding_or_recommendation_runtime():
    assert "embeddings" not in sys.modules
    assert "sentence_transformers" not in sys.modules


@pytest.mark.parametrize("text,rating", [
    ("Good", 5), ("Bad", 1), ("Excellent service.", 1),
    ("Poor service.", 5), ("Thanks", 3),
    ("Synthetic review: one issue was fixed; another remains.", 3),
])
@pytest.mark.parametrize("volume", [0, MAX_SAFE_INTEGER])
def test_ordinary_reviews_and_popular_providers_never_supply_fraud_evidence(text, rating, volume):
    body = request_body()
    body["reviewText"] = text
    body["ratings"] = dict.fromkeys(body["ratings"], rating)
    body["signals"]["reviewerPreviousReviewCount"] = 0
    body["signals"]["providerReviewsLast24Hours"] = volume
    response = post(body, TestMockNLP())
    assert response.status_code == 200
    assert response.json()["fakeRiskScore"] == 0
    assert response.json()["suspicious"] is False
    assert response.json()["suspiciousReasons"] == []
    assert "volume_context" not in response.json()


def test_backend_threshold_is_not_invented_or_synchronized(monkeypatch):
    monkeypatch.setenv("REVIEW_ANALYSIS_RISK_THRESHOLD", "0")
    risk = assess_risk(ReviewRequest.model_validate(request_body()))
    assert ADVISORY_THRESHOLD == 0.7
    assert risk.suspicious is False
    # Existing Backend uses >=: at an independently configured zero threshold
    # it would flag even zero scores. The service must not silently change it.
    assert risk.score >= 0


def test_concurrent_requests_preserve_distinct_ids_and_nlp_outputs():
    class ConcurrentTestAdapter:
        active = 0
        peak = 0

        async def analyze(self, review_text, *, timeout_seconds):
            case = int(review_text.rsplit(" ", 1)[1])
            self.active += 1
            self.peak = max(self.peak, self.active)
            try:
                await asyncio.sleep((12 - case) * 0.002)
                return NLPResult(sentiment=("positive", "negative", "neutral", "mixed")[case % 4],
                    sentimentScore=case / 12, complaints=[], strengths=[f"synthetic-case-{case}"],
                    modelVersion=f"test-mock-case-{case}")
            finally:
                self.active -= 1

    async def exercise():
        adapter = ConcurrentTestAdapter()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(adapter)),
                                     base_url="http://offline.test") as client:
            bodies = []
            for case in range(12):
                body = request_body()
                body["reviewId"] = f"5b0a2f3e-8c1d-4e5f-9a6b-{case:012x}"
                body["reviewText"] = f"Synthetic parallel case {case}"
                bodies.append(body)
            responses = await asyncio.gather(*[
                client.post("/ai/reviews/analyze", json=body) for body in bodies])
        assert adapter.peak > 1
        assert adapter.active == 0
        for case, response in enumerate(responses):
            assert response.status_code == 200
            result = response.json()
            assert set(result) == WIRE_FIELDS
            assert result["reviewId"] == bodies[case]["reviewId"]
            assert result["strengths"] == [f"synthetic-case-{case}"]
            assert result["sentimentScore"] == case / 12
            assert result["modelVersion"] == f"{RISK_VERSION}/test-mock-case-{case}"

    asyncio.run(exercise())


@pytest.mark.parametrize("late_failure", [False, True])
def test_timeout_does_not_wait_for_suppressed_cancellation_or_publish_late_results(late_failure, caplog):
    async def exercise():
        completed = asyncio.Event()

        class CancellationResistantTestAdapter:
            async def analyze(self, review_text, *, timeout_seconds):
                try:
                    await asyncio.sleep(2)
                except asyncio.CancelledError:
                    # Deliberately non-compliant test adapter: reproduce the
                    # old wait_for late-success/deadline failure.
                    await asyncio.sleep(0.2)
                    completed.set()
                    if late_failure:
                        raise RuntimeError(SYNTHETIC_MARKER)
                    return await TestMockNLP().analyze(review_text, timeout_seconds=timeout_seconds)

        async with httpx.AsyncClient(transport=httpx.ASGITransport(
                app=create_app(CancellationResistantTestAdapter(), timeout_seconds=0.03)),
                base_url="http://offline.test") as client:
            started = time.monotonic()
            response = await client.post("/ai/reviews/analyze", json=request_body())
            assert time.monotonic() - started < 0.16
            assert not completed.is_set()
            assert response.status_code == 504
            assert response.json() == {"code": "ANALYSIS_TIMEOUT", "retryable": True}
            await asyncio.wait_for(completed.wait(), timeout=1)
            await asyncio.sleep(0)  # Let the safe completion callback consume errors.
    with caplog.at_level(logging.DEBUG):
        asyncio.run(exercise())
    assert SYNTHETIC_MARKER not in caplog.text
    assert "Task exception was never retrieved" not in caplog.text


def test_caller_cancellation_propagates_to_nlp():
    async def exercise():
        started, cancelled = asyncio.Event(), asyncio.Event()

        class CallerCancellationTestAdapter:
            async def analyze(self, review_text, *, timeout_seconds):
                started.set()
                try:
                    await asyncio.sleep(5)
                finally:
                    cancelled.set()

        async with httpx.AsyncClient(transport=httpx.ASGITransport(
                app=create_app(CallerCancellationTestAdapter())), base_url="http://offline.test") as client:
            call = asyncio.create_task(client.post("/ai/reviews/analyze", json=request_body()))
            await asyncio.wait_for(started.wait(), timeout=1)
            call.cancel()
            with pytest.raises(asyncio.CancelledError):
                await call
            await asyncio.wait_for(cancelled.wait(), timeout=1)
    asyncio.run(exercise())


def test_nlp_self_cancellation_returns_stable_retryable_error():
    class SelfCancellingTestAdapter:
        async def analyze(self, review_text, *, timeout_seconds):
            raise asyncio.CancelledError()
    response = post(nlp=SelfCancellingTestAdapter())
    assert response.status_code == 503
    assert response.json() == {"code": "ANALYSIS_UNAVAILABLE", "retryable": True}


def test_unfinished_cancelled_jobs_have_bounded_capacity_and_release_it(monkeypatch):
    import review_v1.app as app_module
    monkeypatch.setattr(app_module, "MAX_IN_FLIGHT", 2)

    async def exercise():
        release = asyncio.Event()

        class CapacityTestAdapter:
            calls = 0

            async def analyze(self, review_text, *, timeout_seconds):
                self.calls += 1
                if self.calls <= 2:
                    try:
                        await asyncio.sleep(2)
                    except asyncio.CancelledError:
                        await release.wait()
                return await TestMockNLP().analyze(review_text, timeout_seconds=timeout_seconds)

        adapter = CapacityTestAdapter()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(
                app=create_app(adapter, timeout_seconds=0.03)), base_url="http://offline.test") as client:
            first = await asyncio.gather(*[
                client.post("/ai/reviews/analyze", json=request_body()) for _ in range(2)])
            assert [r.status_code for r in first] == [504, 504]
            busy = await client.post("/ai/reviews/analyze", json=request_body())
            assert busy.status_code == 503
            assert busy.json() == {"code": "SERVICE_BUSY", "retryable": True}
            assert adapter.calls == 2
            release.set()
            await asyncio.sleep(0)
            await asyncio.sleep(0)
            healthy = await client.post("/ai/reviews/analyze", json=request_body())
            assert healthy.status_code == 200
    asyncio.run(exercise())


def test_invalid_constructed_nlp_output_does_not_emit_sensitive_warnings(recwarn, capsys):
    class InvalidConstructedTestAdapter:
        async def analyze(self, review_text, *, timeout_seconds):
            return NLPResult.model_construct(sentiment="positive", sentimentScore=SYNTHETIC_MARKER,
                complaints=[], strengths=[], modelVersion="test-only")
    response = post(nlp=InvalidConstructedTestAdapter())
    assert response.status_code == 502
    assert SYNTHETIC_MARKER not in response.text
    assert not recwarn.list
    captured = capsys.readouterr()
    assert SYNTHETIC_MARKER not in captured.out + captured.err


@pytest.mark.parametrize("version", ["n" * 80, "😀" * 40])
def test_model_provenance_at_nlp_version_boundary(version):
    response = post(nlp=TestMockNLP({"modelVersion": version}))
    assert response.status_code == 200
    assert response.json()["modelVersion"] == f"{RISK_VERSION}/{version}"
    assert len(response.json()["modelVersion"].encode("utf-16-le")) // 2 <= 100


@pytest.mark.parametrize("budget", [0, -1, 8.01, float("nan"), float("inf"), True, "1", None])
def test_invalid_execution_budget_is_rejected(budget):
    with pytest.raises(ValueError):
        create_app(timeout_seconds=budget)


def test_exact_body_limit_and_invalid_utf8_or_surrogates():
    with TestClient(create_app(TestMockNLP())) as client:
        raw = json.dumps(request_body()).encode("utf-8")
        exact = raw + b" " * (MAX_REQUEST_BYTES - len(raw))
        headers = {"Content-Type": "application/json"}
        assert client.post("/ai/reviews/analyze", content=exact, headers=headers).status_code == 200
        assert client.post("/ai/reviews/analyze", content=exact + b" ", headers=headers).status_code == 413
        assert client.post("/ai/reviews/analyze", content=b"\xff", headers=headers).status_code == 422
        body = request_body()
        body["reviewText"] = "\ud800"
        assert client.post("/ai/reviews/analyze", content=json.dumps(body), headers=headers).status_code == 422
        nested_duplicate = json.dumps(request_body()).replace('"overall": 5', '"overall": 5, "overall": 1')
        assert client.post("/ai/reviews/analyze", content=nested_duplicate, headers=headers).status_code == 422


def test_chunked_body_limit_uses_actual_bytes_not_declared_length():
    async def exercise():
        async def chunks():
            for _ in range(9):
                yield b"x" * 8192
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(TestMockNLP())),
                                     base_url="http://offline.test") as client:
            response = await client.post("/ai/reviews/analyze", content=chunks(),
                headers={"Content-Type": "application/json", "Content-Length": "1"})
            assert response.status_code == 413
    asyncio.run(exercise())


def test_slow_body_reading_counts_toward_total_deadline():
    async def exercise():
        cancelled = asyncio.Event()
        async def slow_body():
            try:
                yield b"{"
                await asyncio.sleep(2)
            finally:
                cancelled.set()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(
                app=create_app(TestMockNLP(), timeout_seconds=0.03)), base_url="http://offline.test") as client:
            response = await client.post("/ai/reviews/analyze", content=slow_body(),
                                          headers={"Content-Type": "application/json"})
            assert response.status_code == 504
            await asyncio.wait_for(cancelled.wait(), timeout=1)
    asyncio.run(exercise())
