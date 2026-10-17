"""Public asynchronous NLP boundary agreed with the AI Review service owner."""

from __future__ import annotations

import asyncio
import os
from functools import lru_cache

from .backends import LexiconNLPBackend, NLPBackend
from .errors import NLPConfigurationError
from .models import NLPResult


MAX_REVIEW_CHARACTERS = 10_000


class ReviewNLPAnalyzer:
    def __init__(self, backend: NLPBackend) -> None:
        self._backend = backend

    @property
    def backend_name(self) -> str:
        return self._backend.backend_name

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


def _boolean_from_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    normalized = raw.strip().casefold()
    if normalized in {"true", "1", "yes", "on"}:
        return True
    if normalized in {"false", "0", "no", "off"}:
        return False
    raise NLPConfigurationError(f"{name} must be true or false")


def create_analyzer_from_env() -> ReviewNLPAnalyzer:
    """Create the configured backend without silently changing providers."""

    backend_name = os.getenv("AI_REVIEW_NLP_BACKEND", "lexicon").strip().casefold()
    if backend_name == "lexicon":
        return ReviewNLPAnalyzer(LexiconNLPBackend())
    if backend_name == "openai":
        from .openai_backend import OpenAINLPBackend

        model = os.getenv("AI_REVIEW_OPENAI_MODEL", "gpt-4o-mini")
        redact_contacts = _boolean_from_env(
            "AI_REVIEW_REDACT_CONTACT_DETAILS", True
        )
        return ReviewNLPAnalyzer(
            OpenAINLPBackend(model=model, redact_contacts=redact_contacts)
        )
    raise NLPConfigurationError(
        "AI_REVIEW_NLP_BACKEND must be one of: lexicon, openai"
    )


@lru_cache(maxsize=1)
def get_default_analyzer() -> ReviewNLPAnalyzer:
    return create_analyzer_from_env()


def reset_default_analyzer() -> None:
    """Clear cached configuration; intended for tests and controlled reloads."""

    get_default_analyzer.cache_clear()


async def analyze(review_text: str, *, timeout_seconds: float) -> NLPResult:
    """Stable function requested by the AI Review service owner."""
    return await get_default_analyzer().analyze(
        review_text,
        timeout_seconds=timeout_seconds,
    )
