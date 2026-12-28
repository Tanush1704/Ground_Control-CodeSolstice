"""Routing and infrastructure analysis over the shared synthetic floor plan."""

from dataclasses import dataclass
import json
import math
from pathlib import Path
from statistics import mean
from typing import Literal

import networkx as nx

Profile = Literal["pedestrian", "wheelchair", "elderly"]

MALL = json.loads((Path(__file__).resolve().parents[1] / "data" / "mall.json").read_text())
NODES = {node["id"]: node for node in MALL["nodes"]}
FEATURES = {feature["id"]: feature for feature in MALL["features"]}
DEFAULTS = {id_: feature["available"] for id_, feature in FEATURES.items()}
DESTINATIONS = [node["id"] for node in NODES.values() if node.get("destination")]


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


def position(id_: str) -> tuple[float, float, float]:
    node = NODES[id_]
    return node["x"], node["floor"] * MALL["floorHeight"], node["z"]


def straight_line(start: str, end: str) -> float:
    return math.dist(position(start), position(end))


GRAPH = nx.Graph()
GRAPH.add_nodes_from(NODES)
for entry in MALL["edges"]:
    edge = MALL["edgeDefaults"] | entry
    start, end = edge.pop("from"), edge.pop("to")
    edge.setdefault("distance", straight_line(start, end))
    if edge["distance"] < straight_line(start, end):
        raise ValueError(f"Edge {start}–{end} is shorter than its straight-line distance")
    GRAPH.add_edge(start, end, **edge)


def rejection(edge: dict, profile: Profile | None, changes: dict[str, bool]) -> str | None:
    feature = edge.get("elevator") or edge.get("feature")
    if edge["obstacle"] or (feature and not changes.get(feature, DEFAULTS[feature])):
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
    return nx.subgraph_view(GRAPH, filter_edge=lambda a, b: rejection(GRAPH[a][b], profile, changes) is None)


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
    legs = [
        {"from": a, "to": b, **{key: graph[a][b].get(key) for key in ("distance", "feature", "elevator", "stairs")}}
        for a, b in zip(path, path[1:])
    ]
    return {"nodes": path, "legs": legs, "distance": round(sum(leg["distance"] for leg in legs), 3)}


def route_pair(start: str, end: str, profile: Profile, changes: dict[str, bool]) -> dict:
    conventional = route(start, end, None, changes)
    accessible = route(start, end, profile, changes)
    skipped = {
        rejection(GRAPH[leg["from"]][leg["to"]], profile, changes)
        for leg in (conventional or {}).get("legs", [])
    } - {None}
    if accessible is None:
        why = "The remaining shortest route requires " + ", ".join(sorted(skipped)) + "." if skipped else "Current closures disconnect the destination."
        explanation = "No accessible route available. " + why
    else:
        lifts = list(dict.fromkeys(FEATURES[leg["elevator"]]["label"].lower() for leg in accessible["legs"] if leg["elevator"]))
        if "stairs" in skipped and lifts:
            explanation = f"Uses the {' and '.join(lifts)} to avoid stairs."
        elif lifts:
            explanation = f"Uses the {' and '.join(lifts)} between floors."
        elif skipped:
            explanation = "Avoids " + ", ".join(sorted(skipped)) + "."
        else:
            explanation = "Meets this visitor’s accessibility constraints."
    return {"conventional": conventional, "accessible": accessible, "explanation": explanation}


def distances(start: str, profile: Profile | None, changes: dict[str, bool]) -> dict[str, float]:
    reached = nx.single_source_dijkstra_path_length(filtered_graph(profile, changes), start, weight="distance")
    return {target: reached[target] for target in DESTINATIONS if target in reached and target != start}


def feature_impacts(start: str, profile: Profile, changes: dict[str, bool], current: dict[str, float]) -> list[dict]:
    impacts = []
    for id_, feature in FEATURES.items():
        available = changes.get(id_, DEFAULTS[id_])
        alternate = distances(start, profile, changes | {id_: not available})
        good, bad = (current, alternate) if available else (alternate, current)
        lost = [target for target in good if target not in bad]
        detours = {target: bad[target] - length for target, length in good.items() if target in bad and bad[target] - length > .01}
        impacts.append({
            "id": id_,
            "label": feature["label"],
            "type": feature["type"],
            "available": available,
            "lost": lost,
            "detours": len(detours),
            "average_detour": round(mean(detours.values()), 1) if detours else 0,
        })
    return impacts


def metrics(start: str, profile: Profile, changes: dict[str, bool], current: dict[str, float]) -> dict:
    conventional = distances(start, None, changes)
    targets = [target for target in DESTINATIONS if target != start]
    inaccessible = [target for target in targets if target not in current]
    gaps = [length - conventional[target] for target, length in current.items() if target in conventional]
    impacts = feature_impacts(start, profile, changes, current)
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


def analysis(start: str, profile: Profile, changes: dict[str, bool]) -> dict:
    before = distances(start, profile, {})
    after = distances(start, profile, changes)
    baseline = metrics(start, profile, {}, before)
    current = metrics(start, profile, changes, after)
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


def heatmap(start: str, profile: Profile, changes: dict[str, bool]) -> dict:
    accessible = filtered_graph(profile, changes)
    reached = nx.single_source_dijkstra_path_length(accessible, start, weight="distance")
    conventional = nx.single_source_dijkstra_path_length(filtered_graph(None, changes), start, weight="distance")
    dependent = set()
    for id_, feature in FEATURES.items():
        if feature["type"] in {"elevator", "ramp", "proposed"} and changes.get(id_, DEFAULTS[id_]):
            alternate = filtered_graph(profile, changes | {id_: False})
            dependent.update(reached.keys() - set(nx.node_connected_component(alternate, start)))

    categories = {}
    for node in NODES:
        if node not in reached:
            categories[node] = "unreachable"
        else:
            shortest = conventional[node]
            gap = reached[node] - shortest
            detour = gap >= HEATMAP_DETOUR_METRES and gap >= shortest * (HEATMAP_DETOUR_PERCENT / 100)
            categories[node] = "limited" if detour or node in dependent else "reachable"

    links = []
    for a, b in GRAPH.edges:
        if not accessible.has_edge(a, b) or a not in reached or b not in reached:
            status = "unreachable"
        elif "limited" in (categories[a], categories[b]):
            status = "limited"
        else:
            status = "reachable"
        links.append({"from": a, "to": b, "status": status})

    return {
        "nodes": categories,
        "links": links,
        "criteria": {
            "detour_metres": HEATMAP_DETOUR_METRES,
            "detour_percent": HEATMAP_DETOUR_PERCENT,
        },
    }
