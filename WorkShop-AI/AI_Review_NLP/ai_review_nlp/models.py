"""Strict models shared with the AI Review FastAPI wrapper."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, field_validator


Sentiment = Literal["positive", "negative", "neutral", "mixed"]
Confidence = Annotated[FiniteFloat, Field(ge=0, le=1)]
Label = Annotated[str, Field(min_length=1, max_length=100)]


class NLPResult(BaseModel):
    """Validated output of the NLP-only analysis boundary.

    Camel-case aliases match Backend Contract 1.0. The FastAPI/Fake Risk layer
    adds reviewId, fakeRiskScore and the other non-NLP response fields.
    """

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        populate_by_name=True,
        str_strip_whitespace=True,
    )

    sentiment: Sentiment
    sentiment_score: Confidence = Field(alias="sentimentScore")
    complaints: tuple[Label, ...] = Field(default_factory=tuple, max_length=20)
    strengths: tuple[Label, ...] = Field(default_factory=tuple, max_length=20)
    model_version: Label = Field(alias="modelVersion")

    @field_validator("complaints", "strengths")
    @classmethod
    def labels_are_unique(cls, labels: tuple[str, ...]) -> tuple[str, ...]:
        if len({label.casefold() for label in labels}) != len(labels):
            raise ValueError("labels must be unique")
        return labels

    def to_contract_dict(self) -> dict[str, object]:
        """Serialize only the five fields owned by the NLP module."""
        return self.model_dump(by_alias=True, mode="json")

