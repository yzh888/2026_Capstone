import json
import math
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.recommendation import DEFAULT_WEIGHTS, RankingWeights, recommend
from app.recommendation.candidate_filter import (
    ALL_CATEGORIES,
    EARTH_RADIUS_KM,
    filter_candidates,
    haversine_distance_km,
)
from app.recommendation.ranking import weighted_score
from app.recommendation.scoring import (
    availability_score,
    calculate_factor_scores,
    experience_score,
    location_score,
    price_score,
    rating_score,
    semantic_score,
    verification_score,
)
from app.schemas import FactorScores, JobRequest, Provider, Recommendation


@pytest.fixture
def job():
    return JobRequest(
        category="plumbing", latitude=0, longitude=0, budget_min=100, budget_max=200
    )


@pytest.fixture
def make_provider():
    def make(**changes):
        fields = dict(
            provider_id="P001", name="Example Plumbing", category="plumbing",
            latitude=0, longitude=0, service_radius_km=20,
            price_min=100, price_max=200, rating=4.5, available=True,
            verified=True, experience_years=8, semantic_score=0.9,
        )
        fields.update(changes)
        return Provider(**fields)
    return make


def test_category_mismatch_removed(job, make_provider):
    assert filter_candidates(job, [make_provider(category="electrical")]) == []


def test_global_semantic_fallback_accepts_multiple_categories(make_provider):
    fallback_job = JobRequest(
        category=ALL_CATEGORIES,
        latitude=0,
        longitude=0,
    )
    plumbing = make_provider(provider_id="P001", category="plumbing")
    electrical = make_provider(provider_id="P002", category="electrician")

    assert filter_candidates(fallback_job, [plumbing, electrical]) == [
        plumbing,
        electrical,
    ]


def test_category_case_and_whitespace_normalized(job, make_provider):
    provider = make_provider(category=" Plumbing ")
    assert filter_candidates(job, [provider]) == [provider]


def test_service_radius_filters_distant_provider(job, make_provider):
    nearby = make_provider(longitude=0.01, service_radius_km=2)
    distant = make_provider(provider_id="P002", longitude=0.1, service_radius_km=2)
    assert filter_candidates(job, [nearby, distant]) == [nearby]


def test_service_radius_boundary_included(job, make_provider):
    distance = haversine_distance_km(0, 0, 0, 0.1)
    provider = make_provider(longitude=0.1, service_radius_km=distance)
    assert filter_candidates(job, [provider]) == [provider]
    assert calculate_factor_scores(job, provider).location == 0


def test_zero_radius_accepts_only_same_coordinate(job, make_provider):
    same = make_provider(service_radius_km=0)
    different = make_provider(provider_id="P002", service_radius_km=0, longitude=0.001)
    assert filter_candidates(job, [same, different]) == [same]
    assert calculate_factor_scores(job, same).location == 1


def test_unavailable_provider_filtered_by_default(job, make_provider):
    provider = make_provider(available=False)
    assert filter_candidates(job, [provider]) == []
    assert recommend(job, [provider]) == []


def test_availability_can_be_optional(job, make_provider):
    provider = make_provider(available=False)
    assert filter_candidates(job, [provider], require_availability=False) == [provider]
    result = recommend(job, [provider], require_availability=False)[0]
    assert result.factor_scores.availability == 0


def test_haversine_known_distances():
    assert haversine_distance_km(0, 0, 0, 0) == 0
    assert haversine_distance_km(0, 0, 0, 1) == pytest.approx(111.195, abs=0.001)
    assert haversine_distance_km(0, 0, 0, 180) == pytest.approx(math.pi * EARTH_RADIUS_KM)
    assert haversine_distance_km(0, 179.5, 0, -179.5) == pytest.approx(111.195, abs=0.001)


@pytest.mark.parametrize("rating,expected", [(0, 0), (2.5, 0.5), (4.8, 0.96), (5, 1)])
def test_rating_normalization(rating, expected):
    assert rating_score(rating) == pytest.approx(expected)


