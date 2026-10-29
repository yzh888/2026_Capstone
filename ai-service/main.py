import re
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel
from providers import PROVIDERS
# from embeddings import semantic_search
from embeddings import semantic_search, score_candidate_texts

from schemas import IntegratedRecommendationRequest, RankingResult
from v2_client import rank_with_v2
from demand_forecasting.forecast import catalogue as demand_catalogue
from demand_forecasting.forecast import forecast as build_demand_forecast

app = FastAPI()


# The data format submitted by the user
class JobRequest(BaseModel):
    text: str


class CandidateScoresRequest(BaseModel):
    text: str
    candidate_texts: list[str]


#The structured result format returned by the backend
class ParsedJobRequest(BaseModel):
    original_text: str
    service_category: str
    urgency: str
    location: str | None
    budget: float | None
    preferred_time: str | None
    status: str


class Provider(BaseModel):
    id: str
    name: str
    category: str
    location: str
    description: str
    rating: float
class SemanticSearchProvider(Provider):
    similarity_score: float


class HybridRecommendationProvider(Provider):
    similarity_score: float
    match_score: float
    recommendation_reason: str


class HybridRecommendationResponse(BaseModel):
    parsed_request: ParsedJobRequest
    method: str
    needs_clarification: bool
    message: str
    recommendations: list[HybridRecommendationProvider]


SEMANTIC_CONFIDENCE_THRESHOLD = 0.35

# 识别服务类别
def detect_service_category(text: str) -> str:
    lower_text = text.lower()

    if any(word in lower_text for word in ["sink", "pipe", "leak", "plumber"]):
        return "Plumbing"

    if any(word in lower_text for word in ["electric", "light", "socket", "wiring"]):
        return "Electrical"

    if any(word in lower_text for word in ["clean", "cleaning", "housework"]):
        return "Cleaning"

    return "Other"


# Identify the level of urgency
def detect_urgency(text: str) -> str:
    lower_text = text.lower()

    urgent_words = [
        "urgent",
        "emergency",
        "immediately",
        "as soon as possible",
        "asap"
    ]

    if any(word in lower_text for word in urgent_words):
        return "High"

    return "Normal"


# location
def detect_location(text: str) -> str | None:
    lower_text = text.lower()

    locations = [
        "Sydney",
        "Parramatta",
        "Chatswood",
        "Burwood",
        "Strathfield"
    ]

    for location in locations:
        if location.lower() in lower_text:
            return location

    return None


# budget
def detect_budget(text: str) -> float | None:
    match = re.search(r"\$\s*(\d+(?:\.\d{1,2})?)", text)

    if match:
        return float(match.group(1))

    return None


# user preferences time
def detect_preferred_time(text: str) -> str | None:
    lower_text = text.lower()

    time_options = {
        "today": "Today",
        "tomorrow": "Tomorrow",
        "this weekend": "This Weekend",
        "weekend": "Weekend",
        "morning": "Morning",
        "afternoon": "Afternoon",
        "evening": "Evening"
    }

    for keyword, result in time_options.items():
        if keyword in lower_text:
            return result

    return None

def find_matching_providers(
    category: str,
    location: str | None
) -> list[dict]:
    category_matches = []

    for provider in PROVIDERS:
        if provider["category"] == category:
            category_matches.append(provider)

    if location:
        location_matches = []

        for provider in category_matches:
            if provider["location"].lower() == location.lower():
                location_matches.append(provider)

        if location_matches:
            return sorted(
                location_matches,
                key=lambda provider: provider["rating"],
                reverse=True
            )[:3]

    return sorted(
        category_matches,
        key=lambda provider: provider["rating"],
        reverse=True
    )[:3]


def build_parsed_request(text: str) -> dict[str, Any]:
    """Convert a natural-language request into structured fields."""
    return {
        "original_text": text,
        "service_category": detect_service_category(text),
        "urgency": detect_urgency(text),
        "location": detect_location(text),
        "budget": detect_budget(text),
        "preferred_time": detect_preferred_time(text),
        "status": "parsed"
    }


def build_recommendation_reason(
    provider: dict,
    category: str,
    location: str | None,
    method: str
) -> str:
    reasons = []

    if category != "Other" and provider["category"] == category:
        reasons.append(f"offers {category.lower()} services")

    if location and provider["location"].lower() == location.lower():
        reasons.append(f"is located in {location}")

    if method == "semantic_fallback":
        reasons.append("has a service description relevant to the request")

    if not reasons:
        reasons.append("is semantically relevant to the request")

    return (
        f"{provider['name']} is recommended because it "
        + " and ".join(reasons)
        + f", with a rating of {provider['rating']:.1f}."
    )


