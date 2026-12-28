"""Deterministic single-failure checks over personalized journeys."""

from dataclasses import dataclass
from math import hypot
from typing import Literal

from .accessibility import Mobility
from .endurance import suitability, walking_mm
from .evidence import EvidenceSnapshot
from .mall_graph import building, closed_feature, edge_blockers, encode_leg, feature_available
from .personalized import Decision, PersonalRouter, Restrictions, metres, place
from .routing import route

Strategy = Literal["shortest", "effort", "resilient", "balanced"]
MAX_CANDIDATES = 12


@dataclass(frozen=True)
class Checkpoint:
    index: int
    node: str
    previous: str | None
    walked: float
    remaining: float


def checkpoints(plan: dict, previous: str | None, walked: float):
    rests = {stop["index"] for stop in plan.get("rests", [])}
    remaining = sum(leg["distance"] for leg in plan["legs"])
    for index, node in enumerate(plan["nodes"]):
        yield Checkpoint(index, node, previous, round(walked, 3), round(max(0, remaining), 3))
        if index in rests:
            walked = 0
        if index < len(plan["legs"]):
            leg = plan["legs"][index]
            walked += walking_mm(leg) / 1000
            remaining -= leg["distance"]
        previous = node


def dependencies(plan: dict) -> dict[str, list[int]]:
    uses: dict[str, list[int]] = {}
    for index, leg in enumerate(plan["legs"]):
        for feature in dict.fromkeys(key for key in (*edge_blockers(leg), leg.get("boarding")) if key):
            uses.setdefault(feature, []).append(index)
    for stop in plan.get("rests", []):
        uses.setdefault(stop["feature"], []).append(stop["index"])
    return uses


def why_no_recovery(planner: PersonalRouter, point: Checkpoint, end: str) -> str:
    if alternative := planner.uncertain_alternative(point.node, end, point.previous, point.walked, None):
        uncertain = [building().features[key]["label"] for key, state in alternative["evidence"]["features"].items() if state != "verified"]
        return "No verified recovery. The possible route relies on uncertain evidence for " + ", ".join(uncertain) + "."
    open_path = route(point.node, end, None, planner.changes)
    if open_path is None:
        return "The closure disconnects the destination from this point."
    if end in planner.best_paths(point.node, point.previous) and planner.profile.endurance.max_distance is not None:
        return f"No sequence of compatible rests fits the remaining {metres(max(0, planner.profile.endurance.max_distance - point.walked))} of continuous walking."
    step_free = route(point.node, end, "wheelchair", planner.changes)
    reasons = planner.decisions_on(step_free["nodes"], point.previous) if step_free else []
    reasons += planner.decisions_on(open_path["nodes"], point.previous)
    if reasons:
        reason = next((issue for issue in reasons if issue.code in {"door_width", "cabin_size", "turning_clearance"}), reasons[0])
        return f"{reason.name} {reason.detail}"
    return "No verified recovery route meets the profile’s clearance, turning, and mobility requirements."


