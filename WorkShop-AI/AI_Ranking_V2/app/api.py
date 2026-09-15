"""Internal FastAPI router for Personnel 2 provider ranking."""

from fastapi import APIRouter, HTTPException, status

from app.recommendation import recommend_v2
from app.schemas import RankProvidersRequest, RankingResult


router = APIRouter(prefix="/ai", tags=["Internal provider ranking"])

RANK_REQUEST_EXAMPLE = {
    "job_request": {
        "request_id": "REQ-2026-00042",
        "category": "plumbing",
        "latitude": -33.8688,
        "longitude": 151.2093,
        "budget_min": 100.0,
        "budget_max": 250.0,
        "preferred_date": "2026-09-12",
        "preferred_time": "09:00-12:00",
        "urgency": "normal",
    },
    "provider_candidates": [
        {
            "provider_id": "P001",
            "name": "Harbour Pipeworks",
            "category": "plumbing",
            "latitude": -33.8688,
            "longitude": 151.2093,
            "service_radius_km": 25.0,
            "price_min": 120.0,
            "price_max": 280.0,
            "rating": 4.8,
            "available": True,
            "available_slots": [
                {
                    "date": "2026-09-12",
                    "start_time": "09:00",
                    "end_time": "14:00",
                }
            ],
            "verified": True,
            "experience_years": 12.0,
            "semantic_score": 0.94,
        }
    ],
    "k": 3,
    "require_availability": True,
}

RANK_RESPONSE_EXAMPLE = [
    {
        "provider_id": "P001",
        "name": "Harbour Pipeworks",
        "rank": 1,
        "final_score": 0.9642857142857143,
        "factor_scores": {
            "semantic": 0.94,
            "location": 1.0,
            "availability": 1.0,
            "rating": 0.96,
            "price": 0.862857142857143,
            "experience": 1.0,
            "verification": 1.0,
        },
        "distance_km": 0.0,
        "location_score": 1.0,
        "ranking_reasons": [
            "High semantic relevance",
            "Within service area (0.0 km away)",
            "Available at the requested time",
            "Price closely fits the requested budget",
            "Highly rated and verified provider",
        ],
    }
]


@router.post(
    "/rank-providers",
    response_model=list[RankingResult],
    status_code=status.HTTP_200_OK,
    summary="Rank structured provider candidates",
    description=(
        "Internal Personnel 1 → Personnel 2 boundary. Accepts an already "
        "structured job and candidates with upstream semantic scores. Personnel "
        "2 applies filtering, V2 factor scoring, weighted ordering, and final Top-K."
    ),
    response_description="Personnel 2's final ordered Top-K; empty when none qualify.",
    responses={
        200: {
            "description": "Final Top-K ranked by Personnel 2.",
            "content": {"application/json": {"example": RANK_RESPONSE_EXAMPLE}},
        },
        422: {
            "description": "Request or candidate validation failed.",
        },
    },
    openapi_extra={
        "requestBody": {
            "content": {
                "application/json": {
                    "example": RANK_REQUEST_EXAMPLE,
                }
            }
        }
    },
)
def rank_providers(payload: RankProvidersRequest) -> list[RankingResult]:
    """Delegate validated API input directly to the V2 ranking engine."""
    try:
        return recommend_v2(
            payload.job_request,
            payload.provider_candidates,
            k=payload.k,
            require_availability=payload.require_availability,
        )
    except ValueError as exc:
        # V2 validates preferred-time syntax when slot matching is needed.
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc
