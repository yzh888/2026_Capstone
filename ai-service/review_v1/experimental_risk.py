"""Opt-in research evidence indicators. No trained fraud probabilities or I/O at inference."""

import asyncio
from concurrent.futures import Future, ThreadPoolExecutor
import hashlib
import json
import math
from pathlib import Path
import re
import threading
import unicodedata

from .contracts import Ratings, ReviewRequest, Signals
from .risk import RiskAssessment

ARTIFACT = Path(__file__).with_name("risk_artifacts") / "experimental_v1.json"
ARTIFACT_SHA256 = "4a6bb6029f1e64a288a03f78a12c7ee9d559a271e61fb8050588e659e783caf5"
REASONS = (
    "Experimental: bounded first-person wording self-reports a paid review without service use; unverified statement, not proof of fraud.",
    "Experimental: review-writing instruction and provider placeholder co-occur; template anomaly, not proof of fraud.",
)
# Entire clauses only: quoted, negated, conditional and third-party prefixes
# cannot satisfy these patterns. This is a deliberately narrow grammar, NOT
# arbitrary intent, sarcasm, quotation scope or multilingual understanding.
ADMISSIONS = tuple(re.compile(pattern) for pattern in (
    r"i was paid to (?:write|post) this review without (?:using|receiving) (?:the|this|any) service",
    r"i (?:have )?never used (?:this|the) service but (?:i )?was paid to (?:write|post) (?:this review|five stars|a five star review)",
))
PLACEHOLDERS = ("[insert company name]", "[provider name]", "<provider_name>")
INSTRUCTIONS = ("write a five star review", "post a five star review")


class RiskUnavailable(Exception):
    """Only fixed error codes cross the HTTP/log boundary."""


class ExperimentalRisk:
    """Two hand-authored signal weights, frozen by a reviewed artifact digest.

    Only reviewText is used. Other available metadata is intentionally ignored:
    it cannot establish review-specific deception. Scores express engineered
    research evidence strength, not probability. Zero means no matched rules.
    """

    def __init__(self, *, artifact_path: Path = ARTIFACT):
        try:
            with Path(artifact_path).open("rb") as stream:
                raw = stream.read(4097)
            if len(raw) > 4096 or hashlib.sha256(raw).hexdigest() != ARTIFACT_SHA256:
                raise RiskUnavailable()
            artifact = json.loads(raw)
            self.version = artifact["version"]
            self._admission_weight = artifact["weights"]["self_reported_commissioned_nonuse"]
            self._template_weight = artifact["weights"]["instruction_placeholder_pair"]
            self._cutoff = artifact["research_advisory_cutoff"]
        except Exception:
            raise RiskUnavailable() from None

    def assess(self, request: ReviewRequest) -> RiskAssessment:
        # Revalidate independently supplied instances, including model_construct.
        # Never serialize unchecked models: serializer warnings may include
        # private values. Validate raw fields, including constructed children.
        raw = dict(request.__dict__)
        if request.__pydantic_extra__:
            raw.update(request.__pydantic_extra__)
        for name in ("ratings", "signals"):
            child = raw.get(name)
            if isinstance(child, (Ratings, Signals)):
                raw[name] = dict(child.__dict__)
                if child.__pydantic_extra__:
                    raw[name].update(child.__pydantic_extra__)
        request = ReviewRequest.model_validate(raw)
        text = unicodedata.normalize("NFKC", request.reviewText).casefold()
        clauses = [" ".join(clause.split()) for clause in re.split(r"[.!?;\n\r。！？；]+", text)]
        # Abstain on quoted text, including multiline quotations. Prefer a
        # false negative to assigning a reported/fictional quote to its author.
        quoted = any(mark in text for mark in ('"', "'", "“", "”", "‘", "’", "«", "»"))
        admission = not quoted and any(pattern.fullmatch(clause) for clause in clauses for pattern in ADMISSIONS)
        compact = " ".join(text.split())
        template = any(item in compact for item in PLACEHOLDERS) and any(item in compact for item in INSTRUCTIONS)
        score = min(1.0, self._admission_weight * admission + self._template_weight * template)
        reasons = tuple(reason for signal, reason in zip((admission, template), REASONS) if signal)
        return RiskAssessment(score, score >= self._cutoff, reasons, "not_used")


def _consume(future):
    if not future.cancelled():
        future.exception()  # Retrieve without exposing inputs/results/errors.


def _budget(value, *, allow_zero=False):
    if (type(value) not in (int, float) or not math.isfinite(value)
            or value < 0 or (not allow_zero and value == 0)):
        raise ValueError("Invalid risk execution budget")


class BoundedRisk:
    """No waiting work queue; cancellation never releases an unfinished slot.

    Two threads by default, only for the bounded 5000 UTF-16 unit rules above.
    Threads cannot forcibly terminate stuck computations; shutdown is bounded
    and reports False while actual work remains. No default asyncio executor.
    """

    def __init__(self, model: ExperimentalRisk, *, max_workers=2):
        if type(max_workers) is not int or not 1 <= max_workers <= 32:
            raise ValueError("Invalid risk worker count")
        self.version = model.version
        self._model = model
        self._limit = max_workers
        self._lock = threading.Lock()
        self._unfinished: set[Future] = set()
        self._closed = False
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="review-risk")

    @property
    def unfinished_count(self):
        with self._lock:
            return len(self._unfinished)

    def _finished(self, future):
        with self._lock:
            self._unfinished.discard(future)

    async def assess(self, request: ReviewRequest, *, timeout_seconds: float):
        _budget(timeout_seconds)
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout_seconds
        with self._lock:
            if self._closed or len(self._unfinished) >= self._limit:
                raise RiskUnavailable()
            job = self._executor.submit(self._model.assess, request)
            self._unfinished.add(job)
        job.add_done_callback(self._finished)
        future = asyncio.wrap_future(job)
        future.add_done_callback(_consume)
        done, _ = await asyncio.wait({future}, timeout=max(0, deadline - loop.time()))
        if not done or loop.time() >= deadline:
            raise TimeoutError() from None
        return future.result()

    async def aclose(self, *, timeout_seconds=2.0):
        _budget(timeout_seconds, allow_zero=True)
        with self._lock:
            self._closed = True
            jobs = tuple(self._unfinished)
        self._executor.shutdown(wait=False, cancel_futures=False)
        if not jobs:
            return True
        futures = {asyncio.wrap_future(job) for job in jobs}
        for future in futures:
            future.add_done_callback(_consume)
        _, pending = await asyncio.wait(futures, timeout=timeout_seconds)
        return not pending


class UnavailableRisk:
    version = "risk-unavailable"

    async def assess(self, request, *, timeout_seconds):
        raise RiskUnavailable()
