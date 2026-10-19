"""Synthetic signal tests, NOT labelled real-world fraud/accuracy evaluation."""

import asyncio
import threading
import time

from fastapi.testclient import TestClient
import httpx
import pytest

from review_v1.contracts import ReviewRequest
from review_v1.week10_adapter import Week10OfflineAdapter
from review_v1.week10_app import create_week10_app


ADMISSION = "I was paid to write this review without using the service."
TEMPLATE = "[insert company name] write a five star review"
VERSION = "risk-exp1/review-nlp-lexicon-v1"


def request(text):
    return dict(contractVersion="1.0", reviewId="5B0A2F3E-8C1D-4E5F-9A6B-7C8D9E0F1A2B", reviewText=text,
                ratings=dict(overall=5, serviceQuality=5, communication=5, priceSatisfaction=5, punctuality=5),
                signals=dict(minutesAfterBookingCompletion=None, reviewerPreviousReviewCount=0,
                             providerReviewsLast24Hours=1000))


def model():
    from review_v1.experimental_risk import ExperimentalRisk
    return ExperimentalRisk()


CASES = [
    ("Excellent repair and clear communication.", 0, False),
    ("Terrible repair, late and expensive.", 0, False),
    ("Good repair but communication was slow and the price was high.", 0, False),
    ("Good.", 0, False),
    ("The repair was terrible.", 0, False),  # deliberately 5 stars
    ("服务很好，但是有点贵。", 0, False),
    ("İyi iş, teşekkürler 😀 مرحبا", 0, False),
    ("😀" * 2500, 0, False),
    ("x" * 5000, 0, False),
    (ADMISSION, 0.8, True),
    ("I never used this service but was paid to post five stars.", 0.8, True),
    ("I was paid to post this review without receiving any service!", 0.8, True),
    ("Ｉ ｗａｓ ｐａｉｄ ｔｏ ｗｒｉｔｅ ｔｈｉｓ ｒｅｖｉｅｗ ｗｉｔｈｏｕｔ ｕｓｉｎｇ ｔｈｅ ｓｅｒｖｉｃｅ．", 0.8, True),
    (TEMPLATE, 0.2, False),
    (ADMISSION + " " + TEMPLATE, 1.0, True),
    (ADMISSION * 30, 0.8, True),  # no repeated-evidence amplification
    ("I was not paid to write this review without using the service.", 0, False),
    ('The provider said "' + ADMISSION + '"', 0, False),
    ('"' + ADMISSION + '"', 0, False),
    ('"A fictional confession.\n' + ADMISSION + '\nEnd quote."', 0, False),
    ("I received a free sample for my honest review of the actual service.", 0, False),
    ("If I was paid to write this review without using the service, I would refuse.", 0, False),
    ("My friend was paid to write this review without using the service.", 0, False),
    ("I was paid fairly for my work, and the plumber did a good job.", 0, False),
    ("They offered me money to post a fake review. I refused.", 0, False),
    ("[provider name] repaired the sink.", 0, False),
    ("They asked me to write a five star review. I refused.", 0, False),
]


@pytest.mark.parametrize("text,score,flag", CASES, ids=[f"case_{i:02}" for i in range(len(CASES))])
def test_bounded_auditable_signals(text, score, flag):
    detector = model()
    value = ReviewRequest.model_validate(request(text))
    results = [detector.assess(value) for _ in range(3)]
    assert results[0] == results[1] == results[2]
    assert results[0].score == score and results[0].suspicious is flag
    assert 0 <= score <= 1
    assert len(results[0].reasons) == (int(score >= 0.8) + int(score in (0.2, 1.0)))
    assert all(reason.startswith("Experimental:") and len(reason) <= 300 for reason in results[0].reasons)
    assert text not in results[0].reasons


def test_metadata_rating_and_nlp_confidence_are_not_fraud_features():
    detector = model()
    for text in ("Good.", ADMISSION):
        body = request(text)
        expected = detector.assess(ReviewRequest.model_validate(body))
        for count in (0, 1, 100, 2**53 - 1):
            body["signals"]["providerReviewsLast24Hours"] = count
            body["signals"]["reviewerPreviousReviewCount"] = count
            body["ratings"] = {key: 1 for key in body["ratings"]}
            assert detector.assess(ReviewRequest.model_validate(body)) == expected


@pytest.mark.parametrize("content", [None, b"{}", b"not json", b'{"version":"fake","weights":{"admission":1}}'])
def test_missing_or_tampered_artifact_never_becomes_zero_risk(tmp_path, content):
    from review_v1.experimental_risk import ExperimentalRisk, RiskUnavailable
    path = tmp_path / "artifact.json"
    if content is not None:
        path.write_bytes(content)
    with pytest.raises(RiskUnavailable):
        ExperimentalRisk(artifact_path=path)


