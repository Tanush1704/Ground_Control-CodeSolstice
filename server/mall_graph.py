"""Shared mall geometry, survey and baseline graph."""

import json
import math
from pathlib import Path

import networkx as nx

MALL = json.loads((Path(__file__).resolve().parents[1] / "data" / "mall.json").read_text())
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


def encode_route(path: list[str]) -> dict:
    legs = [
        {"from": a, "to": b, **{key: GRAPH[a][b].get(key) for key in ("distance", "feature", "elevator", "stairs")}}
        for a, b in zip(path, path[1:])
    ]
    return {"nodes": path, "legs": legs, "distance": round(sum(leg["distance"] for leg in legs), 3)}