def build_hybrid_recommendation(text: str) -> dict:
    """Combine rule-based filtering with semantic provider ranking."""
    parsed_request = build_parsed_request(text)
    category = parsed_request["service_category"]
    location = parsed_request["location"]

    # Score every provider semantically so recognised categories can still be
    # ranked by how closely their descriptions match the user's exact request.
    semantic_results = semantic_search(text, top_k=len(PROVIDERS))

    if category != "Other":
        method = "hybrid"
        candidates = [
            provider
            for provider in semantic_results
            if provider["category"] == category
        ]
    else:
        method = "semantic_fallback"
        candidates = semantic_results

    if not candidates:
        return {
            "parsed_request": parsed_request,
            "method": method,
            "needs_clarification": True,
            "message": "No suitable providers were found. Please provide more details.",
            "recommendations": []
        }

    if (
        method == "semantic_fallback"
        and candidates[0]["similarity_score"] < SEMANTIC_CONFIDENCE_THRESHOLD
    ):
        return {
            "parsed_request": parsed_request,
            "method": method,
            "needs_clarification": True,
            "message": (
                "The service type is unclear. Please describe the problem "
                "in more detail."
            ),
            "recommendations": []
        }

    ranked_candidates = []

    for provider in candidates:
        location_bonus = 0.0
        if location and provider["location"].lower() == location.lower():
            location_bonus = 0.15

        rating_score = provider["rating"] / 5
        match_score = (
            provider["similarity_score"] * 0.60
            + rating_score * 0.25
            + location_bonus
        )

        recommendation = provider.copy()
        recommendation["match_score"] = round(min(match_score, 1.0), 4)
        recommendation["recommendation_reason"] = build_recommendation_reason(
            provider=provider,
            category=category,
            location=location,
            method=method
        )
        ranked_candidates.append(recommendation)

    ranked_candidates.sort(
        key=lambda provider: provider["match_score"],
        reverse=True
    )

    return {
        "parsed_request": parsed_request,
        "method": method,
        "needs_clarification": False,
        "message": "Suitable providers were found.",
        "recommendations": ranked_candidates[:3]
    }


# Check whether the backend is operating normally
@app.get("/")
def home():
    return {"message": "WorkShop AI is running"}
@app.get("/providers", response_model=list[Provider])
def get_providers():
    return PROVIDERS

@app.post("/recommend-providers", response_model=list[Provider])
def recommend_providers(request: JobRequest):
    category = detect_service_category(request.text)
    location = detect_location(request.text)

    matches = find_matching_providers(category, location)

    return matches


# Receive and interpret the natural language requests from users
@app.post("/parse-request", response_model=ParsedJobRequest)
def parse_request(request: JobRequest):
    return build_parsed_request(request.text)


@app.post(
    "/semantic-recommendations",
    response_model=list[SemanticSearchProvider]
)
def semantic_recommendations(request: JobRequest):
    return semantic_search(request.text)


@app.post("/score-candidates")
def score_candidates(request: CandidateScoresRequest):
    if len(request.candidate_texts) > 100:
        raise HTTPException(status_code=422, detail="Too many candidates")
    return {"scores": score_candidate_texts(request.text, request.candidate_texts)}


@app.post(
    "/ai/recommendations",
    response_model=HybridRecommendationResponse
)
def hybrid_recommendations(request: JobRequest):
    return build_hybrid_recommendation(request.text)


@app.post(
    "/ai/integrated-recommendations",
    response_model=list[RankingResult],
)
def integrated_recommendations(
    request: IntegratedRecommendationRequest
):
    candidate_texts = [
        candidate.semantic_text
        for candidate in request.provider_candidates
    ]

    semantic_scores = score_candidate_texts(
        query=request.text,
        candidate_texts=candidate_texts,
    )

    ranked_candidates = []

    for candidate, semantic_score in zip(
        request.provider_candidates,
        semantic_scores,
    ):
        candidate_data = candidate.model_dump(
            mode="json",
            exclude={"semantic_text"},
        )

        candidate_data["semantic_score"] = semantic_score
        ranked_candidates.append(candidate_data)

    ranking_payload = {
        "job_request": request.job_request.model_dump(
            mode="json"
        ),
        "provider_candidates": ranked_candidates,
        "k": request.k,
        "require_availability": (
            request.require_availability
        ),
    }

    try:
        return rank_with_v2(ranking_payload)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=str(exc),
        ) from exc


@app.get("/ai/demand-forecast/catalogue")
def get_demand_forecast_catalogue():
    """Return categories and regions that the checked-in proxy can support."""
    return demand_catalogue()


@app.get("/ai/demand-forecast")
def get_demand_forecast(
    category: str = Query(min_length=1),
    region: str | None = None,
    days: int = Query(default=7, ge=1, le=30),
):
    try:
        return build_demand_forecast(category, region, days)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
