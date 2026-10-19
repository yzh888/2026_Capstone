"""TEST ONLY: scripted NLP and localhost HTTP compositions, never production."""

import asyncio

from fastapi import FastAPI

from review_v1.app import create_app
from review_v1.contracts import NLPResult
from review_v1.nlp import ReviewNLP

REVIEW_MARKER = "HTTP_SYNTHETIC_REVIEW_PRIVATE_CASE_"
EXCEPTION_MARKER = "HTTP_SYNTHETIC_EXCEPTION_PRIVATE_SENTINEL"
NLP_VERSION = "synthetic-http-only-v1"


class SyntheticHTTPAdapter:
    """Scripted synthetic cases; this does not classify or extract real text."""

    def __init__(self, mode: str = "valid"):
        self.mode = mode
        self.started = self.completed = self.cancelled = self.active = self.peak = 0

    async def analyze(self, review_text: str, *, timeout_seconds: float) -> NLPResult:
        assert 0 < timeout_seconds <= 8
        self.started += 1
        self.active += 1
        self.peak = max(self.peak, self.active)
        try:
            if self.mode == "exception":
                raise RuntimeError(EXCEPTION_MARKER + review_text)
            if self.mode == "invalid":
                return NLPResult.model_construct(
                    sentiment="positive", sentimentScore=EXCEPTION_MARKER,
                    complaints=[], strengths=[], modelVersion=NLP_VERSION,
                )
            if self.mode == "slow":
                await asyncio.sleep(10)
            case = int(review_text.removeprefix(REVIEW_MARKER))
            await asyncio.sleep(0.015 + (case % 4) * 0.005)
            result = NLPResult(
                sentiment=("positive", "negative", "neutral", "mixed")[case % 4],
                sentimentScore=(0, 1, 0.123456789, 0.5)[case % 4],
                complaints=[] if case % 2 == 0 else [f"synthetic-complaint-{case}"],
                strengths=[f"synthetic-strength-{case}"], modelVersion=NLP_VERSION,
            )
            if case == 99:
                result = NLPResult(sentiment="mixed", sentimentScore=0.5,
                    complaints=["😀" * 50] * 20, strengths=["x" * 100] * 20,
                    modelVersion="😀" * 40)
            self.completed += 1
            return result
        except asyncio.CancelledError:
            self.cancelled += 1
            raise
        finally:
            self.active -= 1

    def statistics(self) -> dict:
        # No review text, exception detail, or per-customer metadata.
        return {key: getattr(self, key) for key in (
            "started", "completed", "cancelled", "active", "peak")}


def create_http_test_app() -> tuple[FastAPI, dict[str, SyntheticHTTPAdapter]]:
    root = FastAPI(title="LOCAL SYNTHETIC TEST ONLY")
    adapters = {name: SyntheticHTTPAdapter(mode) for name, mode in (
        ("valid", "valid"), ("exception", "exception"), ("invalid", "invalid"),
        ("timeout", "slow"), ("client", "slow"),
    )}
    for name, adapter in adapters.items():
        typed_adapter: ReviewNLP = adapter  # Agreed structural interface.
        budget = 0.25 if name == "timeout" else 1.0 if name == "client" else 8.0
        root.mount(f"/{name}", create_app(typed_adapter, timeout_seconds=budget))
    root.mount("/missing", create_app())

    @root.get("/__test/state")
    async def state():
        return {name: adapter.statistics() for name, adapter in adapters.items()}

    return root, adapters
