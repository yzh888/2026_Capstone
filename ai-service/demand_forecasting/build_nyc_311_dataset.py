#!/usr/bin/env python3
"""Build a privacy-safe daily demand proxy from official NYC 311 aggregates."""

from __future__ import annotations

import argparse
import csv
import io
import json
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

DATASET_ID = "erm2-nwe9"
API_URL = f"https://data.cityofnewyork.us/resource/{DATASET_ID}.csv"
SOURCE_URL = (
    "https://data.cityofnewyork.us/Social-Services/"
    "311-Service-Requests-from-2020-to-Present/erm2-nwe9"
)
REGIONS = ("BRONX", "BROOKLYN", "MANHATTAN", "QUEENS", "STATEN ISLAND")
CATEGORY_COMPLAINT_TYPES = {
    "air-conditioner-maintenance": ("HEAT/HOT WATER", "Indoor Air Quality"),
    "cleaning": (
        "UNSANITARY CONDITION",
        "Dirty Condition",
        "Residential Disposal Complaint",
    ),
    "electrician": ("ELECTRIC", "Electrical"),
    "home-appliance-repair": ("APPLIANCE",),
    "locksmith": ("DOOR/WINDOW",),
    "plumbing": (
        "PLUMBING",
        "Plumbing",
        "General Construction/Plumbing",
        "WATER LEAK",
        "Water System",
        "Sewer",
    ),
}


def each_day(start: date, end_exclusive: date):
    current = start
    while current < end_exclusive:
        yield current
        current += timedelta(days=1)


def quoted(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def build_query(category: str, start: date, end_exclusive: date) -> str:
    complaint_types = ",".join(quoted(value) for value in CATEGORY_COMPLAINT_TYPES[category])
    params = {
        "$select": "date_trunc_ymd(created_date) as demand_date,borough,count(*) as request_count",
        "$where": (
            f"created_date >= '{start.isoformat()}T00:00:00.000' AND "
            f"created_date < '{end_exclusive.isoformat()}T00:00:00.000' AND "
            f"complaint_type IN ({complaint_types}) AND borough IS NOT NULL"
        ),
        "$group": "demand_date,borough",
        "$order": "demand_date,borough",
        "$limit": "50000",
    }
    return API_URL + "?" + urllib.parse.urlencode(params)


def fetch_category(category: str, start: date, end_exclusive: date) -> dict[tuple[date, str], int]:
    request = urllib.request.Request(
        build_query(category, start, end_exclusive),
        headers={"User-Agent": "WorkShop-AI-university-project/1.0"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        contents = response.read().decode("utf-8")

    result: dict[tuple[date, str], int] = {}
    for row in csv.DictReader(io.StringIO(contents)):
        demand_date = datetime.fromisoformat(row["demand_date"]).date()
        region = row["borough"].strip().upper()
        if region in REGIONS:
            result[(demand_date, region)] = int(row["request_count"])
    return result


def write_dataset(output: Path, start: date, end_exclusive: date) -> dict[str, int]:
    aggregates = {
        category: fetch_category(category, start, end_exclusive)
        for category in CATEGORY_COMPLAINT_TYPES
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    row_count = 0
    total_requests = 0
    with output.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(("date", "category", "region", "request_count"))
        for demand_date in each_day(start, end_exclusive):
            for category in sorted(CATEGORY_COMPLAINT_TYPES):
                for region in REGIONS:
                    count = aggregates[category].get((demand_date, region), 0)
                    writer.writerow((demand_date.isoformat(), category, region, count))
                    row_count += 1
                    total_requests += count
    return {"rows": row_count, "totalRequests": total_requests}


def write_metadata(
    output: Path,
    dataset_path: Path,
    start: date,
    end_exclusive: date,
    stats: dict[str, int],
) -> None:
    metadata = {
        "dataset": dataset_path.name,
        "source": "NYC Open Data — 311 Service Requests from 2020 to Present",
        "sourceDatasetId": DATASET_ID,
        "sourceUrl": SOURCE_URL,
        "licenceNote": "Use is subject to NYC Open Data Terms of Use.",
        "purpose": "Proxy demand data for a university-project forecasting MVP; not marketplace orders.",
        "privacy": "Only server-side daily aggregates are stored; no addresses or personal data are included.",
        "dateStart": start.isoformat(),
        "dateEndInclusive": (end_exclusive - timedelta(days=1)).isoformat(),
        "regions": list(REGIONS),
        "categoryComplaintTypeMap": {
            key: list(values) for key, values in CATEGORY_COMPLAINT_TYPES.items()
        },
        **stats,
    }
    output.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def main() -> None:
    default_data_dir = Path(__file__).resolve().parents[1] / "data" / "demand_forecasting"
    parser = argparse.ArgumentParser()
    parser.add_argument("--start", type=date.fromisoformat, default=date(2024, 1, 1))
    parser.add_argument("--end-exclusive", type=date.fromisoformat, default=date(2026, 1, 1))
    parser.add_argument("--output", type=Path, default=default_data_dir / "nyc_311_daily_demand_2024_2025.csv")
    parser.add_argument("--metadata", type=Path, default=default_data_dir / "metadata.json")
    args = parser.parse_args()
    if args.end_exclusive <= args.start:
        raise SystemExit("end-exclusive must be later than start")

    stats = write_dataset(args.output, args.start, args.end_exclusive)
    write_metadata(args.metadata, args.output, args.start, args.end_exclusive, stats)
    print(json.dumps({"output": str(args.output), **stats}, sort_keys=True))


if __name__ == "__main__":
    main()
