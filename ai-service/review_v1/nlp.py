"""Personnel 1's adapter boundary. No mock or fallback analysis in runtime."""

from typing import Protocol

from .contracts import NLPResult


class NLPUnavailable(Exception):
    """Model unavailable, not loaded, or otherwise temporarily unusable."""


class ReviewNLP(Protocol):
    async def analyze(self, review_text: str, *, timeout_seconds: float) -> NLPResult:
        """Return real NLP output; obey timeout and cancellation without blocking.

        Personnel 1 owns sentiment classification and complaint/strength
        extraction. CPU/blocking work must run outside the service event loop.
        No review text may be logged by the adapter by default. Instances may
        serve concurrent requests: keep all per-review state local. Propagate
        asyncio.CancelledError after bounded cleanup; never swallow it.
        """
        ...


class UnavailableNLP:
    async def analyze(self, review_text: str, *, timeout_seconds: float) -> NLPResult:
        raise NLPUnavailable()
