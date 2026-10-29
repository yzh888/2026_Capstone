"""Semantic scoring without a bundled local ML model.

OpenAI embeddings are used when ``OPENAI_API_KEY`` is configured. A small,
deterministic lexical scorer keeps the API available for local development and
temporary upstream failures; it does not download model weights.
"""

from __future__ import annotations

import logging
import math
import os
import re
from collections.abc import Sequence

import httpx

from providers import PROVIDERS


LOGGER = logging.getLogger(__name__)
DEFAULT_MODEL = "text-embedding-3-small"
DEFAULT_BASE_URL = "https://api.openai.com/v1"
DEFAULT_TIMEOUT_SECONDS = 10.0

_TOKEN_ALIASES = {
    "colour": "paint",
    "colours": "paint",
    "painting": "paint",
    "painted": "paint",
    "plumber": "plumbing",
    "plumbers": "plumbing",
    "electrical": "electric",
    "electrician": "electric",
    "cleaner": "clean",
    "cleaning": "clean",
    "housework": "clean",
    "dripping": "leak",
    "leaking": "leak",
    "leaks": "leak",
    "repairs": "repair",
    "services": "service",
    "walls": "wall",
    "coats": "coat",
}
_STOP_WORDS = {
    "a", "an", "and", "are", "at", "because", "for", "has", "i", "in",
    "is", "it", "my", "need", "of", "on", "someone", "the", "to", "with",
}


def _provider_text(provider: dict) -> str:
    return f"{provider['category']} {provider['location']} {provider['description']}"


def _tokens(text: str) -> set[str]:
    words = re.findall(r"[\w]+", text.casefold(), flags=re.UNICODE)
    return {
        _TOKEN_ALIASES.get(word, word)
        for word in words
        if len(word) > 1 and word not in _STOP_WORDS
    }


def _lexical_score(query: str, candidate: str) -> float:
    """Return a bounded query-coverage score for the no-network fallback."""
    query_tokens = _tokens(query)
    if not query_tokens:
        return 0.0
    overlap = query_tokens.intersection(_tokens(candidate))
    return round(len(overlap) / len(query_tokens), 6)


def _cosine_similarity(left: Sequence[float], right: Sequence[float]) -> float:
    if len(left) != len(right) or not left:
        raise ValueError("Embedding vectors must have the same non-zero length")
    numerator = sum(a * b for a, b in zip(left, right))
    left_norm = math.sqrt(sum(value * value for value in left))
    right_norm = math.sqrt(sum(value * value for value in right))
    if left_norm == 0 or right_norm == 0:
        return 0.0
    return max(0.0, min(1.0, numerator / (left_norm * right_norm)))


def _timeout_seconds() -> float:
    try:
        return max(1.0, min(60.0, float(os.getenv(
            "OPENAI_EMBEDDING_TIMEOUT_SECONDS",
            str(DEFAULT_TIMEOUT_SECONDS),
        ))))
    except ValueError:
        return DEFAULT_TIMEOUT_SECONDS


def _openai_embeddings(texts: list[str]) -> list[list[float]] | None:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None

    base_url = os.getenv("OPENAI_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    model = os.getenv("OPENAI_EMBEDDING_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    response = httpx.post(
        f"{base_url}/embeddings",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json={"model": model, "input": texts, "encoding_format": "float"},
        timeout=_timeout_seconds(),
    )
    response.raise_for_status()
    payload = response.json()
    records = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(records, list) or len(records) != len(texts):
        raise ValueError("OpenAI returned an invalid embedding count")

    if any(
        not isinstance(record, dict)
        or not isinstance(record.get("index"), int)
        for record in records
    ):
        raise ValueError("OpenAI returned invalid embedding records")
    if sorted(record["index"] for record in records) != list(range(len(texts))):
        raise ValueError("OpenAI returned invalid embedding indices")

    ordered = sorted(records, key=lambda record: record["index"])
    vectors = [record.get("embedding") for record in ordered]
    if any(
        not isinstance(vector, list)
        or not vector
        or any(not isinstance(value, (int, float)) for value in vector)
        for vector in vectors
    ):
        raise ValueError("OpenAI returned an invalid embedding vector")
    if len({len(vector) for vector in vectors}) != 1:
        raise ValueError("OpenAI returned inconsistent embedding dimensions")
    return vectors


def score_candidate_texts(query: str, candidate_texts: list[str]) -> list[float]:
    """Calculate one request-specific semantic score per candidate.

    The query and all candidates are sent in one embeddings request. Keeping
    this function's return contract unchanged avoids any backend API changes.
    """
    if not candidate_texts:
        return []

    try:
        vectors = _openai_embeddings([query, *candidate_texts])
        if vectors is not None:
            return [
                round(_cosine_similarity(vectors[0], vector), 6)
                for vector in vectors[1:]
            ]
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        LOGGER.warning(
            "OpenAI embedding scoring unavailable; using lexical fallback (%s)",
            type(exc).__name__,
        )

    return [_lexical_score(query, candidate) for candidate in candidate_texts]


def semantic_search(query: str, top_k: int = 3) -> list[dict]:
    provider_texts = [_provider_text(provider) for provider in PROVIDERS]
    scores = score_candidate_texts(query, provider_texts)
    ranked = sorted(
        zip(PROVIDERS, scores),
        key=lambda item: item[1],
        reverse=True,
    )[:max(0, min(top_k, len(PROVIDERS)))]

    results = []
    for provider, score in ranked:
        result = provider.copy()
        result["similarity_score"] = round(score, 4)
        results.append(result)
    return results


if __name__ == "__main__":
    for match in semantic_search(
        "I need an urgent plumber in Parramatta because my kitchen pipe is leaking"
    ):
        print(match["name"], "- similarity:", match["similarity_score"])
