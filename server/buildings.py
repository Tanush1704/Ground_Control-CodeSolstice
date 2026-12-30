"""Portable building documents and their routing compilation."""

import base64
import binascii
from math import hypot
from typing import Annotated, Literal

import networkx as nx
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from .accessibility import Surface
from .evidence import Observation
from .mall_graph import BuildingGraph

Id = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{0,47}$")]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Measurement = Literal["measured", "estimated", "unknown"]
Width = Annotated[float, Field(gt=0, le=50)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class ReferencePlan(Model):
    image: str = Field(max_length=2_800_000)
    pixel_width: int = Field(gt=0, le=2000)
    pixel_height: int = Field(gt=0, le=2000)
    metres_per_pixel: float | None = Field(default=None, gt=0, le=10)
    source: Label

    @field_validator("image")
    @classmethod
    def validate_image(cls, image):
        header, separator, encoded = image.partition(",")
        signatures = {"data:image/png;base64": b"\x89PNG\r\n\x1a\n", "data:image/jpeg;base64": b"\xff\xd8\xff"}
        if not separator or header not in signatures:
            raise ValueError("Reference layers must be embedded PNG or JPEG images")
        try:
            raw = base64.b64decode(encoded, validate=True)
        except binascii.Error as error:
            raise ValueError("Reference image is not valid base64") from error
        if not raw.startswith(signatures[header]) or len(raw) > 2_000_000:
            raise ValueError("Reference image has the wrong format or exceeds 2 MB")
        return image


class Floor(Model):
    id: int = Field(ge=0, le=9)
    label: Label
    plan: ReferencePlan | None = None


class Node(Model):
    id: Id
    label: Label
    floor: int = Field(ge=0, le=9)
    x: float = Field(ge=-500, le=500)
    z: float = Field(ge=-500, le=500)
    elevation: float = Field(default=0, ge=0, le=8)
    kind: Literal["entrance", "junction", "destination", "rest", "lift"] = "junction"
    measurement: Measurement = "unknown"
    turn_clearance: Width | None = None
    seat_back: bool = False
    seat_arms: bool = False
    aid_space: Width | None = None


class Connection(Model):
    id: Id
    source: Id
    target: Id
    label: Label
    kind: Literal["corridor", "door", "elevator", "ramp", "stairs"] = "corridor"
    available: bool = True
    measurement: Measurement = "unknown"
    width: Width | None = None
    threshold: float | None = Field(default=None, ge=0, le=2)
    surface: Surface | None = None
    door_type: Literal["open", "automatic", "manual"] | None = None
    cabin_width: Width | None = None
    cabin_depth: Width | None = None
    steps: int | None = Field(default=None, gt=0, le=200)


class Room(Model):
    id: Id
    label: Label
    floor: int = Field(ge=0, le=9)
    x: float = Field(ge=-500, le=500)
    z: float = Field(ge=-500, le=500)
    width: float = Field(gt=0, le=200)
    depth: float = Field(gt=0, le=200)


class BuildingDocument(Model):
    schema_version: Literal[1] = 1
    name: Label
    provenance: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
    width: float = Field(gt=0, le=500)
    depth: float = Field(gt=0, le=500)
    floor_height: float = Field(default=4, ge=2, le=8)
    floors: list[Floor] = Field(min_length=1, max_length=10)
    nodes: list[Node] = Field(min_length=2, max_length=180)
    connections: list[Connection] = Field(max_length=450)
    rooms: list[Room] = Field(default_factory=list, max_length=120)
    evidence: list[Observation] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def validate_layout(self):
        floors = {floor.id for floor in self.floors}
        if len(floors) != len(self.floors) or floors != set(range(len(floors))):
            raise ValueError("Floor IDs must be unique and consecutive, starting at zero")
        nodes = {node.id: node for node in self.nodes}
        if len(nodes) != len(self.nodes):
            raise ValueError("Landmark IDs must be unique")
        if not all(any(node.kind == kind for node in self.nodes) for kind in ("entrance", "destination")):
            raise ValueError("Add at least one entrance and one destination")
        for node in self.nodes:
            if node.floor not in floors or abs(node.x) > self.width / 2 or abs(node.z) > self.depth / 2 or node.elevation >= self.floor_height:
                raise ValueError(f"Landmark {node.id} lies outside its building floor")
        if len({room.id for room in self.rooms}) != len(self.rooms):
            raise ValueError("Room IDs must be unique")
        for room in self.rooms:
            if room.floor not in floors or abs(room.x) + room.width / 2 > self.width / 2 or abs(room.z) + room.depth / 2 > self.depth / 2:
                raise ValueError(f"Room {room.id} lies outside its floor")
        ids = [edge.id for edge in self.connections] + [rest_id(node) for node in self.nodes if node.kind == "rest"]
        if len(set(ids)) != len(ids):
            raise ValueError("Connection and derived rest facility IDs must be unique")
        used = set()
        for edge in self.connections:
            if edge.source not in nodes or edge.target not in nodes or edge.source == edge.target:
                raise ValueError(f"Connection {edge.id} must join two distinct existing landmarks")
            endpoints = frozenset((edge.source, edge.target))
            if endpoints in used:
                raise ValueError(f"Duplicate connection between {edge.source} and {edge.target}")
            used.add(endpoints)
            a, b = nodes[edge.source], nodes[edge.target]
            run = hypot(a.x - b.x, a.z - b.z)
            rise = abs((a.floor - b.floor) * self.floor_height + a.elevation - b.elevation)
            if run < .001 and rise < .001:
                raise ValueError(f"Connection {edge.id} has zero length")
            if edge.kind in {"door", "corridor"} and (a.floor != b.floor or rise > .001):
                raise ValueError(f"Connection {edge.id} changes elevation and needs stairs, a ramp, or an elevator")
            if edge.kind == "ramp" and (run < .001 or rise < .001 or edge.threshold is not None and edge.threshold > rise):
                raise ValueError(f"Ramp {edge.id} needs consistent horizontal run, rise and threshold")
            if edge.kind == "elevator" and (a.floor == b.floor or run > .25):
                raise ValueError(f"Elevator {edge.id} needs aligned landings on different floors")
        if any(obs.feature_id not in ids or obs.scanner is not None for obs in self.evidence):
            raise ValueError("Dataset observations must refer to an existing feature and omit scanner metadata")
        return self


def rest_id(node: Node) -> str:
    return "rest_" + node.id


def compile_building(id_: str, document: BuildingDocument) -> BuildingGraph:
    nodes = {node.id: node for node in document.nodes}
    rest_areas = [{"node": node.id, "feature": rest_id(node), "offset": [0, 0], "rotation": 0,
                   "measurement": node.measurement, "back": node.seat_back and node.measurement == "measured", "armrests": node.seat_arms and node.measurement == "measured",
                   "aidSpace": node.aid_space if node.measurement == "measured" else None}
                  for node in document.nodes if node.kind == "rest"]
    features = [{"id": area["feature"], "label": nodes[area["node"]].label, "type": "rest", "available": True} for area in rest_areas]
    report_landmarks = {area["node"]: [area["feature"]] for area in rest_areas}
    lifts, ramps, doors, edges = {}, {}, {}, []
    kinds = {"corridor": "passage", "door": "passage", "elevator": "lift", "ramp": "ramp", "stairs": "stairs"}
    for edge in document.connections:
        a, b = nodes[edge.source], nodes[edge.target]
        for node in (a, b):
            report_landmarks.setdefault(node.id, []).append(edge.id)
        features.append({"id": edge.id, "label": edge.label, "available": edge.available,
                         "type": "obstacle" if edge.kind == "stairs" else edge.kind})
        credible = edge.measurement == "measured"
        width = edge.width if credible else None
        threshold = edge.threshold if credible else None
        surface = edge.surface if credible else None
        survey = {"kind": kinds[edge.kind], "clearWidth": width, "threshold": threshold, "surface": surface,
                  "gradient": 0, "measurement": edge.measurement}
        if edge.kind == "door":
            doors[edge.id] = {"type": edge.door_type if credible else None, "clearWidth": width, "threshold": threshold}
            survey["door"] = edge.id
        elif edge.kind == "elevator":
            lifts[edge.id] = {"type": edge.door_type if credible else None, "clearWidth": width, "threshold": threshold,
                              "surface": surface, "cabinWidth": edge.cabin_width if credible else None,
                              "cabinDepth": edge.cabin_depth if credible else None}
            survey["fixture"] = edge.id
        elif edge.kind == "ramp":
            lower, higher = sorted((a, b), key=lambda node: node.floor * document.floor_height + node.elevation)
            rise = (higher.floor - lower.floor) * document.floor_height + higher.elevation - lower.elevation
            ramps[edge.id] = {"from": lower.id, "to": higher.id, "rise": rise, "clearWidth": width,
                              "threshold": threshold, "surface": surface}
            survey["fixture"] = edge.id
        elif edge.kind == "stairs":
            survey["stepCount"] = edge.steps if credible else None
        gradient = (ramps[edge.id]["rise"] - threshold) / hypot(a.x - b.x, a.z - b.z) if edge.kind == "ramp" and threshold is not None else 0
        edges.append({"id": edge.id, "from": a.id, "to": b.id, "feature": edge.id,
                      "elevator": edge.id if edge.kind == "elevator" else None, "stairs": edge.kind == "stairs",
                      "width": width or 0, "gradient": gradient, "surface": surface or "unknown", "survey": survey})
    start = next(node.id for node in document.nodes if node.kind == "entrance")
    end = next(node.id for node in document.nodes if node.kind == "destination")
    layout = {"name": document.name, "width": document.width, "depth": document.depth, "floorHeight": document.floor_height,
              "elevatorSeconds": 12, "floors": sorted([floor.model_dump(exclude={"plan"}) for floor in document.floors], key=lambda f: f["id"]),
              "nodes": [{"id": n.id, "label": n.label, "floor": n.floor, "x": n.x, "z": n.z, "elevation": n.elevation,
                         "destination": n.kind == "destination", "kind": n.kind,
                         "turnClearance": n.turn_clearance if n.measurement == "measured" else None} for n in document.nodes],
              "edgeDefaults": {"obstacle": False, "restrictions": []}, "edges": edges, "features": features, "restAreas": rest_areas, "rooms": [],
              "accessibility": {"doors": doors, "lifts": lifts, "ramps": ramps, "surfaces": {"tile": "Tile", "metal": "Metal", "rubber": "Rubber"}},
              "demo": {"start": start, "end": end, "profile": "wheelchair"}}
    compiled = BuildingGraph(id_, layout, {n.id: n.label for n in document.nodes}, report_landmarks)
    compiled.observations = tuple(document.evidence)
    return compiled


def layout_warnings(graph: BuildingGraph) -> list[str]:
    count = nx.number_connected_components(graph.graph)
    return [f"The plan has {count} disconnected groups. Routes cannot cross between them."] if count > 1 else []
