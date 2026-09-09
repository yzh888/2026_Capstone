"""Standalone development app for the internal Personnel 2 router."""

from fastapi import FastAPI

from app.api import router as ranking_router


app = FastAPI(
    title="CS-23 Personnel 2 Ranking API",
    summary="Internal candidate filtering and final Top-K ranking.",
    version="2.0.0",
)
app.include_router(ranking_router)
