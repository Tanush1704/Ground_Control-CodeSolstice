"""Routing and infrastructure analysis over the shared synthetic floor plan."""

from dataclasses import dataclass
from statistics import mean
from typing import Literal

import networkx as nx

from .accessibility import Mobility
from .evidence import EvidenceSnapshot
from .mall_graph import building, GRAPH, closed_feature, encode_route, feature_available, straight_line
from .personalized import PersonalRouter

Profile = Literal["pedestrian", "wheelchair", "elderly"]
RoutingProfile = Profile | Mobility

@dataclass(frozen=True)
class Constraints:
    min_width: float
    max_gradient: float
    allow_stairs: bool
    excluded_surfaces: frozenset[str] = frozenset()


CONSTRAINTS = {
    "pedestrian": Constraints(0.55, 0.35, True),
    "wheelchair": Constraints(1.2, 0.083, False, frozenset({"loose_gravel", "deep_carpet"})),
    "elderly": Constraints(1.0, 0.083, False, frozenset({"loose_gravel"})),
}


def rejection(edge: dict, profile: Profile | None, changes: dict[str, bool]) -> str | None:
    if edge["obstacle"] or closed_feature(edge, changes):
        return "closed"
    if profile is None:
        return None
    limits = CONSTRAINTS[profile]
    if edge["stairs"] and not limits.allow_stairs:
        return "stairs"
    if edge["width"] < limits.min_width:
        return "narrow passage"
    if abs(edge["gradient"]) > limits.max_gradient:
        return "steep gradient"
    if edge["surface"] in limits.excluded_surfaces:
        return "unsuitable surface"
    if profile in edge["restrictions"]:
        return "visitor restriction"
    return None


def filtered_graph(profile: Profile | None, changes: dict[str, bool]) -> nx.Graph:
    return nx.subgraph_view(building().graph, filter_edge=lambda a, b: rejection(building().graph[a][b], profile, changes) is None)


def route(start: str, end: str, profile: Profile | None, changes: dict[str, bool]) -> dict | None:
    graph = filtered_graph(profile, changes)
    try:
        path = (
            nx.dijkstra_path(graph, start, end, weight="distance")
            if profile is None
            else nx.astar_path(graph, start, end, heuristic=straight_line, weight="distance")
        )
    except nx.NetworkXNoPath:
        return None
    return encode_route(path)


def route_pair(start: str, end: str, profile: RoutingProfile, changes: dict[str, bool], previous: str | None = None, walked: float = 0, evidence: EvidenceSnapshot | None = None) -> dict:
    conventional = route(start, end, None, changes)
    if isinstance(profile, Mobility):
        planner = PersonalRouter(profile, changes, evidence)
        accessible = planner.choose(start, end, previous, walked)
        reasons = planner.decisions_on(conventional["nodes"], previous) if conventional else []
        if endurance := planner.endurance_decision(conventional, walked):
            reasons.append(endurance)
        if accessible is None:
            reasons = planner.walking_diagnostics(start, end, previous, walked) + reasons
        reasons += planner.exclusions(start, previous, walked)
        return {
            "conventional": conventional, "accessible": accessible,
            **({"uncertain_alternative": planner.uncertain_alternative(start, end, previous, walked, accessible)} if evidence else {}),
            "explanation": planner.explanation(accessible, conventional, start, end, previous, walked),
            "exclusions": [item.payload() for item in dict.fromkeys(reasons)],
        }
    accessible = route(start, end, profile, changes)
    skipped = {
        rejection(building().graph[leg["from"]][leg["to"]], profile, changes)
        for leg in (conventional or {}).get("legs", [])
    } - {None}
    if accessible is None:
        why = "The remaining shortest route requires " + ", ".join(sorted(skipped)) + "." if skipped else "Current closures disconnect the destination."
        explanation = "No accessible route available. " + why
    else:
        lifts = list(dict.fromkeys(building().features[leg["elevator"]]["label"].lower() for leg in accessible["legs"] if leg["elevator"]))
        if "stairs" in skipped and lifts:
            explanation = f"Uses the {' and '.join(lifts)} to avoid stairs."
        elif lifts:
            explanation = f"Uses the {' and '.join(lifts)} between floors."
        elif skipped:
            explanation = "Avoids " + ", ".join(sorted(skipped)) + "."
        else:
            explanation = "Meets this visitor’s accessibility constraints."
    return {"conventional": conventional, "accessible": accessible, "explanation": explanation}


def distances(start: str, profile: RoutingProfile | None, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None) -> dict[str, float]:
    reached = (PersonalRouter(profile, changes, evidence).reachable_distances(start) if isinstance(profile, Mobility)
               else nx.single_source_dijkstra_path_length(filtered_graph(profile, changes), start, weight="distance"))
    return {target: reached[target] for target in building().destinations if target in reached and target != start}


