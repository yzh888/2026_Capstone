#!/usr/bin/env python3
"""Run the labelled Week 10 review-NLP evaluation."""

from __future__ import annotations

import argparse
import asyncio
from pathlib import Path
import sys


PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ai_review_nlp.evaluation import evaluate, format_report, load_cases
from ai_review_nlp.service import create_analyzer_from_env


DEFAULT_DATASET = PROJECT_ROOT / "evals" / "review_nlp_week10.jsonl"


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--timeout-seconds", type=float, default=20.0)
    args = parser.parse_args()

    analyzer = create_analyzer_from_env()
    report = await evaluate(
        analyzer,
        load_cases(args.dataset),
        timeout_seconds=args.timeout_seconds,
    )
    print(format_report(report, backend=analyzer.backend_name))


if __name__ == "__main__":
    asyncio.run(main())