class ResiliencePlanner:
    def __init__(self, profile: Mobility, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None,
                 restrictions: Restrictions = Restrictions()):
        self.restrictions = restrictions
        self.profile = profile
        self.changes = changes
        self.evidence = evidence
        self.planners = {}
        self.plans = {}

    def planner(self, failed: str | None = None) -> PersonalRouter:
        if failed not in self.planners:
            scenario = self.changes if failed is None else self.changes | {failed: False}
            self.planners[failed] = PersonalRouter(self.profile, scenario, self.evidence, self.restrictions)
        return self.planners[failed]

    def choose(self, start: str, end: str, previous: str | None, walked: float, objective: str, failed: str | None = None):
        key = (start, end, previous, round(walked, 3), objective, failed)
        if key not in self.plans:
            self.plans[key] = self.planner(failed).choose(start, end, previous, walked, objective=objective)
        return self.plans[key]

    def evaluate(self, plan: dict, previous: str | None = None, walked: float = 0):
        points = list(checkpoints(plan, previous, walked))
        end = plan["nodes"][-1]
        failures = []
        for feature, uses in dependencies(plan).items():
            if not feature_available(feature, self.changes, self.evidence):
                continue
            # Check departure and the last safe waypoint before each exposure.
            indexes = sorted({0, *uses})
            checks = []
            for index in indexes:
                point = points[index]
                fallback = self.choose(point.node, end, point.previous, point.walked, "trusted" if self.evidence else "metres", feature)
                additional = round(fallback["distance"] - point.remaining, 1) if fallback else None
                checks.append({
                    "index": index, "node": point.node, "waypoint": place(point.node),
                    "walking_since_rest": point.walked,
                    "recovery_distance": fallback["distance"] if fallback else None,
                    "additional_distance": additional,
                    "recovery_nodes": fallback["nodes"] if fallback else None,
                    "recovery_features": list(dependencies(fallback)) if fallback else [],
                    **({"recovery_evidence": fallback.get("evidence") if fallback else None} if self.evidence else {}),
                    "reason": None if fallback else why_no_recovery(self.planner(feature), point, end),
                })
            failures.append({
                "id": feature, "label": building().features[feature]["label"], "last_use": max(uses),
                "single_point": any(check["recovery_distance"] is None for check in checks), "checks": checks,
            })
        return failures

    def recommend(self, start: str, end: str, previous: str | None, walked: float, strategy: Strategy):
        shortest = self.choose(start, end, previous, walked, "metres")
        if shortest is None:
            return None, None
        if strategy in {"shortest", "effort"}:
            plan = shortest if strategy == "shortest" else self.choose(start, end, previous, walked, "effort")
            return plan, self.report(plan, self.evaluate(plan, previous, walked), shortest, 1, strategy)
        preference = self.choose(start, end, previous, walked, "cost")
        effort = self.choose(start, end, previous, walked, "effort")
        candidates = {}

        def add(plan: dict | None):
            if not plan:
                return
            signature = (tuple(plan["nodes"]), tuple((stop["feature"], stop["index"]) for stop in plan["rests"]))
            candidates.setdefault(signature, plan)

        for plan in (preference, shortest, effort):
            add(plan)
        fixtures = dict.fromkeys(feature for plan in candidates.values() for feature in dependencies(plan))
        for feature in fixtures:
            if len(candidates) >= MAX_CANDIDATES:
                break
            # This adds realistic alternatives through another lift or rest area without changing live infrastructure.
            alternative = self.choose(start, end, previous, walked, "metres", feature)
            if alternative:
                add(self.planner().describe_route(alternative["nodes"], alternative["rests"], previous))

        def rank(item):
            plan, failures = item
            critical = sum(failure["single_point"] for failure in failures)
            lost = sum(check["recovery_distance"] is None for failure in failures for check in failure["checks"])
            recovery = max([0, *(check["additional_distance"] for failure in failures for check in failure["checks"]
                                 if check["additional_distance"] is not None)])
            if strategy == "resilient":
                return critical, lost, plan.get("evidence", {}).get("freshness_cost", 0), recovery, plan["effort"], plan["distance"]
            # Same units as travel distance. Keep soft profile preferences in the balanced choice.
            risk = 18 * critical + 4 * lost + .25 * recovery
            turn_cost = sum(self.planner().preference_cost(prior, a, b) for prior, a, b in
                            zip([previous, *plan["nodes"]], plan["nodes"], plan["nodes"][1:]))
            seating_cost = 0
            if self.profile.preferences.prefer_seating and not any(
                node in building().rests and suitability(building().rests[node], self.profile, self.changes, self.evidence) is None for node in plan["nodes"]
            ):
                seating_cost = 8
            rest_cost = plan["rest_seconds"] * self.profile.endurance.speed
            return plan["distance"] + .15 * plan["effort"] + risk + turn_cost + seating_cost + rest_cost + 2 * plan.get("evidence", {}).get("freshness_cost", 0),

        evaluated = [(plan, self.evaluate(plan, previous, walked)) for plan in candidates.values()]
        plan, failures = min(evaluated, key=rank)
        shortest_failures = next(checks for candidate, checks in evaluated if candidate["nodes"] == shortest["nodes"]
                                 and candidate["rests"] == shortest["rests"])
        return plan, self.report(plan, failures, shortest, len(candidates), strategy, shortest_failures)

    @staticmethod
    def report(plan, failures, shortest, candidates, strategy, shortest_failures=None):
        extra = round(plan["distance"] - shortest["distance"], 1)
        critical = sum(failure["single_point"] for failure in failures)
        message = {
            "shortest": "Prioritises distance among verified routes.",
            "effort": "Prioritises lower modelled physical effort, including stairs, ramps, manual doors and turns.",
            "resilient": "Prioritises recoverability at the tested waypoints, then recovery distance and physical effort.",
            "balanced": "Balances travel distance, physical effort, profile preferences and tested recoverability.",
        }[strategy]
        if extra > 0 and strategy in {"resilient", "balanced"}:
            message += f" This route adds {metres(extra)} over the shortest feasible route."
            if shortest_failures is not None:
                avoided = [item["label"] for item in shortest_failures if item["single_point"] and not any(
                    chosen["id"] == item["id"] and chosen["single_point"] for chosen in failures)]
                if avoided:
                    message += f" It avoids relying on {', '.join(avoided)} at points without verified recovery."
        return {"strategy": strategy, "rationale": message, "candidates": candidates, "extra_vs_shortest": extra,
                "critical": critical, "effort": plan["effort"], "failures": failures}


