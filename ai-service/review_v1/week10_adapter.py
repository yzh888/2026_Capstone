"""Week 10 NLP only, behind Shuxuan's unchanged contract and HTTP boundary."""

import asyncio
import math
from types import SimpleNamespace

from .contracts import NLPResult, bounded_text
from .lexicon_adapter import Personnel1LexiconAdapter, _consume_completion
from .nlp import NLPUnavailable
from .personnel1_week10.backends import LexiconNLPBackend
from .personnel1_week10.openai_backend import OpenAINLPBackend, OpenAIReviewOutput


def convert_result(result) -> NLPResult:
    return NLPResult(sentiment=result.sentiment, sentimentScore=result.sentiment_score,
                     complaints=list(result.complaints), strengths=list(result.strengths),
                     modelVersion=result.model_version)


class Week10OfflineAdapter(Personnel1LexiconAdapter):
    """Reuse actual unfinished-worker accounting; never call lexicon on ASGI loop."""

    @staticmethod
    def _compute(review_text):
        return convert_result(asyncio.run(LexiconNLPBackend().analyze(review_text)))


class _ValidatedResponses:
    def __init__(self, client):
        self._client = client

    async def parse(self, **kwargs):
        # Bound model generation. The outer service deadline also covers this call.
        response = await self._client.responses.parse(**kwargs, max_output_tokens=512)
        parsed = getattr(response, "output_parsed", None)
        if parsed is None:
            return response  # Personnel 1's original refusal/error path.
        if isinstance(parsed, OpenAIReviewOutput):
            raw = dict(parsed.__dict__)
            if parsed.__pydantic_extra__:
                raw.update(parsed.__pydantic_extra__)
        elif isinstance(parsed, dict):
            raw = dict(parsed)
        else:
            raise ValueError("Invalid structured NLP result")
        for name in ("complaints", "strengths"):
            values = raw.get(name)
            if type(values) not in (list, tuple) or len(values) > 20:
                raise ValueError("Invalid structured aspect array")
            raw[name] = tuple(values)
        # Revalidate even preconstructed model instances; reject coercion of
        # strings/bools to scores. Do not serialize invalid values or warn/log.
        validated = OpenAIReviewOutput.model_validate(raw, strict=True)
        return SimpleNamespace(output_parsed=validated)


class Week10HostedAdapter:
    """Native async hosted adapter; no implicit fallback after provider failure.

    Actual jobs keep their capacity until done, even if cancellation is ignored.
    Only one ASGI event loop may use an instance and its async client.
    """

    def __init__(self, *, model="gpt-4o-mini", client=None, max_in_flight=2):
        if type(max_in_flight) is not int or not 1 <= max_in_flight <= 32:
            raise ValueError("Invalid NLP concurrency limit")
        if not isinstance(model, str):
            raise ValueError("Invalid model configuration")
        model = model.strip()
        bounded_text(f"openai:{model}:review-nlp-v1", 80)
        if not model:
            raise ValueError("Invalid model configuration")
        self._owned_client = client is None
        if client is None:
            from openai import AsyncOpenAI
            # No SDK retries outside the shared 8-second service budget.
            client = AsyncOpenAI(timeout=8.0, max_retries=0)
        self._client = client
        proxy = SimpleNamespace(responses=_ValidatedResponses(client))
        self._backend = OpenAINLPBackend(model=model, client=proxy, redact_contacts=True)
        self._limit = max_in_flight
        self._jobs = set()
        self._loop = None
        self._closed = False
        self._closing = None

    @property
    def unfinished_count(self):
        return len(self._jobs)

    def _finished(self, job):
        self._jobs.discard(job)
        _consume_completion(job)

    async def analyze(self, review_text, *, timeout_seconds):
        # Share the existing offline boundary's strict text/budget rules without
        # creating a worker or coercing review text.
        if not isinstance(review_text, str):
            raise TypeError("Review text must be a string")
        bounded_text(review_text, 5000, trim=False)
        if (isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, (int, float))
                or not math.isfinite(timeout_seconds) or timeout_seconds <= 0):
            raise ValueError("Timeout must be positive and finite")
        loop = asyncio.get_running_loop()
        if self._loop is None:
            self._loop = loop
        if self._loop is not loop or self._closed or len(self._jobs) >= self._limit:
            raise NLPUnavailable()
        deadline = loop.time() + timeout_seconds
        job = asyncio.create_task(self._backend.analyze(review_text))
        self._jobs.add(job)
        job.add_done_callback(self._finished)
        try:
            done, _ = await asyncio.wait({job}, timeout=max(0, deadline - loop.time()))
            if not done or loop.time() >= deadline:
                job.cancel()
                raise TimeoutError() from None
            return convert_result(job.result())
        except asyncio.CancelledError:
            job.cancel()
            raise

    async def aclose(self, *, timeout_seconds=2.0):
        if (isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, (int, float))
                or not math.isfinite(timeout_seconds) or timeout_seconds < 0):
            raise ValueError("Shutdown timeout must be finite and nonnegative")
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout_seconds
        self._closed = True
        jobs = set(self._jobs)
        for job in jobs:
            job.cancel()
        if jobs:
            _, pending = await asyncio.wait(jobs, timeout=max(0, deadline - loop.time()))
            if pending:
                return False
        if self._owned_client:
            if self._closing is None:
                self._closing = asyncio.create_task(self._client.close())
                self._closing.add_done_callback(_consume_completion)
            done, _ = await asyncio.wait({self._closing}, timeout=max(0, deadline - loop.time()))
            if not done:
                self._closing.cancel()
                return False
            if self._closing.cancelled() or self._closing.exception() is not None:
                return False
        return True
