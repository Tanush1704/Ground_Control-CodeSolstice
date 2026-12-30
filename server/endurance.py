"""Resource-constrained paths with explicit rest actions."""

from dataclasses import dataclass
from heapq import heappop, heappush
from itertools import count

import networkx as nx

from .accessibility import Endurance, Mobility
from .evidence import EvidenceSnapshot
from .mall_graph import building, feature_available

State = tuple[str | None, str]
RESTS = building().rests
ELEVATOR_SECONDS = building().layout["elevatorSeconds"]
SEATING_DETOUR_METRES = 8


def walking_mm(leg: dict) -> int:
    return 0 if leg.get("elevator") else round(leg["distance"] * 1000)


def suitability(site: dict, profile: Mobility, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None) -> str | None:
    feature = site["feature"]
    if not changes.get(feature, building().defaults[feature]):
        return "is temporarily unavailable." if building().defaults[feature] else "is a proposed bench."
    if not feature_available(feature, changes, evidence):
        return f"has {evidence.state(feature).value} evidence."
    if site.get("measurement") in {"estimated", "unknown"}:
        return f"has {site['measurement']} seating measurements."
    endurance = profile.endurance
    if endurance.rest_requirement == "back_and_arms" and not (site.get("back") and site.get("armrests")):
        return "does not provide both a backrest and armrests."
    if endurance.rest_requirement == "aid_space":
        aid_space = site.get("aidSpace")
        if aid_space is None:
            return "has no verified measurement for the space beside the seat."
        if aid_space < max(profile.hard.width, profile.hard.passage):
            return "does not provide the required space beside the seat."
    return None


@dataclass(eq=False)
class Arrival:
    state: State
    walked: int
    cost: float
    rests: int
    seen_seating: bool
    parent: "Arrival | None" = None
    rest: dict | None = None

    def dominates(self, other: "Arrival") -> bool:
        return self.walked <= other.walked and (self.cost, self.rests) <= (other.cost, other.rests)


@dataclass
class JourneySearch:
    destinations: dict[str, Arrival]
    arrivals: set[State]
    links: set[frozenset[str]]


def explore(graph: nx.DiGraph, start: State, initial_walked: float, profile: Mobility,
            changes: dict[str, bool], *, objective: str, evidence: EvidenceSnapshot | None = None) -> JourneySearch:
    endurance = profile.endurance
    limit = round(endurance.max_distance * 1000) if endurance.max_distance is not None else None
    preferred = objective == "cost"
    prefer_seating = preferred and profile.preferences.prefer_seating
    available = {node: site for node, site in building().rests.items() if suitability(site, profile, changes, evidence) is None}
    weight = objective
    # More distance remaining can make a later connection possible, even after a longer detour.
    frontiers: dict[tuple[State, bool], list[Arrival]] = {}
    queue = []
    order = count()
    result = JourneySearch({}, set(), set())

    def add(label: Arrival) -> None:
        key = label.state, label.seen_seating
        known = frontiers.get(key, [])
        if any(other.dominates(label) for other in known):
            return
        frontiers[key] = [other for other in known if not label.dominates(other)] + [label]
        heappush(queue, (label.cost, label.rests, next(order), label))

    def rank(label: Arrival) -> tuple[float, int]:
        penalty = SEATING_DETOUR_METRES if prefer_seating and not label.seen_seating else 0
        return label.cost + penalty, label.rests

    add(Arrival(start, round(initial_walked * 1000) if limit is not None else 0, 0, 0,
                prefer_seating and start[1] in available))
    while queue:
        _, _, _, current = heappop(queue)
        if current not in frontiers[current.state, current.seen_seating]:
            continue
        _, node = current.state
        result.arrivals.add(current.state)
        best = result.destinations.get(node)
        if best is None or rank(current) < rank(best):
            result.destinations[node] = current
        # A rest is an explicit choice at the node. Merely passing seating leaves the counter intact.
        if limit is not None and current.walked > 0 and node in available:
            rest_cost = endurance.rest_seconds * endurance.speed if preferred else 0
            if evidence and objective in {"cost", "trusted"}:
                rest_cost += evidence.penalty(available[node]["feature"])
            add(Arrival(current.state, 0, current.cost + rest_cost, current.rests + 1,
                        current.seen_seating, current, available[node]))
        for following, edge in graph[current.state].items():
            target = following[1]
            walked = current.walked
            if limit is not None:
                on_foot = walking_mm(building().graph[node][target])
                walked += on_foot
                if on_foot and walked > limit:
                    continue
            result.links.add(frozenset((node, target)))
            add(Arrival(following, walked, current.cost + edge[weight], current.rests,
                        current.seen_seating or (prefer_seating and target in available), current))
    return result


def itinerary(arrival: Arrival, endurance: Endurance) -> tuple[list[str], list[dict]]:
    steps = []
    current = arrival
    while current.parent is not None:
        steps.append(current)
        current = current.parent
    path = [current.state[1]]
    rests = []
    for step in reversed(steps):
        node = step.state[1]
        if step.rest is None:
            path.append(node)
        else:
            feature = step.rest["feature"]
            rests.append({"node": node, "feature": feature, "index": len(path) - 1, "seconds": endurance.rest_seconds})
    return path, rests
