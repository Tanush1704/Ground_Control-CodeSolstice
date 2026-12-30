"""Resolve time-bounded infrastructure observations independently of simulation state."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StringConstraints, field_validator, model_validator


class InfrastructureState(StrEnum):
    VERIFIED = "verified"
    STALE = "stale"
    UNAVAILABLE = "unavailable"
    UNKNOWN = "unknown"
    CONFLICTING = "conflicting"


NonEmptyText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class ScannerReport(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    landmark_id: NonEmptyText
    input: Literal["camera", "upload", "sample"]
    kind: Literal["notice", "obstruction"]


class Observation(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    feature_id: NonEmptyText
    available: StrictBool
    observed_at: AwareDatetime
    source: NonEmptyText
    valid_for_seconds: float = Field(gt=0, le=31_536_000, allow_inf_nan=False)
    uncertainty_metres: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    scanner: ScannerReport | None = None

    @model_validator(mode="after")
    def scanner_is_disruption_only(self):
        if self.scanner and (self.available or self.uncertainty_metres is not None):
            raise ValueError("A visitor-confirmed scanner report can only mark a disruption, without clearance measurements")
        return self

    @field_validator("observed_at")
    @classmethod
    def normalize_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


def resolve_state(feature_id: str, observations: Iterable[Observation], *, as_of: datetime) -> InfrastructureState:
    """Resolve evidence for a fixture at a timezone-aware instant."""
    if as_of.utcoffset() is None:
        raise ValueError("Evidence evaluation time must include a timezone")
    evaluation_time = as_of.astimezone(UTC)
    recorded = [
        observation for observation in observations
        if observation.feature_id == feature_id and observation.observed_at <= evaluation_time
    ]
    if not recorded:
        return InfrastructureState.UNKNOWN

    # A source's later report supersedes its earlier reports, even after expiry.
    latest_by_source: dict[str, datetime] = {}
    for observation in recorded:
        previous = latest_by_source.get(observation.source, observation.observed_at)
        latest_by_source[observation.source] = max(previous, observation.observed_at)

    fresh = [
        observation for observation in recorded
        if observation.observed_at == latest_by_source[observation.source]
        and (evaluation_time - observation.observed_at).total_seconds() < observation.valid_for_seconds
    ]
    if not fresh:
        return InfrastructureState.STALE

    reports = {observation.available for observation in fresh}
    if len(reports) > 1:
        return InfrastructureState.CONFLICTING
    if False in reports:
        return InfrastructureState.UNAVAILABLE

    # An older availability report cannot clear a breakdown once it expires.
    latest_confirmation = max(observation.observed_at for observation in fresh)
    if any(not observation.available and observation.observed_at >= latest_confirmation for observation in recorded):
        return InfrastructureState.STALE
    return InfrastructureState.VERIFIED


UNCERTAIN_PENALTIES = {
    InfrastructureState.STALE: 12,
    InfrastructureState.UNKNOWN: 20,
    InfrastructureState.CONFLICTING: 35,
}


class SimulationEvidence(BaseModel):
    """A request-local simulation input. Reports never become shared operational data."""

    model_config = ConfigDict(extra="forbid")

    as_of: AwareDatetime
    monitored: frozenset[NonEmptyText] = Field(max_length=40)
    observations: tuple[Observation, ...] = Field(default=(), max_length=200)


@dataclass(frozen=True)
class FeatureEvidence:
    state: InfrastructureState
    observations: tuple[Observation, ...]
    recheck_at: datetime | None = None

    def payload(self) -> dict:
        return {"state": self.state.value, "recheck_at": self.recheck_at, "observations": [
            item.model_dump(mode="json", exclude={"scanner"} if item.scanner is None else None)
            for item in self.observations
        ]}


@dataclass(frozen=True)
class EvidenceSnapshot:
    as_of: datetime
    features: dict[str, FeatureEvidence]

    @classmethod
    def resolve(cls, simulation: SimulationEvidence) -> "EvidenceSnapshot":
        return cls.from_observations(simulation.as_of, simulation.monitored, simulation.observations)

    @classmethod
    def from_observations(cls, as_of: datetime, monitored: Iterable[str],
                          observations: Iterable[Observation]) -> "EvidenceSnapshot":
        if as_of.utcoffset() is None:
            raise ValueError("Evidence evaluation time must include a timezone")
        now = as_of.astimezone(UTC)
        reports: dict[str, list[Observation]] = {feature: [] for feature in sorted(monitored)}
        for item in observations:
            if item.feature_id in reports and item.observed_at <= now:
                reports[item.feature_id].append(item)
        features = {}
        for feature, entries in reports.items():
            latest: dict[str, datetime] = {}
            for item in entries:
                latest[item.source] = max(latest.get(item.source, item.observed_at), item.observed_at)
            current = tuple(sorted((item for item in entries if item.observed_at == latest[item.source]),
                                   key=lambda item: (item.observed_at, item.source, item.available), reverse=True))
            state = resolve_state(feature, entries, as_of=now)
            expiries = set()
            last_timestamp = datetime.max.replace(tzinfo=UTC)
            for item in current:
                validity = timedelta(seconds=item.valid_for_seconds)
                if now - item.observed_at < validity and item.observed_at <= last_timestamp - validity:
                    expiries.add(item.observed_at + validity)
            deadline = next((expiry for expiry in sorted(expiries) if resolve_state(feature, entries, as_of=expiry) != state), None)
            features[feature] = FeatureEvidence(state, current, deadline)
        return cls(now, features)

    def state(self, feature: str) -> InfrastructureState | None:
        record = self.features.get(feature)
        return record.state if record else None

    def penalty(self, feature: str) -> float:
        record = self.features.get(feature)
        if record is None:
            return 0
        if record.state is InfrastructureState.VERIFIED:
            return min(3 * (self.as_of - report.observed_at).total_seconds() / report.valid_for_seconds
                       for report in record.observations if report.available)
        return UNCERTAIN_PENALTIES.get(record.state, 0)

    def summary(self, fixtures: Iterable[str]) -> dict:
        states = {key: self.features[key].state.value for key in sorted(set(fixtures) & self.features.keys())}
        return {
            "status": "uncertain" if any(state in UNCERTAIN_PENALTIES for state in states.values())
            else "verified" if states else "simulation",
            "features": states,
            "freshness_cost": round(sum(self.penalty(key) for key in states), 3),
        }

    def payload(self) -> dict:
        return {"as_of": self.as_of.isoformat(), "features": {key: record.payload() for key, record in self.features.items()}}
