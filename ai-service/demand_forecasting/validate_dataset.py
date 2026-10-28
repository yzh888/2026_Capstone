#!/usr/bin/env python3
"""Validate coverage and run a seasonal-naive forecasting baseline."""

from __future__ import annotations

import argparse
import csv
import json
import math
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

try:
    from .build_gikom_dataset import CATALOGUE_CATEGORIES, REGIONS
except ImportError:  # Support direct execution from ai-service.
    from build_gikom_dataset import CATALOGUE_CATEGORIES, REGIONS


def load_rows(path: Path):
    rows = []
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        expected_fields = ["date", "category", "region", "request_count"]
        if reader.fieldnames != expected_fields:
            raise ValueError(f"dataset schema must be exactly {expected_fields}")
        for raw in reader:
            rows.append({
                "date": date.fromisoformat(raw["date"]),
                "category": raw["category"],
                "region": raw["region"],
                "request_count": int(raw["request_count"]),
            })
    return rows


def validate(rows, expected_categories=None, expected_regions=None):
    if not rows:
        raise ValueError("dataset is empty")
    keys = {(row["date"], row["category"], row["region"]) for row in rows}
    if len(keys) != len(rows):
        raise ValueError("duplicate date/category/region rows")
    categories = set(expected_categories or CATALOGUE_CATEGORIES)
    regions = set(expected_regions or REGIONS)
    if {row["category"] for row in rows} != categories:
        raise ValueError("category coverage does not match the WorkShop catalogue")
    if {row["region"] for row in rows} != regions:
        raise ValueError("region coverage is incomplete")
    if any(row["request_count"] < 0 for row in rows):
        raise ValueError("request_count cannot be negative")

    first = min(row["date"] for row in rows)
    last = max(row["date"] for row in rows)
    expected_days = (last - first).days + 1
    expected_rows = expected_days * len(categories) * len(regions)
    if len(rows) != expected_rows:
        raise ValueError(f"expected a complete daily grid of {expected_rows} rows")
    return first, last


def evaluate(rows, holdout_days=90):
    series = defaultdict(dict)
    for row in rows:
        series[(row["category"], row["region"])][row["date"]] = row["request_count"]
    last = max(row["date"] for row in rows)
    test_start = last - timedelta(days=holdout_days - 1)
    totals = defaultdict(lambda: {"absoluteError": 0.0, "squaredError": 0.0, "actual": 0, "points": 0})

    for (category, _region), values in series.items():
        for current in sorted(day for day in values if day >= test_start):
            history = [values.get(current - timedelta(days=7 * lag), 0) for lag in range(1, 5)]
            prediction = sum(history) / len(history)
            actual = values[current]
            error = prediction - actual
            item = totals[category]
            item["absoluteError"] += abs(error)
            item["squaredError"] += error * error
            item["actual"] += actual
            item["points"] += 1

    metrics = {}
    for category, item in sorted(totals.items()):
        points = item["points"]
        metrics[category] = {
            "status": "evaluated" if item["actual"] else "no_source_observations",
            "mae": round(item["absoluteError"] / points, 3),
            "rmse": round(math.sqrt(item["squaredError"] / points), 3),
            "wape": round(item["absoluteError"] / item["actual"], 4) if item["actual"] else None,
            "testPoints": points,
        }
    return {"method": "mean of the same weekday over the previous four weeks", "holdoutDays": holdout_days, "categories": metrics}


def main():
    default_data_dir = Path(__file__).resolve().parents[1] / "data" / "demand_forecasting"
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=default_data_dir / "turkey_gikom_daily_demand_2024_2025.csv")
    parser.add_argument("--report", type=Path, default=default_data_dir / "turkey_gikom_baseline_metrics.json")
    parser.add_argument("--metadata", type=Path, default=default_data_dir / "turkey_gikom_metadata.json")
    args = parser.parse_args()
    rows = load_rows(args.input)
    metadata = json.loads(args.metadata.read_text(encoding="utf-8")) if args.metadata else {}
    first, last = validate(
        rows,
        metadata.get("catalogueCategories"),
        metadata.get("regions"),
    )
    report = {
        "validation": {
            "status": "passed",
            "rows": len(rows),
            "dateStart": first.isoformat(),
            "dateEnd": last.isoformat(),
        },
        "baseline": evaluate(rows),
    }
    args.report.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps(report["validation"], sort_keys=True))


if __name__ == "__main__":
    main()
