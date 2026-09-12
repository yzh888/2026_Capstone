import os
from typing import Any

import httpx


RANKING_V2_URL = os.getenv(
    "RANKING_V2_URL",
    "http://127.0.0.1:8001"
).rstrip("/")

RANKING_V2_TIMEOUT_SECONDS = float(
    os.getenv("RANKING_V2_TIMEOUT_SECONDS", "5")
)


def rank_with_v2(payload: dict[str, Any]) -> list[dict]:
    url = f"{RANKING_V2_URL}/ai/rank-providers"

    try:
        response = httpx.post(
            url,
            json=payload,
            timeout=RANKING_V2_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
    except httpx.TimeoutException as exc:
        raise RuntimeError("Ranking V2 request timed out") from exc
    except httpx.HTTPStatusError as exc:
        details = exc.response.text[:500]
        raise RuntimeError(
            f"Ranking V2 rejected the request: {details}"
        ) from exc
    except httpx.HTTPError as exc:
        raise RuntimeError(
            "Unable to connect to Ranking V2"
        ) from exc

    result = response.json()

    if not isinstance(result, list):
        raise RuntimeError(
            "Ranking V2 returned an unexpected response"
        )

    return result