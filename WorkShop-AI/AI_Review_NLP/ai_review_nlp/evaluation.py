"""Small repeatable evaluation for sentiment and aspect extraction."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from .models import Sentiment
from .service import ReviewNLPAnalyzer


class EvaluationCase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    case_id: str = Field(alias="id", min_length=1)
    text: str = Field(min_length=1)
    sentiment: Sentiment
    complaints: tuple[str, ...] = ()
    strengths: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class EvaluationReport:
    cases: int
    sentiment_accuracy: float
    aspect_precision: float
    aspect_recall: float
    aspect_f1: float

    def to_dict(self) -> dict[str, int | float]:
        return {
            "cases": self.cases,
            "sentimentAccuracy": self.sentiment_accuracy,
            "aspectPrecision": self.aspect_precision,
            "aspectRecall": self.aspect_recall,
            "aspectF1": self.aspect_f1,
        }


def load_cases(path: str | Path) -> list[EvaluationCase]:
    cases: list[EvaluationCase] = []
    for line_number, line in enumerate(Path(path).read_text().splitlines(), start=1):
        if not line.strip():
            continue
        try:
            cases.append(EvaluationCase.model_validate_json(line))
        except ValueError as exc:
            raise ValueError(f"Invalid evaluation case on line {line_number}") from exc
    if not cases:
        raise ValueError("Evaluation dataset must contain at least one case")
    return cases


def _aspects(complaints: tuple[str, ...], strengths: tuple[str, ...]) -> set[str]:
    return {*(f"complaint:{item}" for item in complaints), *(f"strength:{item}" for item in strengths)}


async def evaluate(
    analyzer: ReviewNLPAnalyzer,
    cases: list[EvaluationCase],
    *,
    timeout_seconds: float,
) -> EvaluationReport:
    sentiment_correct = 0
    true_positive = false_positive = false_negative = 0
    for case in cases:
        result = await analyzer.analyze(case.text, timeout_seconds=timeout_seconds)
        sentiment_correct += result.sentiment == case.sentiment
        expected = _aspects(case.complaints, case.strengths)
        actual = _aspects(result.complaints, result.strengths)
        true_positive += len(expected & actual)
        false_positive += len(actual - expected)
        false_negative += len(expected - actual)

    precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 1.0
    recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 1.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return EvaluationReport(
        cases=len(cases),
        sentiment_accuracy=round(sentiment_correct / len(cases), 4),
        aspect_precision=round(precision, 4),
        aspect_recall=round(recall, 4),
        aspect_f1=round(f1, 4),
    )


def format_report(report: EvaluationReport, *, backend: str) -> str:
    return json.dumps({"backend": backend, **report.to_dict()}, indent=2, sort_keys=True)
