"""Owned-boundary regressions; injected transport, never an SDK/model call."""

import asyncio
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from review_v1.week10_adapter import Week10HostedAdapter
from review_v1.week10_app import create_week10_app


class Transport:
    def __init__(self):
        self.responses = self

    async def parse(self, **kwargs):
        return SimpleNamespace(output_parsed=dict(sentiment="positive", sentiment_score=0.8,
                                                  complaints=[], strengths=["service quality"]))


def request():
    return dict(contractVersion="1.0", reviewId="5B0A2F3E-8C1D-4E5F-9A6B-7C8D9E0F1A2B",
                reviewText="Synthetic good repair.",
                ratings=dict(overall=5, serviceQuality=5, communication=5, priceSatisfaction=5, punctuality=5),
                signals=dict(minutesAfterBookingCompletion=None, reviewerPreviousReviewCount=0,
                             providerReviewsLast24Hours=0))


@pytest.mark.parametrize("mode", [True, 123, [], {}])
def test_invalid_mode_type_fails_unavailable_without_uncaught_error(mode):
    service = create_week10_app(mode=mode, client=Transport())
    assert service.state.nlp_backend == "unavailable"
    with TestClient(service) as client:
        assert client.post("/ai/reviews/analyze", json=request()).status_code == 503


@pytest.mark.parametrize("model", ["", 0, False, [], {}])
def test_explicit_invalid_model_is_not_silently_replaced(model):
    service = create_week10_app(mode="openai", model=model, client=Transport())
    assert service.state.nlp_backend == "unavailable"
    with TestClient(service) as client:
        assert client.post("/ai/reviews/analyze", json=request()).status_code == 503


@pytest.mark.parametrize("budget", [None, True, "1", -1, float("nan"), float("inf")])
def test_invalid_close_budget_is_rejected_before_changing_lifecycle(budget):
    async def scenario():
        adapter = Week10HostedAdapter(client=Transport())
        try:
            with pytest.raises(ValueError):
                await adapter.aclose(timeout_seconds=budget)
            assert (await adapter.analyze("good", timeout_seconds=1)).sentiment == "positive"
        finally:
            await adapter.aclose()
    asyncio.run(scenario())


def test_close_uses_one_total_deadline_for_jobs_and_owned_client():
    async def scenario():
        started, release = asyncio.Event(), asyncio.Event()
        class SlowClose(Transport):
            async def parse(self, **kwargs):
                started.set()
                try:
                    await asyncio.Event().wait()
                except asyncio.CancelledError:
                    await asyncio.sleep(0.08)
                return await super().parse(**kwargs)

            async def close(self):
                try:
                    await release.wait()
                except asyncio.CancelledError:
                    await release.wait()

        adapter = Week10HostedAdapter(client=SlowClose())
        adapter._owned_client = True  # Ownership fault injection, not SDK creation.
        caller = asyncio.create_task(adapter.analyze("good", timeout_seconds=2))
        try:
            await asyncio.wait_for(started.wait(), timeout=1)
            start = asyncio.get_running_loop().time()
            assert await adapter.aclose(timeout_seconds=0.12) is False
            assert asyncio.get_running_loop().time() - start < 0.18
        finally:
            release.set()
            await asyncio.gather(caller, return_exceptions=True)
            await adapter.aclose()
    asyncio.run(scenario())
