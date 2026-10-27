#!/usr/bin/env python3
"""One-request real-model smoke test using synthetic review text only."""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import sys


PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ai_review_nlp.service import create_analyzer_from_env


SYNTHETIC_REVIEW = (
    "The provider explained the repair clearly and completed excellent work, "
    "but arrived thirty minutes late."
)


async def main() -> None:
    if os.getenv("AI_REVIEW_NLP_BACKEND", "").strip().casefold() != "openai":
        raise SystemExit("Set AI_REVIEW_NLP_BACKEND=openai before this smoke test.")
    if not os.getenv("OPENAI_API_KEY"):
        raise SystemExit("OPENAI_API_KEY is required; do not commit it to Git.")

    analyzer = create_analyzer_from_env()
    result = await analyzer.analyze(SYNTHETIC_REVIEW, timeout_seconds=20)
    print(json.dumps(result.to_contract_dict(), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
