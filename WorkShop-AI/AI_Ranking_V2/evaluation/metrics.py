"""Binary-relevance ranking metrics with explicit edge-case behavior."""

from collections.abc import Collection, Sequence
from math import log2


def _validate(ranked_ids: Sequence[str], k: int) -> set[str]:
    if isinstance(k, bool) or not isinstance(k, int) or k < 1:
        raise ValueError("k must be a positive integer")
    if len(ranked_ids) != len(set(ranked_ids)):
        raise ValueError("ranked provider IDs must be unique")
    return set(ranked_ids[:k])


def precision_at_k(
    ranked_ids: Sequence[str], relevant_ids: Collection[str], k: int
) -> float:
    """Relevant results in the first K positions divided by K.

    Returning fewer than K items is therefore penalized, which is useful when
    hard filters leave a method unable to fill the recommendation surface.
    """
    top_k = _validate(ranked_ids, k)
    return len(top_k.intersection(relevant_ids)) / k


def recall_at_k(
    ranked_ids: Sequence[str], relevant_ids: Collection[str], k: int
) -> float:
    """Fraction of all relevant providers recovered in the first K positions."""
    top_k = _validate(ranked_ids, k)
    if not relevant_ids:
        return 0.0
    return len(top_k.intersection(relevant_ids)) / len(set(relevant_ids))


def ndcg_at_k(
    ranked_ids: Sequence[str], relevant_ids: Collection[str], k: int
) -> float:
    """Binary normalized discounted cumulative gain in the first K positions."""
    _validate(ranked_ids, k)
    relevant = set(relevant_ids)
    if not relevant:
        return 0.0
    dcg = sum(
        1.0 / log2(position + 2)
        for position, provider_id in enumerate(ranked_ids[:k])
        if provider_id in relevant
    )
    ideal_hits = min(k, len(relevant))
    idcg = sum(1.0 / log2(position + 2) for position in range(ideal_hits))
    return dcg / idcg
