"""Standalone FastAPI wrapper for Backend Contract 1.0."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, HTTPException, Request, status

from .contract import ReviewAnalysisRequest, ReviewAnalysisResponse
from .errors import NLPConfigurationError
from .models import NLPResult
from .openai_backend import OpenAIBackendError
from .risk import calculate_fake_risk
from .service import analyze, get_default_analyzer


Analyzer = Callable[..., Awaitable[NLPResult]]


def _bounded_float_from_env(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = float(raw.strip())
    except ValueError as exc:
        raise RuntimeError(f"{name} must be a number") from exc
    if not 0 <= value <= 1:
        raise RuntimeError(f"{name} must be between 0 and 1")
    return value


def _positive_float_from_env(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = float(raw.strip())
    except ValueError as exc:
        raise RuntimeError(f"{name} must be a number") from exc
    if value <= 0:
        raise RuntimeError(f"{name} must be greater than zero")
    return value


def create_app(*, analyzer: Analyzer = analyze) -> FastAPI:
    app = FastAPI(
        title="WorkShop AI Review Service",
        version="1.0.0",
        summary="NLP and fake-review risk analysis for saved customer reviews.",
    )
    app.state.analyzer = analyzer

    @app.get("/health")
    async def health() -> dict[str, str]:
        backend = "injected"
        if analyzer is analyze:
            try:
                backend = get_default_analyzer().backend_name
            except (NLPConfigurationError, ValueError):
                return {
                    "status": "misconfigured",
                    "contractVersion": "1.0",
                    "backend": "unavailable",
                }
        return {
            "status": "ok",
            "contractVersion": "1.0",
            "backend": backend,
        }

    @app.post(
        "/analyze",
        response_model=ReviewAnalysisResponse,
        response_model_by_alias=True,
        status_code=status.HTTP_200_OK,
    )
    async def analyze_review(
        payload: ReviewAnalysisRequest,
        request: Request,
    ) -> ReviewAnalysisResponse:
        timeout_seconds = _positive_float_from_env("AI_REVIEW_NLP_TIMEOUT_SECONDS", 8.0)
        threshold = _bounded_float_from_env("AI_REVIEW_RISK_THRESHOLD", 0.7)
        try:
            nlp = await request.app.state.analyzer(
                payload.review_text,
                timeout_seconds=timeout_seconds,
            )
        except TimeoutError as exc:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail={"code": "NLP_TIMEOUT", "message": "The NLP model timed out."},
            ) from exc
        except asyncio.CancelledError:
            raise
        except NLPConfigurationError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "NLP_NOT_CONFIGURED",
                    "message": "The configured NLP backend is not available.",
                },
            ) from exc
        except OpenAIBackendError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail={
                    "code": "NLP_PROVIDER_ERROR",
                    "message": "The configured NLP provider failed.",
                },
            ) from exc
        except (TypeError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "NLP_INVALID_INPUT", "message": str(exc)},
            ) from exc

        risk = calculate_fake_risk(payload, nlp)
        return ReviewAnalysisResponse.combine(
            payload,
            nlp,
            risk,
            threshold=threshold,
        )

    return app


app = create_app()
