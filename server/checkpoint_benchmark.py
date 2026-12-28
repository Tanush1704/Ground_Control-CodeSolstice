"""Fixed synthetic checkpoint scenarios with independent validation from the actual location."""

from dataclasses import dataclass
from statistics import mean
from time import perf_counter

from .accessibility import PRESETS
from .evidence_benchmark import cases, evidence_issues, slice_route
from .personalized import PersonalRouter
from .recovery import RecoveryInput, Reports, checked_report, recover
from .resilience import ResiliencePlanner, checkpoints, dependencies, validate_itinerary


@dataclass(frozen=True)
class Scenario:
    name: str
    at: str
    assumed: str
    previous: str
    end: str = "cinema"
    reason: str = "missed"
    affected: str | None = None
    preset: str = "wheelchair"
    walked: float = 0
    limit: float | None = None
    remaining: bool = False


SCENARIOS = (
    Scenario("Missed reception checkpoint", "south", "west_ground", "entrance"),
    Scenario("Wrong-floor elevator lobby assumption", "east_ground", "east_upper", "market_hall", reason="unexpected"),
    Scenario("Blocked connection at the north junction", "transfer_north", "transfer_north", "transfer_south",
             reason="blocked", affected="fashion_hall", remaining=True),
    Scenario("West elevator unavailable", "west_ground", "west_ground", "fashion_hall", reason="elevator", affected="west_lift", remaining=True),
    Scenario("Reported turn at reception", "south", "south", "entrance", end="fashion",
             reason="turn", affected="transfer_south", remaining=True),
    Scenario("Seat within remaining endurance", "south", "south", "entrance", end="fashion", reason="rest", preset="elderly", walked=12, limit=16),
    Scenario("No seat within remaining endurance", "south", "south", "entrance", end="fashion", reason="rest", preset="elderly", walked=15, limit=16),
    Scenario("West lift report with east lift ahead", "east_ground", "east_ground", "market_hall", reason="elevator", affected="west_lift", remaining=True),
    Scenario("Correct landmark with usable itinerary", "market_hall", "market_hall", "center_ground", end="market", remaining=True),
)


def with_limit(preset, limit):
    base = PRESETS[preset]
    return base.model_copy(update={"endurance": base.endurance.model_copy(update={"max_distance": limit})})


def run_scenario(case: Scenario):
    profile = with_limit(case.preset, case.limit)
    prior = PersonalRouter(profile, {}).choose(case.at, case.end, case.previous, case.walked, objective="metres") if case.remaining else None
    request = RecoveryInput(reason=case.reason, affected=case.affected, remaining=prior["nodes"] if prior else [],
                            rest_stops={stop["index"]: stop["feature"] for stop in prior["rests"]} if prior else {})
    changes, reports = checked_report(case.reason, case.affected, case.at, case.previous, {}, Reports())
    judge = PersonalRouter(profile, changes, restrictions=reports.restrictions(case.at, case.previous))
    still_valid = prior and not validate_itinerary(prior, judge, case.previous, case.walked)
    results = []
    for method in ("assumed", "checkpoint"):
        begun = perf_counter()
        if method == "assumed":
            assumed_previous = case.previous if case.assumed == case.at else None
            candidate = ResiliencePlanner(profile, changes, restrictions=reports.restrictions(case.assumed, assumed_previous))
            plan = candidate.recommend(case.assumed, case.end, assumed_previous, case.walked, "balanced")[0]
            outcome = "destination" if plan else "hold"
        else:
            result = recover(request, profile, case.at, case.end, case.previous, case.walked, {}, None, "balanced", Reports())
            outcome = result["outcome"]
            plan = prior if outcome == "keep" else result["routes"]["accessible"] if result["routes"] else None
        latency = (perf_counter() - begun) * 1000
        wrong_origin = bool(plan and plan["nodes"][0] != case.at)
        violations = validate_itinerary(plan, judge, case.previous if not wrong_origin else None, case.walked) if plan else []
        recovered = bool(plan and not wrong_origin and not violations and plan["nodes"][-1] == case.end)
        supported = bool(outcome == "rest" and not wrong_origin and not violations)
        results.append({"id": method, "scenario": case.name, "recovered": recovered, "assisted_rest": supported,
                        "stranded": not recovered, "violations": len(violations), "wrong_origin": wrong_origin,
                        "unnecessary": bool(still_valid and outcome != "keep"), "ms": latency})
    return results


def audit_stranded():
    results = []
    for case in cases():
        scenario = case.scenario
        profile = with_limit(scenario.profile, scenario.limit)
        primary = ResiliencePlanner(profile, scenario.changes, case.before).recommend(
            "entrance", scenario.end, None, 0, "resilient")[0]
        if not primary:
            continue
        used = dependencies(primary).get(scenario.failed, [])
        index = min(used[-1] + 1, len(primary["legs"])) if scenario.behind and used else used[0] if used else min(1, len(primary["legs"]))
        point = list(checkpoints(primary, None, 0))[index]
        travelled = slice_route(primary, end=index)
        if validate_itinerary(travelled, PersonalRouter(profile, scenario.changes)) or evidence_issues(travelled, case.before):
            continue
        changed = scenario.changes | ({scenario.failed: False} if case.physical_closure else {})
        remaining = slice_route(primary, start=index)
        judge = PersonalRouter(profile, changed, case.after)
        if not validate_itinerary(remaining, judge, point.previous, point.walked):
            continue
        if ResiliencePlanner(profile, changed, case.after).recommend(point.node, scenario.end, point.previous, point.walked, "resilient")[0]:
            continue
        result = recover(RecoveryInput(reason="unexpected"), profile, point.node, scenario.end, point.previous,
                         point.walked, changed, case.after, "resilient", Reports(), landmark_required=False)
        results.append({"scenario": scenario.name, "waypoint": point.node, "outcome": result["outcome"],
                        "message": result["message"]})
    return results


def checkpoint_benchmark():
    runs = [row for scenario in SCENARIOS for row in run_scenario(scenario)]
    rows = []
    for id_, label in (("assumed", "Replan from assumed position"), ("checkpoint", "Confirmed checkpoint recovery")):
        group = [row for row in runs if row["id"] == id_]
        totals = {key: sum(row[key] for row in group) for key in
                  ("recovered", "assisted_rest", "stranded", "wrong_origin", "violations", "unnecessary")}
        rows.append({"id": id_, "label": label, **totals, "ms": round(mean(row["ms"] for row in group), 2)})
    return {"scenarios": [case.name for case in SCENARIOS], "strategies": rows, "runs": runs, "audit": audit_stranded()}
