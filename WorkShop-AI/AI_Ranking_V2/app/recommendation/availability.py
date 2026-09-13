"""Rule-based matching for V2 structured and legacy provider availability."""

import re
from datetime import time

from app.schemas import JobRequest, Provider


_TIME_REQUEST = re.compile(
    r"^(?P<start>\d{2}:\d{2})(?:-(?P<end>\d{2}:\d{2}))?$"
)


def _parse_clock(value: str) -> time:
    try:
        return time.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(
            "preferred_time must use HH:MM or HH:MM-HH:MM"
        ) from exc


def _seconds(value: time) -> float:
    return value.hour * 3600 + value.minute * 60 + value.second


def _requested_time(preferred_time: str) -> tuple[time, time | None] | None:
    if not preferred_time:
        return None
    compact = preferred_time.replace(" ", "")
    match = _TIME_REQUEST.fullmatch(compact)
    if match is None:
        raise ValueError("preferred_time must use HH:MM or HH:MM-HH:MM")
    start = _parse_clock(match.group("start"))
    end_text = match.group("end")
    if end_text is None:
        return start, None
    end = _parse_clock(end_text)
    if start >= end:
        raise ValueError("preferred_time range start must be earlier than end")
    return start, end


def availability_match_score(job: JobRequest, provider: Provider) -> float:
    """Return the best matching slot score in [0, 1].

    A point request scores 1 when it lies in a slot (start inclusive, end
    exclusive). A requested interval scores the fraction of its duration covered
    by the best same-date slot. Legacy providers fall back to their Boolean flag.
    """
    if not provider.available:
        return 0.0
    if provider.available_slots is None:
        return 1.0
    if not provider.available_slots:
        return 0.0

    requested = _requested_time(job.preferred_time) if job.preferred_time else None
    matching_dates = (
        slot
        for slot in provider.available_slots
        if job.preferred_date is None or slot.date == job.preferred_date
    )
    if requested is None:
        return 1.0 if next(matching_dates, None) is not None else 0.0

    request_start, request_end = requested
    start_seconds = _seconds(request_start)
    best = 0.0
    for slot in matching_dates:
        slot_start = _seconds(slot.start_time)
        slot_end = _seconds(slot.end_time)
        if request_end is None:
            score = float(slot_start <= start_seconds < slot_end)
        else:
            end_seconds = _seconds(request_end)
            overlap = max(
                0.0, min(end_seconds, slot_end) - max(start_seconds, slot_start)
            )
            score = overlap / (end_seconds - start_seconds)
        best = max(best, score)
    return min(1.0, max(0.0, best))
