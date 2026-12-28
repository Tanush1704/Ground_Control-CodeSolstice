"""Verified paths on an incoming-edge state graph."""

from dataclasses import dataclass, asdict
from math import acos, degrees, hypot

import networkx as nx

from .accessibility import Mobility
from .mall_graph import DEFAULTS, FEATURES, GRAPH, MALL, NODES, encode_route

State = tuple[str | None, str]
SURVEY = MALL["accessibility"]
ROOMS = {room["id"]: room["opening"] for room in MALL["rooms"]}
ROOMS["exit"] = SURVEY["exit"]
# Surveyed landing diameters are used for manoeuvres larger than a shallow bend.
TURN_ANGLE = 30


@dataclass(frozen=True)
class Decision:
    name: str
    code: str
    detail: str

    def payload(self) -> dict:
        return asdict(self)


UNKNOWN = "measurement_unknown"


def place(id_: str) -> str:
    node = NODES[id_]
    return node.get("label") or node.get("wayfinding") or id_.replace("_", " ").capitalize()


def edge_name(a: str, b: str, edge: dict, survey: dict) -> str:
    feature = survey.get("fixture") or edge.get("feature")
    if feature:
        return FEATURES[feature]["label"]
    if survey.get("door"):
        target = next((id_ for id_ in (a, b) if NODES[id_].get("destination")), b)
        return f"{place(target)} doorway"
    if survey.get("kind") == "stairs":
        landing = next((id_ for id_ in (a, b) if id_.startswith(("stair_", "washroom_step", "lounge_hall"))), a)
        return place(landing).replace("landing", "stairs").replace("stair stairs", "stairs")
    if survey.get("kind") == "escalator":
        return "Escalator"
    return " – ".join(sorted((place(a), place(b))))


def turning_angle(previous: str, node: str, following: str) -> float:
    a, b, c = (NODES[key] for key in (previous, node, following))
    # Cabins have a single threshold. The visitor can reverse out along that threshold.
    # Vertical travel keeps the boarding/exiting heading rather than creating a planar turn.
    if node.endswith("_cabin") or a["floor"] != b["floor"] or b["floor"] != c["floor"]:
        return 0
    ux, uz = b["x"] - a["x"], b["z"] - a["z"]
    vx, vz = c["x"] - b["x"], c["z"] - b["z"]
    length = hypot(ux, uz) * hypot(vx, vz)
    if not length:
        return 0
    return degrees(acos(max(-1.0, min(1.0, (ux * vx + uz * vz) / length))))


def metres(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".") + " m"


