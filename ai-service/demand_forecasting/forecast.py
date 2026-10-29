"""Small, transparent demand-forecasting baseline for the Week 10 MVP.

The model deliberately uses a seasonal weekday mean instead of claiming that
proxy municipal data represents production marketplace demand. It is fast,
deterministic and can be replaced once WorkShop has enough real requests.
"""

from __future__ import annotations

import csv
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path


DATA_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "demand_forecasting"
    / "turkey_gikom_daily_demand_2024_2025.csv"
)


@dataclass(frozen=True)
class Observation:
    day: date
    category: str
    region: str
    count: int


@lru_cache(maxsize=1)
def load_observations() -> tuple[Observation, ...]:
    with DATA_PATH.open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        return tuple(
            Observation(
                day=date.fromisoformat(row["date"]),
                category=row["category"],
                region=row["region"],
                count=int(row["request_count"]),
            )
            for row in reader
        )


def catalogue() -> dict[str, list[str]]:
    rows = load_observations()
    return {
        "categories": sorted({row.category for row in rows}),
        "regions": sorted({row.region for row in rows}),
        "supportedCategories": [
            "air-conditioner-maintenance",
            "cleaning",
            "electrician",
            "plumbing",
        ],
    }


def historical_weekday_samples(
    daily: dict[date, int], target: date, training_end: date, sample_count: int = 4
) -> list[int]:
    """Return the latest observed same-weekday values before a forecast target.

    For horizons longer than seven days, ``target - 7 days`` may itself be in
    the future. Skip those unobserved dates instead of treating them as zero.
    """
    samples: list[int] = []
    cursor = target - timedelta(days=7)
    while len(samples) < sample_count:
        if cursor <= training_end:
            samples.append(daily.get(cursor, 0))
        cursor -= timedelta(days=7)
    return samples


def forecast(category: str, region: str | None, days: int) -> dict:
    available = catalogue()
    if category not in available["categories"]:
        raise ValueError("Unknown demand category.")
    if category not in available["supportedCategories"]:
        raise ValueError("This category has no defensible observations in the proxy dataset.")
    if region is not None and region not in available["regions"]:
        raise ValueError("Unknown demand region.")
    if not 1 <= days <= 30:
        raise ValueError("Forecast days must be between 1 and 30.")

    daily: dict[date, int] = defaultdict(int)
    for row in load_observations():
        if row.category == category and (region is None or row.region == region):
            daily[row.day] += row.count

    last_day = max(daily)
    history_days = sorted(daily)[-28:]
    history = [{"date": day.isoformat(), "actual": daily[day]} for day in history_days]
    points = []
    for offset in range(1, days + 1):
        target = last_day + timedelta(days=offset)
        samples = historical_weekday_samples(daily, target, last_day)
        estimate = round(sum(samples) / len(samples), 2)
        points.append(
            {
                "date": target.isoformat(),
                "predicted": estimate,
                "low": min(samples),
                "high": max(samples),
            }
        )

    return {
        "category": category,
        "region": region,
        "history": history,
        "forecast": points,
        "model": {
            "name": "seasonal-weekday-mean-v1",
            "trainingEnd": last_day.isoformat(),
            "source": "Gaziantep GIKOM 2024-2025 public aggregate proxy",
            "isProxy": True,
            "notice": (
                "Demo estimate only. This municipal proxy is not commercial marketplace "
                "demand and must be recalibrated with WorkShop requests and bookings."
            ),
        },
    }
