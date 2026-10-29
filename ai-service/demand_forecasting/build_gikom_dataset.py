#!/usr/bin/env python3
"""Build a privacy-safe Turkish demand proxy from official GIKOM records."""

from __future__ import annotations

import argparse
import csv
import io
import json
import unicodedata
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

API_ROOT = "https://acikveri.gaziantep.bel.tr/api/3/action/package_show"
PACKAGE_SLUGS = (
    "gaziantep-iletisim-koordinasyon-merkezi-2024-verileri-aylik",
    "gaziantep-iletisim-koordinasyon-merkezi-2025-verileri-aylik",
)
SOURCE_URLS = tuple(
    f"https://acikveri.gaziantep.bel.tr/dataset/{slug}" for slug in PACKAGE_SLUGS
)
CATALOGUE_CATEGORIES = (
    "air-conditioner-maintenance",
    "cleaning",
    "electrician",
    "home-appliance-repair",
    "locksmith",
    "plumbing",
)
REGIONS = (
    "Araban",
    "İslahiye",
    "Karkamış",
    "Nizip",
    "Nurdağı",
    "Oğuzeli",
    "Şahinbey",
    "Şehitkamil",
    "Yavuzeli",
)

# Rules intentionally favour precision. GIKOM does not provide defensible
# home-appliance or locksmith demand, so those catalogue categories remain in
# the complete output grid with zero source observations and are documented as
# unsupported rather than being filled with unrelated municipal work.
CATEGORY_TOPIC_RULES = {
    "air-conditioner-maintenance": ("klima",),
    "cleaning": ("temizlik", "cop", "atik", "ilaclama"),
    "electrician": ("aydinlatma", "elektrik"),
    "plumbing": (
        "kanalizasyon",
        "su kac",
        "musluk",
        "lavabo",
        "su boru",
        "abone kanal ariza",
        "yagmur suyu menfez",
        "menhol",
        "rogar",
        "park ici wc",
    ),
}
SUPPORTED_CATEGORIES = tuple(CATEGORY_TOPIC_RULES)
UNSUPPORTED_CATEGORIES = tuple(
    category for category in CATALOGUE_CATEGORIES if category not in CATEGORY_TOPIC_RULES
)


def normalize(value: str) -> str:
    value = value.casefold().replace("ı", "i")
    return "".join(
        char
        for char in unicodedata.normalize("NFKD", value)
        if not unicodedata.combining(char)
    ).strip()


REGION_LOOKUP = {normalize(region): region for region in REGIONS}


def each_day(start: date, end_exclusive: date):
    current = start
    while current < end_exclusive:
        yield current
        current += timedelta(days=1)


def field(row: dict[str, str], *names: str) -> str:
    normalized = {normalize(key): value for key, value in row.items() if key is not None}
    for name in names:
        value = normalized.get(normalize(name))
        if value is not None:
            return value.strip()
    return ""


def parse_date(value: str) -> date:
    for pattern in ("%d.%m.%Y %H:%M", "%d.%m.%Y %H:%M:%S"):
        try:
            return datetime.strptime(value, pattern).date()
        except ValueError:
            pass
    raise ValueError(f"unsupported GIKOM timestamp: {value!r}")


def category_for_topic(topic: str) -> str | None:
    normalized = normalize(topic)
    # Plumbing wins over cleaning for mixed topics such as WC cleaning/faults.
    ordered = ("plumbing", "air-conditioner-maintenance", "electrician", "cleaning")
    for category in ordered:
        if any(term in normalized for term in CATEGORY_TOPIC_RULES[category]):
            return category
    return None


