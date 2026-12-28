"""Reproducible saved-report checks using isolated SQLite files."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from .accessibility import PRESETS
from .personalized import PersonalRouter
from .report_store import SQLiteReportRepository
from .reports import ObservationType, ReportInput, report_evidence
from .resilience import dependencies, validate_itinerary

AS_OF = datetime(2026, 1, 15, 12, tzinfo=UTC)


def report(kind: ObservationType, seconds: int, source: str, *, validity=300, fixture="west_lift"):
    landmark = {"west_lift": "west_ground", "east_lift": "east_ground", "garden_bench": "garden_bench_approach"}[fixture]
    return ReportInput(landmark_id=landmark, feature_id=fixture, observation_type=kind, source=source,
                       observed_at=AS_OF + timedelta(seconds=seconds), valid_for_seconds=validity)


OUTAGE = report(ObservationType.OUTAGE, -60, "Visitor", validity=120)
EXPIRED = report(ObservationType.OUTAGE, -120, "Visitor", validity=120)
OLDER = report(ObservationType.OPERATIONAL, -180, "Desk", validity=600)
RESTORED = report(ObservationType.OPERATIONAL, -10, "Desk")


@dataclass(frozen=True)
class Case:
    label: str
    reports: tuple[ReportInput, ...]
    expected_state: str
    expected_lift: str | None
    fixture: str = "west_lift"
    profile: str = "wheelchair"
    duplicate_count: int = 0


CASES = (
    Case("New outage from another session", (OUTAGE,), "unavailable", "east_lift"),
    Case("Duplicate retry with a longer validity", (OUTAGE, OUTAGE.model_copy(update={"valid_for_seconds": 3600})),
         "unavailable", "east_lift", duplicate_count=1),
    Case("Fresh reports disagree", (OLDER, OUTAGE), "conflicting", "east_lift"),
    Case("Older operating report arrives late", (OUTAGE, OLDER), "conflicting", "east_lift"),
    Case("Outage expires at the evaluation time", (OLDER, EXPIRED), "stale", "east_lift"),
    Case("New operating report follows expiry", (EXPIRED, RESTORED), "verified", "west_lift"),
    Case("Observation outside the route", (report(ObservationType.OBSTRUCTION, -10, "Visitor", fixture="garden_bench"),),
         "unavailable", "west_lift", fixture="garden_bench"),
    Case("Powered chair cannot use the narrower alternative",
         (report(ObservationType.OUTAGE, -10, "Visitor", fixture="east_lift"), RESTORED),
         "unavailable", None, fixture="east_lift", profile="powered"),
)


def run_case(case: Case, path: Path) -> dict:
    writer = SQLiteReportRepository(path)
    duplicate_count = 0
    original_expiry_retained = True
    previous = {}
    for item in case.reports:
        saved, created = writer.submit(item)
        if created:
            previous[saved.id] = saved.expires_at
        else:
            duplicate_count += 1
            original_expiry_retained &= previous[saved.id] == saved.expires_at

    reader = SQLiteReportRepository(path)
    observed_count = len(reader.page(feature_id=None, landmark_id=None, before_id=None, limit=100))
    profile = PRESETS[case.profile]
    baseline = PersonalRouter(profile, {}).choose("south", "cinema", "entrance", 6.1, objective="metres")
    begun = perf_counter()
    evidence = report_evidence(reader, as_of=AS_OF)
    router = PersonalRouter(profile, {}, evidence)
    plan = router.choose("south", "cinema", "entrance", 6.1, objective="metres")
    elapsed = (perf_counter() - begun) * 1000
    used = dependencies(plan) if plan else {}
    state = evidence.state(case.fixture)
    lift = next((feature for feature in ("west_lift", "east_lift") if feature in used), None)
    violations = len(validate_itinerary(plan, router, "entrance", 6.1)) if plan else 0
    false_clear = case.expected_state != "verified" and (state == "verified" or case.fixture in used)
    route_changed = (plan and plan["nodes"]) != (baseline and baseline["nodes"])
    matched = (state == case.expected_state and lift == case.expected_lift and bool(plan) == bool(case.expected_lift)
               and duplicate_count == case.duplicate_count and observed_count == len(case.reports) - duplicate_count
               and original_expiry_retained and not violations and not false_clear)
    return dict(label=case.label, fixture=case.fixture, expected_state=case.expected_state, state=state,
                lift=lift, matched=matched, false_clear=false_clear, violations=violations,
                route_changed=route_changed, duplicates=duplicate_count, latency_ms=round(elapsed, 2))


def evaluate_reports() -> dict:
    with TemporaryDirectory(prefix="groundcontrol-report-evaluation-") as directory:
        rows = [run_case(case, Path(directory) / f"case-{index}.sqlite3") for index, case in enumerate(CASES)]
    return dict(as_of=AS_OF.isoformat(), rows=rows, passed=sum(row["matched"] for row in rows),
                false_clears=sum(row["false_clear"] for row in rows),
                violations=sum(row["violations"] for row in rows))
