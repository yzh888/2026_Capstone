"""Opt-in Week 10 composition; default mode is explicitly offline lexicon.

uvicorn review_v1.week10_app:app --host 127.0.0.1 --no-access-log
Hosted mode requires separately approved SDK, credentials and privacy readiness.
"""

from contextlib import asynccontextmanager
import logging
import os

from .app import create_app
from .nlp import UnavailableNLP
from .week10_adapter import Week10HostedAdapter, Week10OfflineAdapter
from .experimental_risk import BoundedRisk, ExperimentalRisk, UnavailableRisk


def create_week10_app(*, mode=None, model=None, client=None, risk_mode=None):
    selected = mode if mode is not None else os.getenv("AI_REVIEW_NLP_BACKEND", "lexicon")
    try:
        if not isinstance(selected, str):
            raise ValueError("Invalid NLP backend configuration")
        selected = selected.strip().casefold()
        if selected == "lexicon":
            adapter = Week10OfflineAdapter()
        elif selected == "openai":
            # Integrated hosted mode always masks contacts; cannot disable it.
            adapter = Week10HostedAdapter(
                model=os.getenv("AI_REVIEW_OPENAI_MODEL", "gpt-4o-mini") if model is None else model,
                client=client)
        else:
            raise ValueError("Unknown NLP backend")
    except Exception:
        # No credentials, SDK diagnostics or configuration values enter logs.
        selected = "unavailable"
        adapter = UnavailableNLP()
    selected_risk = risk_mode if risk_mode is not None else os.getenv("AI_REVIEW_RISK_MODE", "disabled")
    try:
        if not isinstance(selected_risk, str):
            raise ValueError("Invalid risk mode")
        selected_risk = selected_risk.strip().casefold()
        if selected_risk == "experimental_v1":
            risk_adapter = BoundedRisk(ExperimentalRisk())
        elif selected_risk == "disabled":
            risk_adapter = None
        else:
            raise ValueError("Invalid risk mode")
    except Exception:
        selected_risk, risk_adapter = "unavailable", UnavailableRisk()
    service = create_app(adapter, risk_adapter=risk_adapter)
    service.state.nlp_backend = selected  # Internal observability, no wire fields.
    service.state.risk_mode = selected_risk
    original_lifespan = service.router.lifespan_context

    @asynccontextmanager
    async def lifespan(app):
        logging.getLogger("review_v1").info("review_v1 NLP backend=%s", selected)
        try:
            async with original_lifespan(app):
                yield
        finally:
            if hasattr(risk_adapter, "aclose") and not await risk_adapter.aclose():
                logging.getLogger("review_v1").warning("review_v1 risk shutdown incomplete")
            if hasattr(adapter, "aclose") and not await adapter.aclose():
                logging.getLogger("review_v1").warning("review_v1 NLP shutdown incomplete")

    service.router.lifespan_context = lifespan
    return service


app = create_week10_app()
