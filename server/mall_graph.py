"""Compiled building geometry, selected independently for each request."""

import json
import math
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

import networkx as nx

from .evidence import EvidenceSnapshot, InfrastructureState

DATA = Path(__file__).resolve().parents[1] / "data"
MALL = json.loads((DATA / "mall.json").read_text())
SCANNER_LANDMARKS = json.loads((DATA / "scanner-landmarks.json").read_text())
LANDMARKS = json.loads((DATA / "checkpoints.json").read_text())


class BuildingGraph:
    def __init__(self, id_, layout, landmarks, report_landmarks):
        self.id = id_
        self.layout = layout
        self.landmarks = landmarks
        self.report_landmarks = report_landmarks
        self.nodes = {node["id"]: node for node in layout["nodes"]}
        self.features = {feature["id"]: feature for feature in layout["features"]}
        self.defaults = {key: feature["available"] for key, feature in self.features.items()}
        self.destinations = [node["id"] for node in self.nodes.values() if node.get("destination")]
        self.rests = {entry["node"]: entry for entry in layout["restAreas"]}
        self.survey = layout["accessibility"]
        self.doors = {room["id"]: room["opening"] for room in layout["rooms"]}
        self.doors.update(self.survey.get("doors", {}))
        if "exit" in self.survey:
            self.doors["exit"] = self.survey["exit"]
        self.graph = nx.Graph()
        self.graph.add_nodes_from(self.nodes)
        for entry in layout["edges"]:
            edge = layout["edgeDefaults"] | entry
            a, b = edge.pop("from"), edge.pop("to")
            direct = math.dist(self.position(a), self.position(b))
            edge.setdefault("distance", direct)
            if edge["distance"] < direct:
                raise ValueError(f"Edge {a}–{b} is shorter than its straight-line distance")
            self.graph.add_edge(a, b, **edge)

    def position(self, id_):
        node = self.nodes[id_]
        height = node["floor"] * self.layout["floorHeight"]
        if self.id != "mall":
            height += node.get("elevation", 0)
        return node["x"], height, node["z"]


MALL_BUILDING = BuildingGraph("mall", MALL, LANDMARKS, SCANNER_LANDMARKS)
_active = ContextVar("groundcontrol_building", default=MALL_BUILDING)

# Retain the fixed mall fixtures for existing benchmark scripts and callers.
GRAPH = MALL_BUILDING.graph
NODES = MALL_BUILDING.nodes
FEATURES = MALL_BUILDING.features
DEFAULTS = MALL_BUILDING.defaults
DESTINATIONS = MALL_BUILDING.destinations


def building() -> BuildingGraph:
    return _active.get()


@contextmanager
def using_building(selected: BuildingGraph):
    token = _active.set(selected)
    try:
        yield
    finally:
        _active.reset(token)


def position(id_: str) -> tuple[float, float, float]:
    return building().position(id_)


def straight_line(start: str, end: str) -> float:
    return math.dist(position(start), position(end))


def edge_blockers(edge: dict) -> tuple[str, ...]:
    return tuple(dict.fromkeys(key for key in (edge.get("elevator"), edge.get("feature"), edge.get("gate")) if key))


def closed_feature(edge: dict, changes: dict[str, bool]) -> str | None:
    return next((key for key in edge_blockers(edge) if not changes.get(key, building().defaults[key])), None)


def feature_available(feature: str, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None) -> bool:
    state = evidence.state(feature) if evidence else None
    return changes.get(feature, building().defaults[feature]) and state in (None, InfrastructureState.VERIFIED)


def encode_leg(a: str, b: str) -> dict:
    edge = building().graph[a][b]
    survey = edge.get("survey") or {}
    boarding = survey.get("fixture") if survey.get("kind") == "lift_door" and b.endswith("_cabin") else None
    return {"from": a, "to": b, "boarding": boarding,
            **{key: edge.get(key) for key in ("distance", "feature", "elevator", "stairs", "gate")}}


def encode_route(path: list[str]) -> dict:
    legs = [encode_leg(a, b) for a, b in zip(path, path[1:])]
    return {"nodes": path, "legs": legs, "distance": round(sum(leg["distance"] for leg in legs), 3)}
