"""NLP backends.

The lightweight baseline is deliberately local and deterministic. A hosted or
local language-model adapter can implement ``NLPBackend`` without changing the
public ``analyze`` contract.
"""

from __future__ import annotations

import asyncio
import math
import re
from collections.abc import Mapping
from typing import Protocol

from .models import NLPResult


MODEL_VERSION = "review-nlp-lexicon-v1"


class NLPBackend(Protocol):
    @property
    def backend_name(self) -> str:
        """Stable name exposed by health checks and evaluation output."""

    async def analyze(self, review_text: str) -> NLPResult:
        """Analyze one already-validated, non-empty review."""


_POSITIVE_TERMS: Mapping[str, float] = {
    "amazing": 2.0,
    "clean": 1.0,
    "clear": 1.0,
    "excellent": 2.0,
    "fast": 1.0,
    "friendly": 1.2,
    "good": 1.0,
    "great": 1.7,
    "helpful": 1.3,
    "honest": 1.2,
    "professional": 1.5,
    "prompt": 1.3,
    "quick": 1.0,
    "recommend": 1.2,
    "reliable": 1.4,
    "satisfied": 1.5,
    "tidy": 1.0,
}

_NEGATIVE_TERMS: Mapping[str, float] = {
    "awful": 2.0,
    "bad": 1.2,
    "broken": 1.2,
    "careless": 1.5,
    "damaged": 1.6,
    "dirty": 1.2,
    "disappointed": 1.5,
    "expensive": 1.0,
    "late": 1.5,
    "overcharged": 1.8,
    "poor": 1.3,
    "rude": 1.7,
    "slow": 1.0,
    "terrible": 2.0,
    "unprofessional": 1.8,
    "unreliable": 1.7,
    "worse": 1.4,
    "worst": 2.0,
}

_POSITIVE_PHRASES: Mapping[str, float] = {
    "on time": 1.8,
    "fair price": 1.4,
    "good value": 1.4,
    "well done": 1.3,
    "fixed the problem": 1.5,
    "would use again": 1.5,
    "非常满意": 1.8,
    "很好": 1.4,
    "准时": 1.6,
    "价格合理": 1.4,
}

_NEGATIVE_PHRASES: Mapping[str, float] = {
    "did not arrive": 2.0,
    "didn't arrive": 2.0,
    "never arrived": 2.0,
    "did not fix": 1.8,
    "didn't fix": 1.8,
    "not fixed": 1.6,
    "no show": 2.0,
    "too expensive": 1.5,
    "waste of money": 1.8,
    "不满意": 1.8,
    "迟到": 1.6,
    "太贵": 1.5,
    "糟糕": 2.0,
    "没有修好": 1.8,
}

_NEGATIONS = {"not", "never", "no", "hardly", "wasn't", "weren't", "isn't", "didn't"}
_INTENSIFIERS = {"very", "really", "extremely", "so", "incredibly"}

_ASPECT_PATTERNS: Mapping[str, tuple[str, ...]] = {
    "punctuality": ("arrive", "arrival", "late", "on time", "prompt", "迟到", "准时"),
    "communication": ("communicat", "explain", "reply", "respond", "message", "call", "沟通"),
    "service quality": ("quality", "repair", "fix", "work", "job", "broken", "damage", "修", "质量"),
    "price": ("price", "cost", "quote", "charge", "expensive", "value", "贵", "价格"),
    "professionalism": ("professional", "friendly", "rude", "polite", "careless", "态度", "专业"),
    "cleanliness": ("clean", "dirty", "tidy", "mess", "垃圾", "干净", "脏"),
    "reliability": ("reliable", "cancel", "no show", "promise", "showed up", "可靠", "爽约"),
}

_SENTENCE_SPLIT = re.compile(
    r"(?<=[.!?。！？;；])\s*|(?:,\s*)?\b(?:but|however|although)\b\s*|(?:，)?但是"
)
_TOKEN = re.compile(r"[a-z]+(?:'[a-z]+)?")


def _phrase_score(text: str, phrases: Mapping[str, float]) -> float:
    return sum(weight for phrase, weight in phrases.items() if phrase in text)


def _word_scores(text: str) -> tuple[float, float]:
    tokens = _TOKEN.findall(text)
    positive = 0.0
    negative = 0.0
    for index, token in enumerate(tokens):
        weight = _POSITIVE_TERMS.get(token)
        polarity = 1
        if weight is None:
            weight = _NEGATIVE_TERMS.get(token)
            polarity = -1
        if weight is None:
            continue

        context = tokens[max(0, index - 3) : index]
        if any(item in _INTENSIFIERS for item in context):
            weight *= 1.25
        if any(item in _NEGATIONS for item in context):
            polarity *= -1
        if polarity > 0:
            positive += weight
        else:
            negative += weight
    return positive, negative


def _scores(text: str) -> tuple[float, float]:
    positive, negative = _word_scores(text)
    positive += _phrase_score(text, _POSITIVE_PHRASES)
    negative += _phrase_score(text, _NEGATIVE_PHRASES)
    return positive, negative


def _classify(positive: float, negative: float) -> tuple[str, float]:
    total = positive + negative
    if total == 0:
        return "neutral", 0.6

    weaker = min(positive, negative)
    stronger = max(positive, negative)
    if weaker >= 0.8 and weaker / stronger >= 0.3:
        evidence = min(1.0, weaker / 3.0)
        return "mixed", round(0.62 + 0.28 * evidence, 4)

    sentiment = "positive" if positive > negative else "negative"
    margin = abs(positive - negative) / total
    evidence = min(1.0, total / 5.0)
    confidence = 0.55 + 0.25 * margin + 0.18 * evidence
    return sentiment, round(min(0.98, confidence), 4)


def _extract_aspects(text: str) -> tuple[tuple[str, ...], tuple[str, ...]]:
    complaints: list[str] = []
    strengths: list[str] = []
    sentences = [part for part in _SENTENCE_SPLIT.split(text) if part.strip()] or [text]
    for sentence in sentences:
        positive, negative = _scores(sentence)
        for label, patterns in _ASPECT_PATTERNS.items():
            if not any(pattern in sentence for pattern in patterns):
                continue
            if negative > positive and label not in complaints:
                complaints.append(label)
            elif positive > negative and label not in strengths:
                strengths.append(label)
    return tuple(complaints), tuple(strengths)


class LexiconNLPBackend:
    """Offline baseline for integration and deterministic quality tests.

    This is not presented as a trained language model. Replace this backend
    with the team's selected model provider for production-quality analysis.
    """

    backend_name = "lexicon"

    async def analyze(self, review_text: str) -> NLPResult:
        await asyncio.sleep(0)
        normalized = " ".join(review_text.casefold().split())
        positive, negative = _scores(normalized)
        sentiment, confidence = _classify(positive, negative)
        complaints, strengths = _extract_aspects(normalized)
        if not math.isfinite(confidence):  # Defensive contract guard.
            raise RuntimeError("NLP confidence is not finite")
        return NLPResult(
            sentiment=sentiment,
            sentimentScore=confidence,
            complaints=complaints,
            strengths=strengths,
            modelVersion=MODEL_VERSION,
        )
