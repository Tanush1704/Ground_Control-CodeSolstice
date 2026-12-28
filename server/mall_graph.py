"""Shared mall geometry, survey and baseline graph."""

import json
import math
from pathlib import Path

import networkx as nx

from .evidence import EvidenceSnapshot, InfrastructureState

DATA = Path(__file__).resolve().parents[1] / "data"
MALL = json.loads((DATA / "mall.json").read_text())
SCANNER_LANDMARKS = json.loads((DATA / "scanner-landmarks.json").read_text())
NODES = {node["id"]: node for node in MALL["nodes"]}
FEATURES = {feature["id"]: feature for feature in MALL["features"]}
DEFAULTS = {id_: feature["available"] for id_, feature in FEATURES.items()}
DESTINATIONS = [node["id"] for node in NODES.values() if node.get("destination")]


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


def edge_blockers(edge: dict) -> tuple[str, ...]:
    return tuple(dict.fromkeys(key for key in (edge.get("elevator"), edge.get("feature"), edge.get("gate")) if key))


def closed_feature(edge: dict, changes: dict[str, bool]) -> str | None:
    return next((key for key in edge_blockers(edge) if not changes.get(key, DEFAULTS[key])), None)


def feature_available(feature: str, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None) -> bool:
    state = evidence.state(feature) if evidence else None
    return changes.get(feature, DEFAULTS[feature]) and state in (None, InfrastructureState.VERIFIED)


def encode_leg(a: str, b: str) -> dict:
    edge = GRAPH[a][b]
    survey = edge.get("survey") or {}
    boarding = survey.get("fixture") if survey.get("kind") == "lift_door" and b.endswith("_cabin") else None
    return {"from": a, "to": b, "boarding": boarding,
            **{key: edge.get(key) for key in ("distance", "feature", "elevator", "stairs", "gate")}}


def encode_route(path: list[str]) -> dict:
    legs = [encode_leg(a, b) for a, b in zip(path, path[1:])]
    return {"nodes": path, "legs": legs, "distance": round(sum(leg["distance"] for leg in legs), 3)}