@dataclass(frozen=True)
class Segment:
    source: str
    target: str
    progress: float


def recovery_prefixes(segment: Segment, profile: Mobility, changes: dict[str, bool], walked: float, evidence: EvidenceSnapshot | None = None):
    a, b = segment.source, segment.target
    leg = encode_leg(a, b)
    leg["walking_distance"] = walking_mm(leg) / 1000
    edge = building().graph[a][b]
    survey = edge.get("survey") or {}
    features = (*edge_blockers(edge), *((leg["boarding"],) if leg["boarding"] else ()))
    closed = bool(edge["obstacle"] or any(not feature_available(feature, changes, evidence) for feature in features))
    may_turn = (survey.get("kind") == "passage" and not leg["gate"]
                and (survey.get("clearWidth") or 0) >= max(profile.hard.turning, hypot(profile.hard.width, profile.hard.length)))
    if closed:
        landing = int(segment.progress >= .5)
        destinations = [landing] if landing or may_turn or leg["elevator"] or leg["boarding"] else []
    elif may_turn:
        destinations = [1, 0]
    else:
        destinations = [1]

    for to in destinations:
        fraction = abs(to - segment.progress)
        remaining = fraction * leg["walking_distance"]
        limit = profile.endurance.max_distance
        if remaining and limit is not None and walked + remaining > limit + .0005:
            continue
        yield (b if to else a), (a if to else b), walked + remaining, {
            "edge": leg, "from": segment.progress, "to": to, "exitOnly": closed,
        }


def validate_itinerary(plan: dict, planner: PersonalRouter, previous: str | None = None, walked: float = 0):
    issues = planner.decisions_on(plan["nodes"], previous)
    recorded = {stop["index"]: stop for stop in plan.get("rests", [])}
    limit = planner.profile.endurance.max_distance
    for point in checkpoints(plan, previous, walked):
        if limit is not None and point.walked > limit + .0005:
            issues.append(Decision(place(point.node), "walking_endurance", "exceeds the continuous walking limit."))
        if point.index in recorded:
            seat = building().rests.get(point.node)
            if not seat or seat["feature"] != recorded[point.index]["feature"] or suitability(seat, planner.profile, planner.changes, planner.evidence):
                issues.append(Decision(place(point.node), "rest_unsuitable", "does not offer a suitable, available rest."))
    return list(dict.fromkeys(issues))