def feature_impacts(start: str, profile: RoutingProfile, changes: dict[str, bool], current: dict[str, float], evidence: EvidenceSnapshot | None = None) -> list[dict]:
    impacts = []
    for id_, feature in building().features.items():
        if feature["type"] == "door" and not isinstance(profile, Mobility):
            continue
        state = evidence.state(id_) if evidence else None
        available = feature_available(id_, changes, evidence)
        alternate = current if state is not None and state != "verified" else distances(start, profile, changes | {id_: not available}, evidence)
        good, bad = (current, alternate) if available else (alternate, current)
        lost = [target for target in good if target not in bad]
        detours = {target: bad[target] - length for target, length in good.items() if target in bad and bad[target] - length > .01}
        impacts.append({
            "id": id_,
            "label": feature["label"],
            "type": feature["type"],
            "available": available,
            **({"evidence_state": state.value} if state is not None else {}),
            "lost": lost,
            "detours": len(detours),
            "average_detour": round(mean(detours.values()), 1) if detours else 0,
        })
    return impacts


def metrics(start: str, profile: RoutingProfile, changes: dict[str, bool], current: dict[str, float], evidence: EvidenceSnapshot | None = None) -> dict:
    conventional = distances(start, None, changes)
    targets = [target for target in building().destinations if target != start]
    inaccessible = [target for target in targets if target not in current]
    gaps = [length - conventional[target] for target, length in current.items() if target in conventional]
    impacts = feature_impacts(start, profile, changes, current, evidence)
    return {
        "total": len(targets),
        "reachable": len(current),
        "reachability": round(100 * len(current) / len(targets), 1) if targets else 100,
        "average_distance": round(mean(current.values()), 1) if current else None,
        "additional_distance": round(mean(gaps), 1) if gaps else None,
        "inaccessible": inaccessible,
        "critical_count": sum(entry["available"] and bool(entry["lost"]) for entry in impacts),
        "impacts": impacts,
    }


def analysis(start: str, profile: RoutingProfile, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None) -> dict:
    before = distances(start, profile, {}, evidence)
    after = distances(start, profile, changes, evidence) if changes else before
    baseline = metrics(start, profile, {}, before, evidence)
    current = metrics(start, profile, changes, after, evidence) if changes else baseline
    shared = after.keys() & before.keys()
    difference = len(after) - len(before)
    before_average = baseline["average_distance"]
    after_average = current["average_distance"]
    average_change = round(after_average - before_average, 1) if before_average is not None and after_average is not None else None
    return {
        "baseline": baseline,
        "current": current,
        "comparison": {
            "reachability_change_pp": round(100 * difference / current["total"], 1) if current["total"] else 0,
            "relative_reachability_change": round(100 * difference / len(before), 1) if before else None,
            "average_distance_change": average_change,
            "shared_distance_change": round(mean(after[node] - before[node] for node in shared), 1) if shared else None,
            "newly_accessible": [node for node in after if node not in before],
            "newly_inaccessible": [node for node in before if node not in after],
        },
    }


HEATMAP_DETOUR_METRES = 5
HEATMAP_DETOUR_PERCENT = 25


def heatmap(start: str, profile: RoutingProfile, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None) -> dict:
    if isinstance(profile, Mobility):
        planner = PersonalRouter(profile, changes, evidence)
        reached = planner.reachable_distances(start)
        possible = planner.reachable_nodes(start, unknown=True)
        reachable_links = planner.links_from(start)
        possible_links = planner.links_from(start, unknown=True)
        def reached_if(toggled: dict[str, bool]) -> set[str]:
            return set(PersonalRouter(profile, toggled, evidence).reachable_distances(start))
    else:
        accessible = filtered_graph(profile, changes)
        reached = nx.single_source_dijkstra_path_length(accessible, start, weight="distance")
        possible = set(reached)
        reachable_links = {frozenset((a, b)) for a, b in accessible.edges if a in reached}
        possible_links = reachable_links
        def reached_if(toggled: dict[str, bool]) -> set[str]:
            return nx.node_connected_component(filtered_graph(profile, toggled), start)
    conventional = nx.single_source_dijkstra_path_length(filtered_graph(None, changes), start, weight="distance")
    dependent = set()
    dependencies = {"elevator", "ramp", "proposed"}
    if isinstance(profile, Mobility) and profile.endurance.max_distance is not None:
        dependencies.update({"rest", "proposed_rest"})
    for id_, feature in building().features.items():
        if feature["type"] in dependencies and feature_available(id_, changes, evidence):
            dependent.update(reached.keys() - reached_if(changes | {id_: False}))

    categories = {}
    for node in building().nodes:
        if node not in reached:
            categories[node] = "unknown" if node in possible else "unreachable"
        else:
            shortest = conventional[node]
            gap = reached[node] - shortest
            detour = gap >= HEATMAP_DETOUR_METRES and gap >= shortest * (HEATMAP_DETOUR_PERCENT / 100)
            categories[node] = "limited" if detour or node in dependent else "reachable"

    links = []
    for a, b in building().graph.edges:
        link = frozenset((a, b))
        if link not in reachable_links:
            status = "unknown" if link in possible_links else "unreachable"
        elif "limited" in (categories[a], categories[b]):
            status = "limited"
        else:
            status = "reachable"
        links.append({"from": a, "to": b, "status": status})

    return {
        "nodes": categories,
        **({"evidence_active": True} if evidence else {}),
        "links": links,
        "endurance_active": isinstance(profile, Mobility) and profile.endurance.max_distance is not None,
        "criteria": {
            "detour_metres": HEATMAP_DETOUR_METRES,
            "detour_percent": HEATMAP_DETOUR_PERCENT,
        },
    }