@pytest.mark.parametrize("distance,radius,expected", [
    (0, 20, 1), (5, 20, 0.75), (20, 20, 0), (30, 20, 0), (0, 0, 1), (1, 0, 0),
])
def test_location_normalization(distance, radius, expected):
    assert location_score(distance, radius) == pytest.approx(expected)


@pytest.mark.parametrize("prices,budget,expected", [
    ((120, 180), (100, 200), 1),
    ((180, 300), (100, 200), 1),
    ((200, 300), (100, 200), 1),
    ((250, 300), (100, 200), 0.75),
    ((40, 50), (100, 200), 0.75),
    ((500, 600), (100, 200), 0),
    ((500, 600), (None, None), 1),
    ((250, 300), (None, 200), 0.75),
    ((40, 50), (100, None), 0.5),
    ((250, 300), (100, None), 1),
    ((0, 0), (0, 0), 1),
    ((1, 10), (0, 0), 0),
    ((100, 100), (100, 100), 1),
])
def test_price_fit(prices, budget, expected):
    assert price_score(*prices, *budget) == pytest.approx(expected)


@pytest.mark.parametrize("years,expected", [(0, 0), (5, 0.5), (10, 1), (25, 1)])
def test_experience_normalization(years, expected):
    assert experience_score(years) == pytest.approx(expected)


@pytest.mark.parametrize("state,expected", [(False, 0), (True, 1)])
def test_boolean_scores(state, expected):
    assert availability_score(state) == expected
    assert verification_score(state) == expected


def test_semantic_score_passes_through():
    assert semantic_score(0.731) == 0.731


def test_weighted_score_known_result():
    factors = FactorScores(
        semantic=0.8, location=0.5, availability=1, rating=0.9,
        price=0.6, experience=0.4, verification=1,
    )
    assert weighted_score(factors) == pytest.approx(0.76)


def test_default_weights_and_validation():
    assert DEFAULT_WEIGHTS.model_dump() == {
        "semantic": 0.30, "location": 0.20, "availability": 0.20,
        "rating": 0.10, "price": 0.10, "experience": 0.05, "verification": 0.05,
    }
    assert sum(DEFAULT_WEIGHTS.model_dump().values()) == pytest.approx(1)
    with pytest.raises(ValidationError, match="sum to 1"):
        RankingWeights(semantic=0.4)
    with pytest.raises(ValidationError):
        DEFAULT_WEIGHTS.semantic = 0.4


@pytest.mark.parametrize("value", [-0.1, 1.1, float("nan"), float("inf")])
def test_invalid_weight_rejected(value):
    with pytest.raises(ValidationError):
        RankingWeights(semantic=value)


def test_custom_weights_control_final_ranking(job, make_provider):
    providers = [
        make_provider(provider_id="P001", semantic_score=1, rating=1),
        make_provider(provider_id="P002", semantic_score=0, rating=5),
    ]
    assert recommend(job, providers)[0].provider_id == "P001"
    weights = RankingWeights(
        semantic=0, location=0, availability=0, rating=1,
        price=0, experience=0, verification=0,
    )
    results = recommend(job, providers, weights=weights)
    assert [r.provider_id for r in results] == ["P002", "P001"]
    assert [r.final_score for r in results] == pytest.approx([1, 0.2])


def test_results_sorted_by_score_and_ranked(job, make_provider):
    providers = [
        make_provider(provider_id="P001", semantic_score=0.2),
        make_provider(provider_id="P002", semantic_score=0.9),
        make_provider(provider_id="P003", semantic_score=0.5),
    ]
    results = recommend(job, providers)
    assert [r.provider_id for r in results] == ["P002", "P003", "P001"]
    assert [r.final_score for r in results] == sorted(
        [r.final_score for r in results], reverse=True
    )
    assert [r.rank for r in results] == [1, 2, 3]
    assert [r.model_dump() for r in results] == [
        r.model_dump() for r in recommend(job, reversed(providers))
    ]


