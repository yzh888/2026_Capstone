from datetime import date, time

import pytest
from pydantic import ValidationError

from app.recommendation import recommend, recommend_v2
from app.recommendation.availability import availability_match_score
from app.recommendation.candidate_filter import filter_candidates
from app.recommendation.scoring import price_score_v2
from app.schemas import AvailabilitySlot, JobRequest, Provider


@pytest.fixture
def slot():
    return AvailabilitySlot(
        date="2026-09-10", start_time="13:00", end_time="17:00"
    )


@pytest.fixture
def make_provider(slot):
    def make(**changes):
        fields = dict(
            provider_id="P001",
            name="Example Plumbing",
            category="plumbing",
            latitude=0,
            longitude=0,
            service_radius_km=20,
            price_min=120,
            price_max=180,
            rating=4.8,
            available=True,
            available_slots=(slot,),
            verified=True,
            experience_years=12,
            semantic_score=0.9,
        )
        fields.update(changes)
        return Provider(**fields)

    return make


def request(preferred_time=None, preferred_date="2026-09-10"):
    return JobRequest(
        request_id="REQ-V2-1",
        category="plumbing",
        latitude=0,
        longitude=0,
        budget_min=100,
        budget_max=200,
        preferred_date=preferred_date,
        preferred_time=preferred_time,
    )


def test_availability_slot_json_types(slot):
    assert slot.date == date(2026, 9, 10)
    assert slot.start_time == time(13, 0)
    assert slot.model_dump(mode="json") == {
        "date": "2026-09-10",
        "start_time": "13:00:00",
        "end_time": "17:00:00",
    }


@pytest.mark.parametrize(
    "preferred_time,expected",
    [("13:00", 1), ("16:59", 1), ("17:00", 0), ("14:00-16:00", 1)],
)
def test_exact_and_strong_time_match(make_provider, preferred_time, expected):
    assert availability_match_score(
        request(preferred_time), make_provider()
    ) == expected


@pytest.mark.parametrize(
    "preferred_time,expected",
    [("12:00-14:00", 0.5), ("16:00-18:00", 0.5), ("12:00-18:00", 4 / 6)],
)
def test_partial_availability_overlap(make_provider, preferred_time, expected):
    assert availability_match_score(
        request(preferred_time), make_provider()
    ) == pytest.approx(expected)


def test_no_matching_availability(make_provider):
    provider = make_provider()
    assert availability_match_score(request("09:00-10:00"), provider) == 0
    assert availability_match_score(
        request("14:00", preferred_date="2026-09-11"), provider
    ) == 0
    assert availability_match_score(request(), make_provider(available_slots=())) == 0


def test_hard_availability_filter_accepts_partial_and_rejects_none(make_provider):
    partial_job = request("12:00-14:00")
    matching = make_provider()
    missing = make_provider(provider_id="P002", available_slots=())
    assert filter_candidates(partial_job, [matching, missing]) == [matching]
    assert filter_candidates(
        partial_job, [matching, missing], require_availability=False
    ) == [matching, missing]


def test_legacy_boolean_availability_fallback(make_provider):
    job = request("14:00")
    assert availability_match_score(job, make_provider(available_slots=None)) == 1
    unavailable = make_provider(available=False, available_slots=None)
    assert availability_match_score(job, unavailable) == 0
    assert filter_candidates(job, [unavailable]) == []

    result = recommend_v2(job, [make_provider(available_slots=None)])[0]
    assert "Provider reports general availability" in result.ranking_reasons
    assert "Available at the requested time" not in result.ranking_reasons


@pytest.mark.parametrize(
    "value",
    ["afternoon", "9:00", "17:00-13:00", "25:00", "13:00-13:00"],
)
def test_invalid_preferred_time_rejected_during_v2_matching(make_provider, value):
    with pytest.raises(ValueError, match="preferred_time"):
        availability_match_score(request(value), make_provider())


