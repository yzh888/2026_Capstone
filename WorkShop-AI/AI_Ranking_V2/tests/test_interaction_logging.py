import json
from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from app.interactions import (
    DuplicateEventError,
    EventType,
    InMemoryEventRepository,
    JsonLinesEventRepository,
    RecommendationEvent,
    log_recommendation_event,
)
from app.schemas import FactorScores


FIXED_TIME = datetime(2026, 9, 8, 10, 15, 30, tzinfo=timezone.utc)


def event_data(**changes):
    values = {
        "event_id": "event-001",
        "request_id": "REQ-001",
        "user_id": "user-pseudonym-1",
        "provider_id": "P001",
        "displayed_rank": 1,
        "final_score": 0.91,
        "event_type": EventType.RECOMMENDATION_IMPRESSION,
        "timestamp": FIXED_TIME,
        "ranking_version": "recommendation-v2",
        "factor_scores": FactorScores(
            semantic=0.9,
            location=0.8,
            availability=1,
            rating=0.96,
            price=0.75,
            experience=1,
            verification=1,
        ),
        "distance_km": 2.4,
    }
    values.update(changes)
    return values


@pytest.mark.parametrize("event_type", list(EventType))
def test_all_event_types_are_supported(event_type):
    event = RecommendationEvent(**event_data(event_type=event_type))
    assert event.event_type is event_type
    assert json.loads(event.model_dump_json())["event_type"] == event_type.value


def test_optional_user_and_feature_snapshot_can_be_omitted():
    values = event_data(user_id=None, factor_scores=None, distance_km=None)
    event = RecommendationEvent(**values)
    assert event.user_id is None
    assert event.factor_scores is None
    assert event.distance_km is None


@pytest.mark.parametrize(
    "changes",
    [
        {"displayed_rank": 0},
        {"displayed_rank": True},
        {"final_score": -0.01},
        {"final_score": 1.01},
        {"final_score": float("nan")},
        {"timestamp": datetime(2026, 9, 8, 10, 15, 30)},
        {"event_type": "purchase"},
        {"event_id": "   "},
        {"unknown_field": "rejected"},
    ],
)
def test_invalid_events_are_rejected(changes):
    with pytest.raises(ValidationError):
        RecommendationEvent(**event_data(**changes))


def test_log_service_generates_identifiers_and_utc_timestamp():
    repository = InMemoryEventRepository()
    event = log_recommendation_event(
        repository,
        request_id="REQ-001",
        provider_id="P001",
        displayed_rank=2,
        final_score=0.8,
        event_type="profile_click",
    )
    assert event.event_id
    assert event.timestamp.tzinfo is not None
    assert event.timestamp.utcoffset().total_seconds() == 0
    assert repository.list_events() == [event]


def test_in_memory_repository_preserves_order_and_rejects_duplicates():
    repository = InMemoryEventRepository()
    first = RecommendationEvent(**event_data())
    second = RecommendationEvent(
        **event_data(event_id="event-002", event_type="booking")
    )
    repository.append(first)
    repository.append(second)
    assert repository.list_events() == [first, second]
    with pytest.raises(DuplicateEventError, match="event-001"):
        repository.append(first)


def test_json_lines_repository_round_trip(tmp_path):
    path = tmp_path / "interactions" / "events.jsonl"
    repository = JsonLinesEventRepository(path)
    first = log_recommendation_event(
        repository,
        **event_data(factor_scores=event_data()["factor_scores"].model_dump()),
    )
    second = log_recommendation_event(
        repository,
        **event_data(
            event_id="event-002",
            event_type="quote_request",
            user_id=None,
        ),
    )
    assert repository.list_events() == [first, second]
    lines = path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    assert [json.loads(line)["event_id"] for line in lines] == [
        "event-001",
        "event-002",
    ]
    assert json.loads(lines[0])["timestamp"] == "2026-09-08T10:15:30Z"


def test_json_lines_repository_rejects_duplicate_and_invalid_lines(tmp_path):
    path = tmp_path / "events.jsonl"
    repository = JsonLinesEventRepository(path)
    event = RecommendationEvent(**event_data())
    repository.append(event)
    with pytest.raises(DuplicateEventError):
        repository.append(event)

    path.write_text('{"not":"a valid event"}\n', encoding="utf-8")
    with pytest.raises(ValueError, match="line 1"):
        repository.list_events()
