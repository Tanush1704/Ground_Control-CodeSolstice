"""Local simulated access reports and the repository interface."""

from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Annotated, Protocol

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, computed_field, field_validator, model_validator

from .evidence import EvidenceSnapshot, Observation
from .mall_graph import building

Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
Source = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
MAX_VALIDITY_SECONDS = 31_536_000


class ObservationType(StrEnum):
    OPERATIONAL = "operational"
    OUTAGE = "outage"
    CLOSURE = "closure"
    OBSTRUCTION = "obstruction"


class ReportFields(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    landmark_id: Identifier
    feature_id: Identifier
    observation_type: ObservationType
    observed_at: AwareDatetime
    source: Source
    valid_for_seconds: int = Field(default=3600, gt=0, le=MAX_VALIDITY_SECONDS, strict=True)

    @field_validator("observed_at")
    @classmethod
    def normalize_time(cls, timestamp: datetime) -> datetime:
        try:
            return timestamp.astimezone(UTC)
        except OverflowError as error:
            raise ValueError("Observation time is outside the supported UTC range") from error

    @field_validator("source")
    @classmethod
    def normalize_label(cls, source: str) -> str:
        label = " ".join(source.split())
        if not label.isprintable():
            raise ValueError("Source must be a printable label")
        return label

    @property
    def source_key(self) -> str:
        return self.source.casefold()


class ReportInput(ReportFields):
    @model_validator(mode="after")
    def validate_fixture(self):
        if self.feature_id not in building().report_landmarks.get(self.landmark_id, ()):
            raise ValueError("The feature must match a known reportable landmark")
        return self


class AccessibilityReport(ReportFields):
    id: int

    @computed_field
    @property
    def expires_at(self) -> datetime:
        return self.observed_at + timedelta(seconds=self.valid_for_seconds)

    def observation(self) -> Observation:
        return Observation(
            feature_id=self.feature_id,
            available=self.observation_type is ObservationType.OPERATIONAL,
            observed_at=self.observed_at,
            source=f"Saved report · {self.source_key}",
            valid_for_seconds=self.valid_for_seconds,
        )


class ReportStoreUnavailable(RuntimeError):
    """The local report database cannot be opened or queried."""


class ReportRepository(Protocol):
    def submit(self, report: ReportInput) -> tuple[AccessibilityReport, bool]: ...

    def get(self, report_id: int) -> AccessibilityReport | None: ...

    def page(self, *, feature_id: str | None, landmark_id: str | None,
             before_id: int | None, limit: int) -> list[AccessibilityReport]: ...

    def observed_through(self, as_of: datetime) -> Iterable[AccessibilityReport]: ...


def report_evidence(repository: ReportRepository, *, as_of: datetime,
                    monitored: Iterable[str] = (), observations: Iterable[Observation] = ()) -> EvidenceSnapshot:
    saved = [report.observation() for report in repository.observed_through(as_of)
             if report.feature_id in building().report_landmarks.get(report.landmark_id, ())]
    # Request-local sources and saved source labels have separate identities.
    simulated = [item.model_copy(update={"source": f"Simulation · {item.source}"}) for item in observations]
    return EvidenceSnapshot.from_observations(as_of, set(monitored) | {item.feature_id for item in saved}, [*saved, *simulated])