@pytest.mark.parametrize(
    "start,end",
    [("13:00", "13:00"), ("17:00", "13:00")],
)
def test_invalid_availability_slot_rejected(start, end):
    with pytest.raises(ValidationError, match="start_time"):
        AvailabilitySlot(date="2026-09-10", start_time=start, end_time=end)


def test_offset_availability_time_rejected():
    with pytest.raises(ValidationError, match="without offsets"):
        AvailabilitySlot(
            date="2026-09-10",
            start_time="13:00+10:00",
            end_time="17:00+10:00",
        )


def test_price_v2_differentiates_overlapping_ranges():
    centered = price_score_v2(120, 180, 100, 200)
    broad = price_score_v2(100, 300, 100, 200)
    partial = price_score_v2(180, 300, 100, 200)
    above = price_score_v2(250, 300, 100, 200)
    far_above = price_score_v2(500, 600, 100, 200)
    assert centered == 1
    assert centered > broad > partial > above > far_above
    assert broad == pytest.approx(0.8666666667)
    assert above == pytest.approx(0.05)


@pytest.mark.parametrize(
    "prices,budget,expected",
    [
        ((100, 200), (None, None), 1),
        ((10, 50), (100, None), 0.5),
        ((100, 120), (100, None), 1),
        ((100, 150), (None, 200), 0.95),
        ((0, 0), (0, 0), 1),
    ],
)
def test_price_v2_missing_and_edge_budget_bounds(prices, budget, expected):
    assert price_score_v2(*prices, *budget) == pytest.approx(expected)


def test_v2_exposes_distance_and_location_score(make_provider):
    provider = make_provider(longitude=0.01, service_radius_km=10)
    result = recommend_v2(request("14:00"), [provider], k=1)[0]
    assert result.distance_km == pytest.approx(1.11195, abs=0.001)
    assert result.location_score == result.factor_scores.location
    assert result.location_score == pytest.approx(1 - result.distance_km / 10)
    assert result.model_dump(mode="json")["distance_km"] == result.distance_km


def test_v2_generates_factual_rule_based_reasons(make_provider):
    result = recommend_v2(request("14:00"), [make_provider()])[0]
    assert result.ranking_reasons == (
        "High semantic relevance",
        "Within service area (0.0 km away)",
        "Available at the requested time",
        "Price closely fits the requested budget",
        "Highly rated and verified provider",
    )


def test_v2_result_contract_rejects_missing_reasons_and_location_mismatch(
    make_provider,
):
    result = recommend_v2(request("14:00"), [make_provider()])[0]
    data = result.model_dump()
    with pytest.raises(ValidationError):
        type(result)(**{**data, "ranking_reasons": ()})
    with pytest.raises(ValidationError, match="location_score"):
        type(result)(**{**data, "location_score": 0.5})


def test_v2_partial_availability_reason_matches_score(make_provider):
    result = recommend_v2(request("12:00-14:00"), [make_provider()])[0]
    assert result.factor_scores.availability == 0.5
    assert "Partially available during the requested time (50% overlap)" in (
        result.ranking_reasons
    )


def test_v2_pipeline_sorts_limits_and_bounds_factors(make_provider):
    providers = [
        make_provider(provider_id="P001", semantic_score=0.2),
        make_provider(provider_id="P002", semantic_score=0.9),
        make_provider(provider_id="P003", semantic_score=0.5),
    ]
    results = recommend_v2(request("14:00"), providers, k=2)
    assert [result.provider_id for result in results] == ["P002", "P003"]
    assert [result.rank for result in results] == [1, 2]
    assert [result.final_score for result in results] == sorted(
        [result.final_score for result in results], reverse=True
    )
    for result in results:
        assert result.ranking_reasons
        assert all(
            0 <= score <= 1 for score in result.factor_scores.model_dump().values()
        )


def test_v1_pipeline_output_shape_is_unchanged(make_provider):
    provider = make_provider(available_slots=None)
    result = recommend(request(), [provider])[0]
    assert set(result.model_dump()) == {
        "provider_id", "name", "rank", "final_score", "factor_scores"
    }
    assert not hasattr(result, "distance_km")
