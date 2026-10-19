"""Run from ai-service with uvicorn review_v1.app:app --no-access-log."""

import asyncio
import json
import logging
import math

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from .contracts import NLPResult, ReviewRequest, ReviewResponse
from .nlp import NLPUnavailable, ReviewNLP, UnavailableNLP
from .risk import RISK_VERSION, assess_risk
from .experimental_risk import RiskUnavailable

logger = logging.getLogger("review_v1")
MAX_REQUEST_BYTES = 64 * 1024
MAX_SERVICE_SECONDS = 8.0  # Reserve margin within Backend's usual 10 s budget.
MAX_IN_FLIGHT = 32  # Includes timed-out jobs still acknowledging cancellation.


class ServiceError(Exception):
    def __init__(self, status: int, code: str, retryable: bool):
        self.status, self.code, self.retryable = status, code, retryable


def unique_object(pairs: list[tuple]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def reject_constant(value: str):
    raise ValueError("Non-finite JSON constant")


def create_app(nlp: ReviewNLP | None = None, *, timeout_seconds: float = MAX_SERVICE_SECONDS,
               risk_adapter=None) -> FastAPI:
    if (isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, (int, float))
            or not math.isfinite(timeout_seconds) or not 0 < timeout_seconds <= MAX_SERVICE_SECONDS):
        raise ValueError("Service timeout must be within the Backend budget")
    adapter = nlp if nlp is not None else UnavailableNLP()
    service = FastAPI(title="WorkShop AI Review V1", debug=False)
    jobs: set[asyncio.Task] = set()
    capacity = MAX_IN_FLIGHT

    def finished(job: asyncio.Task) -> None:
        jobs.discard(job)
        if not job.cancelled():
            # Retrieve late exceptions without logging text or traceback.
            job.exception()

    async def process(request: Request, deadline: float) -> JSONResponse:
        if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
            raise ServiceError(415, "JSON_REQUIRED", False)
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > MAX_REQUEST_BYTES:
                raise ServiceError(413, "REQUEST_TOO_LARGE", False)
            raw.extend(chunk)
        try:
            body = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object,
                              parse_constant=reject_constant)
            payload = ReviewRequest.model_validate(body)
        except (ValueError, UnicodeError, RecursionError):
            # Never expose Pydantic errors: their `input` includes review text.
            raise ServiceError(422, "INVALID_CONTRACT_REQUEST", False) from None

        remaining = deadline - asyncio.get_running_loop().time()
        if remaining <= 0:
            raise ServiceError(504, "ANALYSIS_TIMEOUT", True)
        try:
            result = await adapter.analyze(payload.reviewText, timeout_seconds=remaining)
        except NLPUnavailable:
            raise ServiceError(503, "NLP_UNAVAILABLE", True) from None
        try:
            # Revalidate even constructed model instances from external adapters.
            # Do not serialize an unvalidated model: Pydantic warnings can
            # include sensitive values from invalid constructed fields.
            raw_result = dict(result.__dict__) if isinstance(result, NLPResult) else result
            if isinstance(result, NLPResult) and result.__pydantic_extra__:
                raw_result.update(result.__pydantic_extra__)
            analysis = NLPResult.model_validate(
                raw_result
            )
        except (ValidationError, ValueError, TypeError):
            raise ServiceError(502, "INVALID_NLP_OUTPUT", True) from None
        if risk_adapter is None:
            risk, risk_version = assess_risk(payload), RISK_VERSION
        else:
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                raise ServiceError(504, "ANALYSIS_TIMEOUT", True)
            try:
                risk = await risk_adapter.assess(payload, timeout_seconds=remaining)
                risk_version = risk_adapter.version
            except RiskUnavailable:
                raise ServiceError(503, "RISK_UNAVAILABLE", True) from None
        try:
            response = ReviewResponse(
                contractVersion="1.0", reviewId=payload.reviewId,
                sentiment=analysis.sentiment, sentimentScore=analysis.sentimentScore,
                complaints=analysis.complaints, strengths=analysis.strengths,
                fakeRiskScore=risk.score, suspicious=risk.suspicious,
                suspiciousReasons=list(risk.reasons),
                modelVersion=f"{risk_version}/{analysis.modelVersion}",
            )
            # Serialize validated output inside the guarded execution boundary.
            return JSONResponse(content=response.model_dump(mode="json"))
        except (ValidationError, ValueError, TypeError):
            raise ServiceError(502, "INVALID_NLP_OUTPUT", True) from None

    @service.post("/ai/reviews/analyze", response_model=ReviewResponse)
    async def analyze_review(request: Request):
        job = None
        try:
            if len(jobs) >= capacity:
                raise ServiceError(503, "SERVICE_BUSY", True)
            loop = asyncio.get_running_loop()
            deadline = loop.time() + timeout_seconds
            job = asyncio.create_task(process(request, deadline))
            jobs.add(job)
            job.add_done_callback(finished)
            done, _ = await asyncio.wait({job}, timeout=max(0, deadline - loop.time()))
            # wait_for can accept a late success when an adapter swallows
            # cancellation. Do not wait for cancellation acknowledgement here.
            if not done or loop.time() >= deadline:
                job.cancel()
                raise ServiceError(504, "ANALYSIS_TIMEOUT", True)
            if job.cancelled():
                raise ServiceError(503, "ANALYSIS_UNAVAILABLE", True)
            return job.result()
        except asyncio.CancelledError:
            if job is not None:
                job.cancel()
            raise  # Propagate caller/server cancellation, never turn it into 503.
        except ServiceError as error:
            failure = error
        except TimeoutError:
            failure = ServiceError(504, "ANALYSIS_TIMEOUT", True)
        except Exception:
            # Adapter exceptions may contain customer text: no traceback/string.
            failure = ServiceError(503, "ANALYSIS_UNAVAILABLE", True)
        logger.warning("review_v1 error code=%s", failure.code)
        return JSONResponse(
            status_code=failure.status,
            content={"code": failure.code, "retryable": failure.retryable},
            headers={"Retry-After": "30"} if failure.retryable else {},
        )

    return service


app = create_app()