def package_resources(slug: str) -> list[dict[str, str]]:
    url = f"{API_ROOT}?id={slug}"
    request = urllib.request.Request(url, headers={"User-Agent": "WorkShop-AI-university-project/1.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        payload = json.load(response)
    if not payload.get("success"):
        raise RuntimeError(f"GIKOM package lookup failed: {slug}")
    return [
        {"name": item["name"], "url": item["url"]}
        for item in payload["result"]["resources"]
        if str(item.get("format", "")).upper() == "CSV"
    ]


def read_resource(resource: dict[str, str], input_dir: Path | None = None):
    if input_dir is not None:
        contents = (input_dir / resource["name"]).read_bytes()
    else:
        request = urllib.request.Request(
            resource["url"], headers={"User-Agent": "WorkShop-AI-university-project/1.0"}
        )
        with urllib.request.urlopen(request, timeout=120) as response:
            contents = response.read()
    text = contents.decode("utf-16")
    yield from csv.DictReader(io.StringIO(text), delimiter="\t")


def aggregate_resources(
    resources: list[dict[str, str]],
    start: date,
    end_exclusive: date,
    input_dir: Path | None = None,
):
    counts: Counter[tuple[date, str, str]] = Counter()
    source_topics: dict[str, Counter[str]] = {
        category: Counter() for category in SUPPORTED_CATEGORIES
    }
    stats = Counter()
    for resource in resources:
        stats["sourceFiles"] += 1
        for row in read_resource(resource, input_dir):
            stats["rawRows"] += 1
            try:
                demand_date = parse_date(field(row, "Oluşturma Tarihi", "Oluşturulma Tarihi"))
            except ValueError:
                stats["invalidDateRows"] += 1
                continue
            if not start <= demand_date < end_exclusive:
                stats["outsideDateRangeRows"] += 1
                continue
            region = REGION_LOOKUP.get(normalize(field(row, "İlçe")))
            if region is None:
                stats["missingOrUnsupportedRegionRows"] += 1
                continue
            stats["usableRows"] += 1
            topic = field(row, "Konu")
            category = category_for_topic(topic)
            if category is None:
                stats["unmappedRows"] += 1
                continue
            counts[(demand_date, category, region)] += 1
            source_topics[category][topic] += 1
            stats["mappedRows"] += 1
    return counts, source_topics, stats


def write_dataset(
    output: Path,
    counts: Counter[tuple[date, str, str]],
    start: date,
    end_exclusive: date,
) -> dict[str, object]:
    output.parent.mkdir(parents=True, exist_ok=True)
    category_totals = Counter()
    rows = 0
    with output.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(("date", "category", "region", "request_count"))
        for demand_date in each_day(start, end_exclusive):
            for category in CATALOGUE_CATEGORIES:
                for region in REGIONS:
                    count = counts.get((demand_date, category, region), 0)
                    writer.writerow((demand_date.isoformat(), category, region, count))
                    category_totals[category] += count
                    rows += 1
    return {
        "rows": rows,
        "totalRequests": sum(category_totals.values()),
        "categoryTotals": dict(category_totals),
    }


def write_metadata(
    output: Path,
    dataset_path: Path,
    start: date,
    end_exclusive: date,
    resources: list[dict[str, str]],
    source_topics: dict[str, Counter[str]],
    source_stats: Counter,
    dataset_stats: dict[str, object],
) -> None:
    metadata = {
        "dataset": dataset_path.name,
        "source": "Gaziantep Metropolitan Municipality GIKOM citizen requests/complaints",
        "sourceUrls": list(SOURCE_URLS),
        "sourcePackages": list(PACKAGE_SLUGS),
        "sourceFiles": len(resources),
        "licenceNote": "Gaziantep Open Data Licence; retain source attribution.",
        "purpose": "Turkish proxy demand data for a university-project forecasting MVP; not marketplace orders.",
        "privacy": (
            "The builder reads only creation date, topic and district. Demographic fields in the "
            "source files are discarded, and only daily aggregates are stored."
        ),
        "dateStart": start.isoformat(),
        "dateEndInclusive": (end_exclusive - timedelta(days=1)).isoformat(),
        "regions": list(REGIONS),
        "catalogueCategories": list(CATALOGUE_CATEGORIES),
        "supportedCategories": list(SUPPORTED_CATEGORIES),
        "unsupportedCategories": list(UNSUPPORTED_CATEGORIES),
        "categoryTopicRules": {
            category: list(terms) for category, terms in CATEGORY_TOPIC_RULES.items()
        },
        "mappedSourceTopics": {
            category: [
                {"topic": topic, "requestCount": count}
                for topic, count in topics.most_common()
            ]
            for category, topics in source_topics.items()
        },
        **dict(source_stats),
        **dataset_stats,
    }
    output.write_text(json.dumps(metadata, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def main() -> None:
    data_dir = Path(__file__).resolve().parents[1] / "data" / "demand_forecasting"
    parser = argparse.ArgumentParser()
    parser.add_argument("--start", type=date.fromisoformat, default=date(2024, 1, 1))
    parser.add_argument("--end-exclusive", type=date.fromisoformat, default=date(2026, 1, 1))
    parser.add_argument("--input-dir", type=Path)
    parser.add_argument("--output", type=Path, default=data_dir / "turkey_gikom_daily_demand_2024_2025.csv")
    parser.add_argument("--metadata", type=Path, default=data_dir / "turkey_gikom_metadata.json")
    args = parser.parse_args()
    if args.end_exclusive <= args.start:
        raise SystemExit("end-exclusive must be later than start")

    resources = [resource for slug in PACKAGE_SLUGS for resource in package_resources(slug)]
    counts, source_topics, source_stats = aggregate_resources(
        resources, args.start, args.end_exclusive, args.input_dir
    )
    dataset_stats = write_dataset(args.output, counts, args.start, args.end_exclusive)
    write_metadata(
        args.metadata,
        args.output,
        args.start,
        args.end_exclusive,
        resources,
        source_topics,
        source_stats,
        dataset_stats,
    )
    print(json.dumps({"output": str(args.output), **dataset_stats}, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