class PersonalRouter:
    def __init__(self, profile: Mobility, changes: dict[str, bool]):
        self.profile = profile
        self.changes = changes
        self.edge_reasons = {}
        self.turn_reasons = {}
        self.boarding_reasons = {}
        self.states = nx.DiGraph()

        for node in sorted(GRAPH):
            self.states.add_node((None, node))
            for neighbor in sorted(GRAPH[node]):
                self.states.add_node((neighbor, node))
                pair = frozenset((node, neighbor))
                if pair not in self.edge_reasons:
                    self.edge_reasons[pair] = self.edge_decision(node, neighbor)

        for previous, node in tuple(self.states):
            for following in sorted(GRAPH[node]):
                edge_reason = self.edge_reasons[frozenset((node, following))]
                boarding_reason = self.boarding_decision(node, following)
                if boarding_reason:
                    self.boarding_reasons[(node, following)] = boarding_reason
                turn_reason = self.turn_decision(previous, node, following) if previous else None
                if turn_reason:
                    self.turn_reasons[(previous, node, following)] = turn_reason
                reasons = [reason for reason in (edge_reason, boarding_reason, turn_reason) if reason]
                # Keep unknown transitions separately so the heatmap can distinguish uncertainty.
                if any(reason.code != UNKNOWN for reason in reasons):
                    continue
                distance = GRAPH[node][following]["distance"]
                self.states.add_edge(
                    (previous, node), (node, following),
                    verified=not reasons,
                    metres=distance,
                    cost=distance + self.preference_cost(previous, node, following),
                )

        self.verified = nx.subgraph_view(self.states, filter_edge=lambda a, b: self.states[a][b]["verified"])

    def edge_decision(self, a: str, b: str) -> Decision | None:
        edge = GRAPH[a][b]
        survey = edge.get("survey") or {}
        name = edge_name(a, b, edge, survey)
        feature = edge.get("elevator") or edge.get("feature")
        if edge["obstacle"] or (feature and not self.changes.get(feature, DEFAULTS[feature])):
            return Decision(name, "closed", "is closed in this scenario.")

        hard = self.profile.hard
        kind = survey.get("kind")
        if not kind:
            return Decision(name, UNKNOWN, "has no clearance survey.")
        if kind in {"stairs", "escalator"} and not hard.stairs:
            return Decision(name, "stairs_prohibited", "requires step or stair use, which this profile prohibits.")

        door = ROOMS.get(survey.get("door"), {})
        threshold = survey.get("threshold")
        width = survey.get("clearWidth")
        gradient = survey.get("gradient")
        surface = survey.get("surface")
        step = 0
        missing = []
        if kind in {"lift", "lift_door"}:
            cabin = SURVEY["lifts"].get(survey.get("fixture"), {})
            door = cabin
            width = cabin.get("clearWidth")
            threshold, surface, gradient = cabin.get("threshold"), cabin.get("surface"), 0
            dimensions = cabin.get("cabinWidth"), cabin.get("cabinDepth")
            if None in dimensions:
                missing.append("cabin dimensions")
            elif hard.width > dimensions[0] or hard.length > dimensions[1]:
                return Decision(name, "cabin_size",
                    f"has a {metres(dimensions[0])} × {metres(dimensions[1])} cabin; this profile needs {metres(hard.width)} × {metres(hard.length)}.")
        elif kind == "ramp":
            ramp = SURVEY["ramps"].get(survey.get("fixture"), {})
            width, threshold, surface = ramp.get("clearWidth"), ramp.get("threshold"), ramp.get("surface")
            start, end = (NODES.get(ramp.get(key)) for key in ("from", "to"))
            if start and end and ramp.get("rise") is not None and threshold is not None:
                run = hypot(end["x"] - start["x"], end["z"] - start["z"])
                gradient = 100 * (ramp["rise"] - threshold) / run if run else None
        elif kind in {"stairs", "escalator"}:
            count = survey.get("stepCount")
            source, target = NODES[a], NODES[b]
            rise = abs((target["floor"] - source["floor"]) * MALL["floorHeight"] + target.get("elevation", 0) - source.get("elevation", 0))
            step = rise / count if count else None

        passage = max(hard.width, hard.passage)
        door_width = door.get("clearWidth")
        if door_width is not None and door_width < passage:
            return Decision(name, "door_width", f"has a {metres(door_width)} door; this profile needs {metres(passage)}.")
        if width is not None and width < passage:
            return Decision(name, "passage_width", f"has {metres(width)} of clear passage; this profile needs {metres(passage)}.")
        if gradient is not None and abs(gradient) > hard.slope + 1e-8:
            return Decision(name, "ramp_gradient", f"has a {abs(gradient):g}% slope; the profile limit is {hard.slope:g}%.")
        for height in (threshold, step, door.get("threshold") if door else 0):
            if height is not None and height > hard.step + 1e-8:
                return Decision(name, "step_height", f"requires crossing a {metres(height)} rise; the profile limit is {metres(hard.step)}.")
        if surface is not None and surface not in hard.surfaces:
            return Decision(name, "surface", f"uses {SURVEY['surfaces'].get(surface, surface).lower()}, which this profile excludes.")
        if door.get("type") == "manual" and hard.doors == "automatic_or_open":
            return Decision(name, "door_operation", "uses a manual door; this profile requires an automatic or open doorway.")

        required = {"passage width": width, "threshold": threshold, "gradient": gradient, "surface": surface, "step height": step}
        if survey.get("door") or kind in {"lift", "lift_door"}:
            required |= {"door width": door_width, "door operation": door.get("type"), "door threshold": door.get("threshold")}
        missing.extend(key for key, value in required.items() if value is None)
        if missing:
            return Decision(name, UNKNOWN, "has no verified " + ", ".join(missing) + " measurement.")
        return None

    def boarding_decision(self, a: str, b: str) -> Decision | None:
        survey = GRAPH[a][b].get("survey") or {}
        if survey.get("kind") == "lift_door" and b.endswith("_cabin"):
            lift = survey.get("fixture")
            if lift and not self.changes.get(lift, DEFAULTS[lift]):
                return Decision(FEATURES[lift]["label"], "closed", "is closed in this scenario.")
        return None

    def turn_decision(self, previous: str, node: str, following: str) -> Decision | None:
        angle = turning_angle(previous, node, following)
        if angle <= TURN_ANGLE:
            return None
        available = NODES[node].get("turnClearance")
        name = place(node)
        if available is None:
            return Decision(name, UNKNOWN, "has no verified turning clearance.")
        required = max(self.profile.hard.turning, hypot(self.profile.hard.width, self.profile.hard.length))
        if available < required:
            return Decision(name, "turning_clearance",
                f"offers {metres(available)} for the {round(angle)}° turn toward {place(following)}; this profile needs {metres(required)}.")
        return None

    def preference_cost(self, previous: str | None, a: str, b: str) -> float:
        # Costs are metre-equivalents applied only after the hard constraints pass.
        prefs = self.profile.preferences
        edge = GRAPH[a][b]
        survey = edge.get("survey") or {}
        kind = survey.get("kind")
        door = ROOMS.get(survey.get("door"), {})
        return (
            9 * (prefs.avoid_ramps and kind == "ramp")
            + 7 * (prefs.avoid_manual_doors and door.get("type") == "manual")
            + 2 * (prefs.avoid_turns and previous is not None and turning_angle(previous, a, b) > TURN_ANGLE)
            + 14 * (prefs.avoid_elevators and kind == "lift")
        )

    def search(self, start: str, previous: str | None = None, *, preferred: bool = False, unknown: bool = False):
        state = (previous, start)
        graph = self.states if unknown else self.verified
        return nx.single_source_dijkstra(graph, state, weight="cost" if preferred else "metres")

    def best_paths(self, start: str, previous: str | None = None, preferred: bool = False) -> dict[str, list[State]]:
        _, paths = self.search(start, previous, preferred=preferred)
        # Dijkstra delivers states by nondecreasing cost; the first state for a node is its best valid arrival.
        projected: dict[str, list[State]] = {}
        for state, path in paths.items():
            projected.setdefault(state[1], path)
        return projected

    def reachable_distances(self, start: str) -> dict[str, float]:
        cost, _ = self.search(start)
        nodes: dict[str, float] = {}
        for (_, node), length in cost.items():
            nodes.setdefault(node, length)
        return nodes

    def links_from(self, start: str, unknown: bool = False) -> set[frozenset[str]]:
        graph = self.states if unknown else self.verified
        visited, _ = self.search(start, unknown=unknown)
        return {
            frozenset((state[1], next_state[1]))
            for state in visited for next_state in graph.successors(state)
        }

    def choose(self, start: str, end: str, previous: str | None = None) -> dict | None:
        path = self.best_paths(start, previous, preferred=True).get(end)
        return encode_route([node for _, node in path]) if path else None

    def decisions_on(self, path: list[str], previous: str | None = None) -> list[Decision]:
        reasons = []
        for a, b in zip(path, path[1:]):
            edge_reason = self.edge_reasons[frozenset((a, b))]
            turn_reason = self.turn_reasons.get((previous, a, b))
            boarding_reason = self.boarding_reasons.get((a, b))
            reasons.extend(reason for reason in (edge_reason, boarding_reason, turn_reason) if reason)
            previous = a
        return reasons

    def exclusions(self, start: str, previous: str | None = None) -> list[Decision]:
        reachable, _ = self.search(start, previous)
        # Keep edge findings distinct from directional turn findings.
        reasons = []
        for a, b in sorted(GRAPH.edges()):
            if reason := self.edge_reasons[frozenset((a, b))]:
                reasons.append(reason)
        for prev, node, next_node in sorted(self.turn_reasons):
            if ((prev, node) in reachable and (node, next_node) not in self.boarding_reasons
                    and self.edge_reasons[frozenset((node, next_node))] is None):
                reasons.append(self.turn_reasons[(prev, node, next_node)])
        return list(dict.fromkeys(reasons))

    def explanation(self, chosen: dict | None, conventional: dict | None, start: str, previous: str | None) -> str:
        blocked = self.decisions_on(conventional["nodes"], previous) if conventional else []
        if chosen is None:
            lead = "No verified route satisfies your mobility requirements."
            reason = blocked[0] if blocked else None
            return f"{lead} {reason.name} {reason.detail}" if reason else lead

        lifts = list(dict.fromkeys(leg["elevator"] for leg in chosen["legs"] if leg["elevator"]))
        if lifts:
            names = " and ".join(FEATURES[lift]["label"].lower() for lift in lifts)
            opening = " / ".join(metres(SURVEY["lifts"][lift]["clearWidth"]) for lift in lifts)
            result = f"Uses the {names} with {opening} door clearance."
        elif blocked:
            result = f"Avoids {blocked[0].name.lower()}: it {blocked[0].detail}"
        else:
            result = "The route meets the selected physical requirements."
        alternatives = {
            decision.name: decision
            for decision in self.edge_reasons.values()
            if decision and decision.code in {"door_width", "cabin_size"}
            and decision.name in {FEATURES["west_lift"]["label"], FEATURES["east_lift"]["label"]}
        }
        if lifts and alternatives:
            other = next(iter(alternatives.values()))
            result += f" {other.name} was excluded: it {other.detail}"
        if any(self.profile.preferences.model_dump().values()):
            shortest = self.best_paths(start, previous).get(chosen["nodes"][-1])
            if shortest and chosen["nodes"] != [node for _, node in shortest]:
                result += " Your preferences favoured this path over the shortest verified route."
        return result