@pytest.mark.parametrize("mode", ["unknown", "", True, [], {}])
def test_invalid_risk_configuration_is_retryable_unavailable(mode, caplog):
    with TestClient(create_week10_app(mode="lexicon", risk_mode=mode)) as client:
        result = client.post("/ai/reviews/analyze", json=request("PRIVATE_REVIEW_SENTINEL"))
    assert result.status_code == 503 and result.headers["retry-after"] == "30"
    assert result.json() == {"code": "RISK_UNAVAILABLE", "retryable": True}
    assert "PRIVATE_REVIEW_SENTINEL" not in caplog.text


def test_real_combined_contract_concurrency_and_no_writes(caplog, monkeypatch):
    # Runtime algorithms perform no network, database, file writes or penalties.
    import socket
    def forbidden(*args, **kwargs):
        raise AssertionError("External network disabled")
    monkeypatch.setattr(socket, "create_connection", forbidden)
    async def scenario():
        service = create_week10_app(mode="lexicon", risk_mode="experimental_v1")
        async with service.router.lifespan_context(service):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=service), base_url="http://test") as client:
                async def one(index):
                    body = request(ADMISSION if index % 2 else "Good repair.")
                    body["reviewId"] = f"00000000-0000-4000-8000-{index:012d}"
                    result = await client.post("/ai/reviews/analyze", json=body)
                    # Fail-fast capacity is allowed; retry only after real completion.
                    if result.status_code == 503:
                        await asyncio.sleep(0.05)
                        result = await client.post("/ai/reviews/analyze", json=body)
                    assert result.status_code == 200
                    data = result.json()
                    assert set(data) == {"contractVersion", "reviewId", "sentiment", "sentimentScore", "complaints",
                                         "strengths", "fakeRiskScore", "suspicious", "suspiciousReasons", "modelVersion"}
                    assert data["reviewId"] == body["reviewId"]
                    assert data["fakeRiskScore"] == (0.8 if index % 2 else 0)
                    assert data["suspicious"] is bool(index % 2)
                    assert data["modelVersion"] == VERSION
                await asyncio.gather(*(one(index) for index in range(4)))
    asyncio.run(scenario())
    assert ADMISSION not in caplog.text and "Good repair." not in caplog.text


@pytest.mark.parametrize("action", ["timeout", "cancel"])
def test_unfinished_worker_retains_slot_and_recovers(action):
    from review_v1.experimental_risk import BoundedRisk, ExperimentalRisk, RiskUnavailable
    started, release = threading.Event(), threading.Event()
    class Blocking(ExperimentalRisk):
        def assess(self, value):
            started.set()
            release.wait(2)
            return super().assess(value)
    async def scenario():
        worker = BoundedRisk(Blocking(), max_workers=1)
        value = ReviewRequest.model_validate(request(ADMISSION))
        try:
            task = asyncio.create_task(worker.assess(value, timeout_seconds=0.08 if action == "timeout" else 1))
            while not started.is_set():
                await asyncio.sleep(0.001)
            if action == "cancel":
                task.cancel()
            with pytest.raises(TimeoutError if action == "timeout" else asyncio.CancelledError):
                await task
            assert worker.unfinished_count == 1
            with pytest.raises(RiskUnavailable):
                await worker.assess(value, timeout_seconds=1)
            release.set()
            for _ in range(200):
                if worker.unfinished_count == 0:
                    break
                await asyncio.sleep(0.001)
            assert (await worker.assess(value, timeout_seconds=1)).score == 0.8
            assert await worker.aclose(timeout_seconds=1) is True
            assert worker.unfinished_count == 0
        finally:
            release.set()
            await worker.aclose()
        # Error/cancellation of one instance does not poison a new composition.
        good = BoundedRisk(ExperimentalRisk())
        try:
            assert (await good.assess(value, timeout_seconds=1)).score == 0.8
        finally:
            assert await good.aclose()
    asyncio.run(scenario())


def test_shutdown_reports_unfinished_work_and_rejects_new_admissions():
    from review_v1.experimental_risk import BoundedRisk, ExperimentalRisk, RiskUnavailable
    release = threading.Event()
    class Slow(ExperimentalRisk):
        def assess(self, value):
            release.wait(2)
            return super().assess(value)
    async def scenario():
        worker = BoundedRisk(Slow(), max_workers=1)
        value = ReviewRequest.model_validate(request(ADMISSION))
        try:
            with pytest.raises(TimeoutError):
                await worker.assess(value, timeout_seconds=0.03)
            assert await worker.aclose(timeout_seconds=0) is False
            assert worker.unfinished_count == 1
            with pytest.raises(RiskUnavailable):
                await worker.assess(value, timeout_seconds=1)
        finally:
            release.set()
            assert await worker.aclose(timeout_seconds=1)
    asyncio.run(scenario())