def test_ties_are_deterministic(job, make_provider):
    providers = [make_provider(provider_id="P002"), make_provider(provider_id="P001")]
    assert [r.provider_id for r in recommend(job, providers)] == ["P001", "P002"]


@pytest.mark.parametrize("k", [1, 2, 3, 10])
def test_top_k_limit(job, make_provider, k):
    providers = [make_provider(provider_id=f"P{i}") for i in range(3)]
    results = recommend(job, providers, k=k)
    assert len(results) == min(k, len(providers))
    assert len(results) <= k


@pytest.mark.parametrize("k", [0, -1, 1.5, True])
def test_invalid_k_rejected(job, k):
    with pytest.raises(ValueError, match="positive integer"):
        recommend(job, [], k=k)


def test_empty_and_duplicate_inputs(job, make_provider):
    assert recommend(job, []) == []
    with pytest.raises(ValueError, match="unique"):
        recommend(job, [make_provider(), make_provider()])


@pytest.mark.parametrize("changes", [
    {"rating": 5.1}, {"rating": -1}, {"semantic_score": 1.1},
    {"semantic_score": -0.1}, {"semantic_score": float("nan")},
    {"latitude": 91}, {"longitude": -181}, {"service_radius_km": -1},
    {"price_min": 201}, {"price_max": float("inf")}, {"experience_years": -1},
    {"category": "   "},
])
def test_invalid_provider_inputs_rejected(make_provider, changes):
    with pytest.raises(ValidationError):
        make_provider(**changes)


def test_semantic_input_is_required(make_provider):
    fields = make_provider().model_dump()
    del fields["semantic_score"]
    with pytest.raises(ValidationError, match="semantic_score"):
        Provider(**fields)


@pytest.mark.parametrize("changes", [
    {"budget_min": 201}, {"budget_min": -1}, {"budget_max": float("nan")},
    {"latitude": float("inf")}, {"longitude": 181}, {"urgency": "unknown"},
])
def test_invalid_job_inputs_rejected(job, changes):
    fields = job.model_dump()
    fields.update(changes)
    with pytest.raises(ValidationError):
        JobRequest(**fields)


def test_extreme_valid_factor_scores(job, make_provider):
    low = make_provider(
        semantic_score=0, available=False, rating=0, price_min=1000,
        price_max=1000, experience_years=0, verified=False,
    )
    high = make_provider(
        semantic_score=1, rating=5, experience_years=100, service_radius_km=0,
    )
    assert calculate_factor_scores(job, low).model_dump() == {
        "semantic": 0, "location": 1, "availability": 0, "rating": 0,
        "price": 0, "experience": 0, "verification": 0,
    }
    assert set(calculate_factor_scores(job, high).model_dump().values()) == {1}
    assert weighted_score(calculate_factor_scores(job, high)) == 1


def test_mock_data_end_to_end_and_factor_bounds():
    data_path = Path(__file__).resolve().parents[1] / "data" / "providers.json"
    providers = [
        Provider.model_validate(record)
        for record in json.loads(data_path.read_text(encoding="utf-8"))
    ]
    assert 10 <= len(providers) <= 20
    assert len({p.category for p in providers}) >= 3
    job = JobRequest(
        category="plumbing", latitude=-33.8688, longitude=151.2093,
        budget_min=100, budget_max=250,
    )
    # Known eligible mock providers: P004/P007 are too far; P005 is unavailable.
    assert {p.provider_id for p in filter_candidates(job, providers)} == {
        "P001", "P002", "P003", "P006"
    }
    for provider in providers:
        factors = calculate_factor_scores(job, provider)
        assert all(0 <= score <= 1 for score in factors.model_dump().values())
    results = recommend(job, providers, k=3)
    assert len(results) == 3
    assert results[0].provider_id == "P001"
    for result in results:
        assert 0 <= result.final_score <= 1
        assert set(result.model_dump()) == {
            "provider_id", "name", "rank", "final_score", "factor_scores"
        }
        assert Recommendation.model_validate_json(result.model_dump_json()) == result
