"""Small persistence interfaces for development interaction logging."""

from __future__ import annotations

from pathlib import Path
from threading import RLock
from typing import Protocol

from pydantic import ValidationError

from app.interactions.models import RecommendationEvent


class DuplicateEventError(ValueError):
    """Raised when an event_id has already been stored."""


class RecommendationEventRepository(Protocol):
    def append(self, event: RecommendationEvent) -> None:
        """Store one event or raise DuplicateEventError."""

    def list_events(self) -> list[RecommendationEvent]:
        """Return events in append order."""


class InMemoryEventRepository:
    """Thread-safe process-local repository for unit tests and prototypes."""

    def __init__(self) -> None:
        self._events: list[RecommendationEvent] = []
        self._event_ids: set[str] = set()
        self._lock = RLock()

    def append(self, event: RecommendationEvent) -> None:
        with self._lock:
            if event.event_id in self._event_ids:
                raise DuplicateEventError(f"duplicate event_id: {event.event_id}")
            self._events.append(event)
            self._event_ids.add(event.event_id)

    def list_events(self) -> list[RecommendationEvent]:
        with self._lock:
            return list(self._events)


class JsonLinesEventRepository:
    """Append-only UTF-8 JSON Lines repository for local development.

    Duplicate detection scans the file and is intentionally simple. This class
    is not a production database or a multi-process transaction system.
    """

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self._lock = RLock()

    def _read_unlocked(self) -> list[RecommendationEvent]:
        if not self.path.exists():
            return []
        events = []
        with self.path.open("r", encoding="utf-8") as stream:
            for line_number, line in enumerate(stream, start=1):
                if not line.strip():
                    continue
                try:
                    events.append(RecommendationEvent.model_validate_json(line))
                except (ValidationError, ValueError) as exc:
                    raise ValueError(
                        f"invalid recommendation event at line {line_number}"
                    ) from exc
        return events

    def append(self, event: RecommendationEvent) -> None:
        with self._lock:
            if any(
                existing.event_id == event.event_id
                for existing in self._read_unlocked()
            ):
                raise DuplicateEventError(f"duplicate event_id: {event.event_id}")
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8", newline="\n") as stream:
                stream.write(event.model_dump_json())
                stream.write("\n")

    def list_events(self) -> list[RecommendationEvent]:
        with self._lock:
            return self._read_unlocked()