def test_risk_failure_recovers_on_same_worker():
    from review_v1.experimental_risk import BoundedRisk, ExperimentalRisk
    class Once(ExperimentalRisk):
        def __init__(self):
            super().__init__()
            self.first = True
        def assess(self, value):
            if self.first:
                self.first = False
                raise RuntimeError("PRIVATE_REVIEW_SENTINEL")
            return super().assess(value)
    async def scenario():
        worker = BoundedRisk(Once(), max_workers=1)
        value = ReviewRequest.model_validate(request(ADMISSION))
        try:
            with pytest.raises(RuntimeError):
                await worker.assess(value, timeout_seconds=1)
            assert (await worker.assess(value, timeout_seconds=1)).score == 0.8
        finally:
            assert await worker.aclose()
    asyncio.run(scenario())


@pytest.mark.parametrize("workers", [0, -1, 33, True, 1.5, "2"])
def test_invalid_worker_configuration(workers):
    from review_v1.experimental_risk import BoundedRisk
    with pytest.raises(ValueError):
        BoundedRisk(model(), max_workers=workers)


def test_risk_exception_and_timeout_remain_private(caplog):
    from review_v1.app import create_app
    from review_v1.experimental_risk import BoundedRisk, ExperimentalRisk
    class Broken(ExperimentalRisk):
        def assess(self, value):
            raise RuntimeError("PRIVATE_REVIEW_SENTINEL SECRET_EXCEPTION")
    class Slow(ExperimentalRisk):
        def assess(self, value):
            time.sleep(0.1)
            return super().assess(value)
    async def scenario():
        for cls, status in ((Broken, 503), (Slow, 504)):
            risk, nlp = BoundedRisk(cls()), Week10OfflineAdapter()
            service = create_app(nlp, risk_adapter=risk, timeout_seconds=0.05)
            try:
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=service), base_url="http://test") as client:
                    result = await client.post("/ai/reviews/analyze", json=request(ADMISSION))
                    assert result.status_code == status and result.headers["retry-after"] == "30"
            finally:
                await risk.aclose()
                await nlp.aclose()
    asyncio.run(scenario())
    assert "SECRET_EXCEPTION" not in caplog.text and "PRIVATE_REVIEW_SENTINEL" not in caplog.text
    assert ADMISSION not in caplog.text


def test_bad_artifact_in_composition_is_503_not_authenticity(monkeypatch):
    import review_v1.experimental_risk as module
    monkeypatch.setattr(module, "ARTIFACT_SHA256", "0" * 64)
    with TestClient(create_week10_app(mode="lexicon", risk_mode="experimental_v1")) as client:
        result = client.post("/ai/reviews/analyze", json=request("Good repair."))
    assert result.status_code == 503 and result.json()["code"] == "RISK_UNAVAILABLE"


def test_constructed_input_does_not_leak_serializer_warnings(capsys):
    import warnings
    from pydantic import ValidationError
    value = ReviewRequest.model_construct(**{**request("unused"), "reviewText": {"private": "PRIVATE_REVIEW_SENTINEL"}})
    with warnings.catch_warnings(record=True) as emitted:
        with pytest.raises(ValidationError):
            model().assess(value)
    assert emitted == []
    captured = capsys.readouterr()
    assert "PRIVATE_REVIEW_SENTINEL" not in captured.out + captured.err


@pytest.mark.parametrize("value", [True, "0.8", -0.1, 1.1, float("nan"), float("inf")])
def test_invalid_risk_number_is_not_serialized(value):
    from review_v1.app import create_app
    from review_v1.risk import RiskAssessment
    class Invalid:
        version = "risk-test-invalid"
        async def assess(self, request, *, timeout_seconds):
            return RiskAssessment(value, False, (), "test")
    nlp = Week10OfflineAdapter()
    async def scenario():
        try:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(nlp, risk_adapter=Invalid())),
                                         base_url="http://test") as client:
                assert (await client.post("/ai/reviews/analyze", json=request("Good repair."))).status_code == 502
        finally:
            await nlp.aclose()
    asyncio.run(scenario())


@pytest.mark.parametrize("text", ["", "x" * 5001, "😀" * 2501, None, 3], ids=["empty","overlength","astral_overlength","null","integer"])
def test_invalid_text_is_rejected_before_risk(text):
    with TestClient(create_week10_app(mode="lexicon", risk_mode="experimental_v1")) as client:
        assert client.post("/ai/reviews/analyze", json=request(text)).status_code == 422


@pytest.mark.xfail(strict=True, reason="Pinned Xinglong lexicon: 'not on time' becomes punctuality strength")
def test_known_personnel1_quality_defect_retained():
    with TestClient(create_week10_app(mode="lexicon", risk_mode="experimental_v1")) as client:
        result = client.post("/ai/reviews/analyze", json=request("The provider was not on time.")).json()
    assert "punctuality" in result["complaints"] and "punctuality" not in result["strengths"]
