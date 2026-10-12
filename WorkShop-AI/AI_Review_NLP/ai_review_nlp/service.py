"""Public asynchronous NLP boundary agreed with the AI Review service owner."""

from __future__ import annotations

import asyncio

from .backends import LexiconNLPBackend, NLPBackend
from .models import NLPResult


MAX_REVIEW_CHARACTERS = 10_000


class ReviewNLPAnalyzer:
    def __init__(self, backend: NLPBackend) -> None:
        self._backend = backend

    async def analyze(
        self,
        review_text: str,
        *,
        timeout_seconds: float,
    ) -> NLPResult:
        """Analyze one review with cooperative timeout and cancellation.

        ``asyncio.CancelledError`` is intentionally not caught, so cancellation
        from FastAPI shutdown or a disconnected caller propagates immediately.
        """
        if not isinstance(review_text, str):
            raise TypeError("review_text must be a string")
        if not review_text.strip():
            raise ValueError("review_text must not be empty")
        if len(review_text) > MAX_REVIEW_CHARACTERS:
            raise ValueError(
                f"review_text must not exceed {MAX_REVIEW_CHARACTERS} characters"
            )
        if isinstance(timeout_seconds, bool) or not isinstance(
            timeout_seconds, (int, float)
        ):
            raise TypeError("timeout_seconds must be a number")
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be greater than zero")

        async with asyncio.timeout(timeout_seconds):
            result = await self._backend.analyze(review_text)
        if not isinstance(result, NLPResult):
            result = NLPResult.model_validate(result)
        return result


_default_analyzer = ReviewNLPAnalyzer(LexiconNLPBackend())


async def analyze(review_text: str, *, timeout_seconds: float) -> NLPResult:
    """Stable function requested by the AI Review service owner."""
    return await _default_analyzer.analyze(
        review_text,
        timeout_seconds=timeout_seconds,
    )

