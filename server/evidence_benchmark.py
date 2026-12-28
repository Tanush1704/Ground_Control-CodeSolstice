"""Reproducible, request-local environmental evidence scenarios."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from statistics import mean
from time import perf_counter

from .accessibility import PRESETS
from .benchmark import METHODS, SCENARIOS, Scenario, select
from .evidence import EvidenceSnapshot, Observation, SimulationEvidence, UNCERTAIN_PENALTIES
from .mall_graph import encode_route
from .personalized import PersonalRouter
from .resilience import ResiliencePlanner, checkpoints, dependencies, validate_itinerary


AS_OF = datetime(2026, 12, 18, 12, tzinfo=UTC)


def observation(feature, available=True, *, age=0, validity=3600, source="Simulated inspection"):
    return Observation(feature_id=feature, available=available, source=source,
                       observed_at=AS_OF - timedelta(seconds=age), valid_for_seconds=validity)


def snapshot(*observations, monitored=(), minutes=0):
    return EvidenceSnapshot.resolve(SimulationEvidence(
        as_of=AS_OF + timedelta(minutes=minutes),
        monitored=set(monitored) | {item.feature_id for item in observations},
        observations=observations,
    ))


@dataclass(frozen=True)
class EvidenceCase:
    scenario: Scenario
    before: EvidenceSnapshot
    after: EvidenceSnapshot
    physical_closure: bool = False


def cases():
    for case in SCENARIOS:
        evidence = snapshot(observation(case.failed))
        yield EvidenceCase(case, evidence, evidence, True)

    east = observation("east_lift", validity=7200)
    west = observation("west_lift", age=2400)
    outage = observation("west_lift", False, age=-60, validity=300, source="Simulated breakdown")
    yield EvidenceCase(Scenario("West breakdown expires", "cinema", "wheelchair", "west_lift"),
                       snapshot(east, west, outage, minutes=1), snapshot(east, west, outage, minutes=6))
    yield EvidenceCase(Scenario("Fresh repair confirmation", "cinema", "wheelchair", "west_lift"),
                       snapshot(east, west, outage, minutes=6),
                       snapshot(east, west, outage, observation("west_lift", age=-420), minutes=7))
    yield EvidenceCase(Scenario("East outage with stale west lift", "cinema", "wheelchair", "east_lift"),
                       snapshot(east, observation("west_lift", age=3600)), snapshot(east, observation("west_lift", age=3600)), True)
    corridor = observation("west_corridor")
    disagreement = observation("west_corridor", False, age=-60, source="Simulated second source")
    yield EvidenceCase(Scenario("Conflicting corridor reports", "cinema", "wheelchair", "west_corridor"),
                       snapshot(corridor), snapshot(corridor, disagreement, minutes=1))
    yield EvidenceCase(Scenario("Conflicting report behind visitor", "cinema", "wheelchair", "west_corridor", behind=True),
                       snapshot(corridor), snapshot(corridor, disagreement, minutes=1))
    bench = observation("west_bench", validity=300)
    yield EvidenceCase(Scenario("Required rest evidence expires", "cafe", "elderly", "west_bench", 16),
                       snapshot(bench), snapshot(bench, minutes=5))
    yield EvidenceCase(Scenario("Unrelated ramp checked again", "cinema", "wheelchair", "washroom_ramp"),
                       snapshot(observation("washroom_ramp")),
                       snapshot(observation("washroom_ramp"), observation("washroom_ramp", age=-300), minutes=5))


def slice_route(plan, start=0, end=None):
    end = len(plan["nodes"]) - 1 if end is None else end
    return encode_route(plan["nodes"][start:end + 1]) | {
        "rests": [stop | {"index": stop["index"] - start} for stop in plan.get("rests", []) if start <= stop["index"] < end],
    }


def evidence_issues(plan, evidence):
    return {key: evidence.state(key) for key in dependencies(plan) if evidence.state(key) not in (None, "verified")}


def run_case(method: str, case: EvidenceCase, engines: dict) -> dict:
    scenario = case.scenario
    profile = PRESETS[scenario.profile]
    profile = profile.model_copy(update={"endurance": profile.endurance.model_copy(update={"max_distance": scenario.limit})})
    start = "entrance"
    end = scenario.end
    changed = scenario.changes | ({scenario.failed: False} if case.physical_closure else {})

    def plan(path_start, changes, state, previous=None, walked=0):
        if method != "evidence":
            return select(method, path_start, end, profile, changes, previous, walked)
        return ResiliencePlanner(profile, changes, state).recommend(path_start, end, previous, walked, "resilient")[0]

    def timed(path_start, changes, state, previous=None, walked=0):
        begun = perf_counter()
        value = plan(path_start, changes, state, previous, walked)
        return value, (perf_counter() - begun) * 1000

    def validate(path, changes, previous=None, walked=0):
        key = tuple(sorted(changes.items()))
        if key not in engines:
            engines[key] = PersonalRouter(profile, changes)
        return validate_itinerary(path, engines[key], previous, walked)

    primary, latency = timed(start, scenario.changes, case.before)
    result = {"verified": False, "uncertain": False, "violations": 0, "recovered": False,
              "unnecessary": False, "planning_ms": latency, "replanning_ms": None}
    if not primary:
        return result
    issues = evidence_issues(primary, case.before)
    result["verified"] = not issues and not validate(primary, scenario.changes)
    result["uncertain"] = any(state in UNCERTAIN_PENALTIES for state in issues.values())

    used = dependencies(primary).get(scenario.failed, [])
    if scenario.behind and used:
        index = min(used[-1] + 1, len(primary["legs"]))
    else:
        index = used[0] if used else min(1, len(primary["legs"]))
    point = list(checkpoints(primary, None, 0))[index]
    travelled = slice_route(primary, end=index)
    prefix_issues = validate(travelled, scenario.changes)
    result["violations"] = len(prefix_issues)
    if prefix_issues or evidence_issues(travelled, case.before):
        return result

    remaining = slice_route(primary, start=index)
    remaining_issues = validate(remaining, changed, point.previous, point.walked)
    uncertain = evidence_issues(remaining, case.after)
    affected = scenario.failed in dependencies(remaining)
    if method == "evidence":
        replan = bool(remaining_issues or uncertain)
    elif method == "resilient":
        replan = case.physical_closure and affected
    else:
        replan = True
    recovery = remaining
    if replan:
        result["unnecessary"] = not affected and not remaining_issues and not uncertain
        recovery, result["replanning_ms"] = timed(point.node, changed, case.after, point.previous, point.walked)
    if recovery:
        violations = validate(recovery, changed, point.previous, point.walked)
        result["violations"] += len(violations)
        result["recovered"] = not violations and not evidence_issues(recovery, case.after)
    return result


def evidence_benchmark() -> dict:
    suite = tuple(cases())
    rows = []
    runs = []
    methods = METHODS | {"evidence": "Evidence-aware routing"}
    cache = [{} for _ in suite]
    for method, label in methods.items():
        results = [run_case(method, case, engines) for case, engines in zip(suite, cache)]
        runs.extend({"strategy": method, "scenario": case.scenario.name, **result}
                    for case, result in zip(suite, results))
        row = {key: sum(result[key] for result in results)
               for key in ("verified", "uncertain", "violations", "recovered", "unnecessary")}
        replans = [result["replanning_ms"] for result in results if result["replanning_ms"] is not None]
        rows.append({"id": method, "label": label, **row, "stranded": len(suite) - row["recovered"],
                     "planning_ms": round(mean(result["planning_ms"] for result in results), 2),
                     "replanning_ms": round(mean(replans), 2) if replans else None})
    return {"scenarios": [case.scenario.name for case in suite], "strategies": rows, "runs": runs}
