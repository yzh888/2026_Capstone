import copy
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


@pytest.fixture
def payload():
    providers_path = Path(__file__).resolve().parents[1] / "data" / "providers.json"
    providers = json.loads(providers_path.read_text(encoding="utf-8"))
    return {
        "job_request": {
            "request_id": "REQ-API-1",
            "category": "plumbing",
            "latitude": -33.8688,
            "longitude": 151.2093,
            "budget_min": 100,
            "budget_max": 250,
        },
        "provider_candidates": providers,
        "k": 3,
    }


def test_normal_top_three_request(payload):
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 200
    results = response.json()
    assert len(results) == 3
    assert [result["rank"] for result in results] == [1, 2, 3]
    assert [result["final_score"] for result in results] == sorted(
        [result["final_score"] for result in results], reverse=True
    )
    assert [result["provider_id"] for result in results] == [
        "P001", "P002", "P006"
    ]


def test_custom_top_k(payload):
    payload["k"] = 1
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 200
    assert len(response.json()) == 1
    assert response.json()[0]["rank"] == 1


@pytest.mark.parametrize("invalid_k", [0, -1, 1.5, True, "3"])
def test_invalid_k(payload, invalid_k):
    payload["k"] = invalid_k
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 422


def test_invalid_semantic_score(payload):
    payload["provider_candidates"][0]["semantic_score"] = 1.01
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 422
    assert "semantic_score" in response.text


def test_duplicate_provider_id(payload):
    duplicate = copy.deepcopy(payload["provider_candidates"][0])
    payload["provider_candidates"].append(duplicate)
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 422
    assert "provider_id values must be unique" in response.text


def test_no_matching_providers(payload):
    payload["job_request"]["category"] = "roofing"
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 200
    assert response.json() == []


def test_no_candidates_is_valid(payload):
    payload["provider_candidates"] = []
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 200
    assert response.json() == []


def test_all_candidates_filtered_by_availability(payload):
    for provider in payload["provider_candidates"]:
        provider["available"] = False
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.parametrize(
    "field,value",
    [("latitude", 90.1), ("longitude", -180.1)],
)
def test_invalid_job_coordinates(payload, field, value):
    payload["job_request"][field] = value
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 422
    assert field in response.text


def test_invalid_provider_price_range(payload):
    payload["provider_candidates"][0]["price_min"] = 500
    payload["provider_candidates"][0]["price_max"] = 100
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 422
    assert "price_min must not exceed price_max" in response.text


def test_missing_optional_fields_use_defaults():
    payload = {
        "job_request": {
            "category": "plumbing",
            "latitude": 0,
            "longitude": 0,
        },
        "provider_candidates": [
            {
                "provider_id": "P001",
                "name": "Minimal Provider",
                "category": "plumbing",
                "latitude": 0,
                "longitude": 0,
                "service_radius_km": 10,
                "price_min": 100,
                "price_max": 200,
                "rating": 4.5,
                "available": True,
                "verified": True,
                "experience_years": 5,
                "semantic_score": 0.8,
            }
        ],
    }
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 200
    assert len(response.json()) == 1


def test_correct_response_schema(payload):
    response = client.post("/ai/rank-providers", json=payload)
    result = response.json()[0]
    assert set(result) == {
        "provider_id",
        "name",
        "rank",
        "final_score",
        "factor_scores",
        "distance_km",
        "location_score",
        "ranking_reasons",
    }
    assert set(result["factor_scores"]) == {
        "semantic",
        "location",
        "availability",
        "rating",
        "price",
        "experience",
        "verification",
    }
    assert result["location_score"] == result["factor_scores"]["location"]
    assert result["ranking_reasons"]


def test_invalid_preferred_time_returns_422(payload):
    payload["job_request"]["preferred_time"] = "afternoon"
    response = client.post("/ai/rank-providers", json=payload)
    assert response.status_code == 422
    assert "preferred_time" in response.text


def test_openapi_exposes_only_internal_ranking_endpoint():
    schema = client.get("/openapi.json").json()
    assert "/ai/rank-providers" in schema["paths"]
    assert "/ai/recommendations" not in schema["paths"]
    operation = schema["paths"]["/ai/rank-providers"]["post"]
    assert operation["summary"] == "Rank structured provider candidates"
    assert "example" in operation["requestBody"]["content"]["application/json"]
    assert "example" in operation["responses"]["200"]["content"]["application/json"]
