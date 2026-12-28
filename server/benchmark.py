"""Reproducible simulated disruptions, scored by the same physical rules."""

from dataclasses import dataclass, field
from statistics import mean
from time import perf_counter

import networkx as nx

from .accessibility import Mobility, PRESETS
from .mall_graph import GRAPH, encode_route
from .personalized import PersonalRouter
from .resilience import ResiliencePlanner, checkpoints, dependencies, validate_itinerary
from .routing import filtered_graph, route


@dataclass(frozen=True)
class Scenario:
    name: str
    end: str
    profile: str
    failed: str
    limit: float | None = None
    changes: dict[str, bool] = field(default_factory=dict)
    behind: bool = False


SCENARIOS = (
    Scenario("West elevator outage", "cinema", "wheelchair", "west_lift"),
    Scenario("West corridor closure", "cinema", "wheelchair", "west_corridor"),
    Scenario("Powered chair · east elevator outage", "cinema", "powered", "east_lift"),
    Scenario("Washroom ramp closure", "washroom", "wheelchair", "washroom_ramp"),
    Scenario("East bench becomes unavailable", "market", "wheelchair", "east_bench", 28, {"east_bench": True}),
    Scenario("Garden seat becomes unavailable", "market", "wheelchair", "garden_bench", 28, {"east_bench": True}),
    Scenario("West bench becomes unavailable", "cafe", "elderly", "west_bench", 16),
    Scenario("Cinema doorway closure", "cinema", "wheelchair", "cinema_door"),
    Scenario("Main entrance closes behind visitor", "cinema", "wheelchair", "main_entry", behind=True),
    Scenario("Blocks east corridor with alternative lift", "upper_exit", "pedestrian", "east_corridor"),
)

METHODS = {
    "conventional": "Conventional shortest path",
    "binary": "Binary step-free routing",
    "personalized": "Personalised accessibility routing",
    "resilient": "GroundControl resilience-aware routing",
}


def select(method: str, start: str, end: str, profile: Mobility, changes: dict,
           previous: str | None = None, walked: float = 0):
    if method == "conventional":
        return route(start, end, None, changes)
    if method == "binary":
        graph = nx.subgraph_view(filtered_graph(None, changes), filter_edge=lambda a, b:
                                 (GRAPH[a][b].get("survey") or {}).get("kind") not in {"stairs", "escalator"})
        try:
            return encode_route(nx.dijkstra_path(graph, start, end, weight="distance"))
        except nx.NetworkXNoPath:
            return None
    if method == "personalized":
        return PersonalRouter(profile, changes).choose(start, end, previous, walked)
    return ResiliencePlanner(profile, changes).recommend(start, end, previous, walked, "resilient")[0]


def execute(method: str, case: Scenario) -> dict:
    start = "entrance"
    base = PRESETS[case.profile]
    profile = base.model_copy(update={"endurance": base.endurance.model_copy(update={"max_distance": case.limit})})
    began = perf_counter()
    plan = select(method, start, case.end, profile, case.changes)
    duration = perf_counter() - began
    result = {"recovered": False, "violations": 0, "recovery_m": None, "additional_m": None, "planning_ms": duration * 1000}
    if not plan:
        return result

    uses = dependencies(plan).get(case.failed)
    # If the policy avoids the interrupted fixture, trigger after its first leg.
    # Otherwise trigger just before entry or before the scheduled rest.
    index = min(1, len(plan["legs"])) if case.behind or not uses else uses[0]
    point = list(checkpoints(plan, None, 0))[index]
    completed = encode_route(plan["nodes"][:index + 1]) | {
        "rests": [stop for stop in plan.get("rests", []) if stop["index"] < index],
    }
    violations = validate_itinerary(completed, PersonalRouter(profile, case.changes))
    result["violations"] += len(violations)
    if violations:
        return result

    changed = case.changes | {case.failed: False}
    began = perf_counter()
    recovery = select(method, point.node, case.end, profile, changed, point.previous, point.walked)
    result["planning_ms"] += (perf_counter() - began) * 1000
    if not recovery:
        return result
    violations = validate_itinerary(recovery, PersonalRouter(profile, changed), point.previous, point.walked)
    result["violations"] += len(violations)
    if violations:
        return result

    return result | {"recovered": True, "recovery_m": recovery["distance"],
                     "additional_m": round(recovery["distance"] - point.remaining, 1)}


def benchmark() -> dict:
    runs = []
    rows = []
    for method, label in METHODS.items():
        results = []
        for case in SCENARIOS:
            result = execute(method, case)
            results.append(result)
            runs.append({"strategy": method, "scenario": case.name, **result,
                         "planning_ms": round(result["planning_ms"], 2)})
        recoveries = [result for result in results if result["recovered"]]
        rows.append({
            "id": method, "label": label, "recovered": len(recoveries), "stranded": len(SCENARIOS) - len(recoveries),
            "violations": sum(result["violations"] for result in results),
            "recovery_m": round(mean(result["recovery_m"] for result in recoveries), 1) if recoveries else None,
            "additional_m": round(mean(result["additional_m"] for result in recoveries), 1) if recoveries else None,
            "planning_ms": round(mean(result["planning_ms"] for result in results), 2),
        })
    return {"scenarios": [case.name for case in SCENARIOS], "strategies": rows, "runs": runs}
