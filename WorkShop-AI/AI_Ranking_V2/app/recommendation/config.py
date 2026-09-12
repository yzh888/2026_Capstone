"""Initial baseline settings; these weights have not been optimized."""

from math import fsum, isclose

from pydantic import model_validator

from app.schemas import Model, Score


EXPERIENCE_FULL_SCORE_YEARS = 10.0


class RankingWeights(Model):
    semantic: Score = 0.30
    location: Score = 0.20
    availability: Score = 0.20
    rating: Score = 0.10
    price: Score = 0.10
    experience: Score = 0.05
    verification: Score = 0.05

    @model_validator(mode="after")
    def check_total(self) -> "RankingWeights":
        if not isclose(
            fsum(self.model_dump().values()), 1.0, rel_tol=0.0, abs_tol=1e-9
        ):
            raise ValueError("ranking weights must sum to 1")
        return self


DEFAULT_WEIGHTS = RankingWeights()
