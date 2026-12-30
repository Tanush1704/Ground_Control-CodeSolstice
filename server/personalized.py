"""Verified paths on an incoming-edge state graph."""

from dataclasses import dataclass, asdict
from math import acos, degrees, hypot

import networkx as nx

from .accessibility import Mobility
from .evidence import EvidenceSnapshot, InfrastructureState, UNCERTAIN_PENALTIES
from .endurance import explore, itinerary, suitability, walking_mm
from .mall_graph import building, closed_feature, edge_blockers, encode_route

State = tuple[str | None, str]
# Surveyed landing diameters are used for manoeuvres larger than a shallow bend.
TURN_ANGLE = 30


@dataclass(frozen=True)
class Restrictions:
    blocked_links: frozenset[frozenset[str]] = frozenset()
    blocked_turns: frozenset[tuple[str, str, str]] = frozenset()
    unknown_heading: str | None = None


@dataclass(frozen=True)
class Decision:
    name: str
    code: str
    detail: str
    feature_id: str | None = None
    evidence_state: str | None = None

    def payload(self) -> dict:
        return {key: value for key, value in asdict(self).items() if value is not None}

    @property
    def uncertain(self) -> bool:
        return self.code == UNKNOWN or self.evidence_state in UNCERTAIN_PENALTIES


UNKNOWN = "measurement_unknown"


def place(id_: str) -> str:
    node = building().nodes[id_]
    return node.get("label") or node.get("wayfinding") or id_.replace("_", " ").capitalize()


def edge_name(a: str, b: str, edge: dict, survey: dict) -> str:
    feature = survey.get("fixture") or edge.get("feature")
    if feature:
        return building().features[feature]["label"]
    if survey.get("door"):
        target = next((id_ for id_ in (a, b) if building().nodes[id_].get("destination")), b)
        return f"{place(target)} doorway"
    if survey.get("kind") == "stairs":
        landing = next((id_ for id_ in (a, b) if id_.startswith(("stair_", "washroom_step", "lounge_hall"))), a)
        return place(landing).replace("landing", "stairs").replace("stair stairs", "stairs")
    if survey.get("kind") == "escalator":
        return "Escalator"
    return " – ".join(sorted((place(a), place(b))))


def turning_angle(previous: str, node: str, following: str) -> float:
    a, b, c = (building().nodes[key] for key in (previous, node, following))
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
    def __init__(self, profile: Mobility, changes: dict[str, bool], evidence: EvidenceSnapshot | None = None,
                 restrictions: Restrictions = Restrictions()):
        self.restrictions = restrictions
        self.profile = profile
        self.changes = changes
        self.evidence = evidence
        self.edge_reasons = {}
        self.turn_reasons = {}
        self.boarding_reasons = {}
        self.states = nx.DiGraph()
        self.journeys = {}

        for node in sorted(building().graph):
            self.states.add_node((None, node))
            for neighbor in sorted(building().graph[node]):
                self.states.add_node((neighbor, node))
                pair = frozenset((node, neighbor))
                if pair not in self.edge_reasons:
                    self.edge_reasons[pair] = self.edge_decision(node, neighbor)

        for previous, node in tuple(self.states):
            for following in sorted(building().graph[node]):
                edge_reason = self.edge_reasons[frozenset((node, following))]
                boarding_reason = self.boarding_decision(node, following)
                if boarding_reason:
                    self.boarding_reasons[(node, following)] = boarding_reason
                turn_reason = self.turn_decision(previous, node, following) if previous else self.departure_decision(node)
                if turn_reason and previous:
                    self.turn_reasons[(previous, node, following)] = turn_reason
                reasons = [reason for reason in (edge_reason, boarding_reason, turn_reason) if reason]
                # Keep unknown transitions separately so the heatmap can distinguish uncertainty.
                if any(not reason.uncertain for reason in reasons):
                    continue
                distance = building().graph[node][following]["distance"]
                feature_ids = edge_blockers(building().graph[node][following])
                boarding = self.boarding_feature(following, building().graph[node][following])
                if boarding and boarding not in feature_ids:
                    feature_ids += (boarding,)
                risk = sum(evidence.penalty(key) for key in feature_ids) if evidence else 0
                self.states.add_edge(
                    (previous, node), (node, following),
                    verified=not reasons,
                    surveyed=all(reason.code != UNKNOWN for reason in reasons),
                    metres=distance,
                    effort=self.effort_cost(previous, node, following),
                    cost=distance + self.preference_cost(previous, node, following) + risk,
                    trusted=distance + risk,
                    diagnostic=distance + risk,
                    diagnostic_distance=distance,
                )

        self.verified = nx.subgraph_view(self.states, filter_edge=lambda a, b: self.states[a][b]["verified"])
        self.surveyed = nx.subgraph_view(self.states, filter_edge=lambda a, b: self.states[a][b]["surveyed"])

    def edge_decision(self, a: str, b: str) -> Decision | None:
        edge = building().graph[a][b]
        survey = edge.get("survey") or {}
        name = edge_name(a, b, edge, survey)
        if frozenset((a, b)) in self.restrictions.blocked_links:
            return Decision(name, "reported_block", "was reported blocked in this journey.")
        closed = closed_feature(edge, self.changes)
        if edge["obstacle"] or closed:
            return Decision(building().features[closed]["label"] if closed else name, "closed", "is closed in this scenario.")

        hard = self.profile.hard
        kind = survey.get("kind")
        evidence_decision = self.fixture_evidence(edge_blockers(edge))
        if evidence_decision and not evidence_decision.uncertain:
            return evidence_decision
        if not kind:
            return Decision(name, UNKNOWN, "has no clearance survey.")
        if kind in {"stairs", "escalator"} and not hard.stairs:
            return Decision(name, "stairs_prohibited", "requires step or stair use, which this profile prohibits.")
        if survey.get("measurement") in {"estimated", "unknown"}:
            return Decision(name, UNKNOWN, "has no measured clearance survey.")

        door = building().doors.get(survey.get("door"), {})
        threshold = survey.get("threshold")
        width = survey.get("clearWidth")
        gradient = survey.get("gradient")
        surface = survey.get("surface")
        step = 0
        missing = []
        if kind in {"lift", "lift_door"}:
            cabin = building().survey["lifts"].get(survey.get("fixture"), {})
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
            ramp = building().survey["ramps"].get(survey.get("fixture"), {})
            width, threshold, surface = ramp.get("clearWidth"), ramp.get("threshold"), ramp.get("surface")
            start, end = (building().nodes.get(ramp.get(key)) for key in ("from", "to"))
            if start and end and ramp.get("rise") is not None and threshold is not None:
                run = hypot(end["x"] - start["x"], end["z"] - start["z"])
                gradient = 100 * (ramp["rise"] - threshold) / run if run else None
        elif kind in {"stairs", "escalator"}:
            count = survey.get("stepCount")
            source, target = building().nodes[a], building().nodes[b]
            rise = abs((target["floor"] - source["floor"]) * building().layout["floorHeight"] + target.get("elevation", 0) - source.get("elevation", 0))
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
            return Decision(name, "surface", f"uses {building().survey['surfaces'].get(surface, surface).lower()}, which this profile excludes.")
        if door.get("type") == "manual" and hard.doors == "automatic_or_open":
            return Decision(name, "door_operation", "uses a manual door; this profile requires an automatic or open doorway.")

        required = {"passage width": width, "threshold": threshold, "gradient": gradient, "surface": surface, "step height": step}
        if survey.get("door") or kind in {"lift", "lift_door"}:
            required |= {"door width": door_width, "door operation": door.get("type"), "door threshold": door.get("threshold")}
        missing.extend(key for key, value in required.items() if value is None)
        if missing:
            return Decision(name, UNKNOWN, "has no verified " + ", ".join(missing) + " measurement.")
        return evidence_decision

    def fixture_evidence(self, features: tuple[str, ...]) -> Decision | None:
        if self.evidence is None:
            return None
        findings = []
        for feature in features:
            state = self.evidence.state(feature)
            if state in (None, InfrastructureState.VERIFIED):
                continue
            detail = {
                InfrastructureState.UNAVAILABLE: "has a current simulated breakdown report.",
                InfrastructureState.STALE: "has stale operational evidence. A current confirmation is needed.",
                InfrastructureState.UNKNOWN: "has no simulated observation at this time.",
                InfrastructureState.CONFLICTING: "has conflicting simulated reports.",
            }[state]
            findings.append(Decision(building().features[feature]["label"], "evidence_" + state.value, detail, feature, state.value))
        return next((reason for reason in findings if not reason.uncertain), findings[0] if findings else None)

    @staticmethod
    def boarding_feature(destination: str, edge: dict) -> str | None:
        survey = edge.get("survey") or {}
        return survey.get("fixture") if survey.get("kind") == "lift_door" and destination.endswith("_cabin") else None

    def boarding_decision(self, a: str, b: str) -> Decision | None:
        lift = self.boarding_feature(b, building().graph[a][b])
        if lift is None:
            return None
        if not self.changes.get(lift, building().defaults[lift]):
            return Decision(building().features[lift]["label"], "closed", "is closed in this scenario.")
        return self.fixture_evidence((lift,))

    def departure_decision(self, node: str) -> Decision | None:
        if node == self.restrictions.unknown_heading:
            hard = self.profile.hard
            clearance = building().nodes[node].get("turnClearance")
            if clearance is None or clearance < max(hard.turning, hypot(hard.width, hard.length)):
                return Decision(place(node), "approach_needed", "needs a confirmed approach to verify a safe departure.")
        return None

    def turn_decision(self, previous: str, node: str, following: str) -> Decision | None:
        if (previous, node, following) in self.restrictions.blocked_turns:
            return Decision(place(node), "reported_turn", f"has a reported impassable turn toward {place(following)}.")
        angle = turning_angle(previous, node, following)
        if angle <= TURN_ANGLE:
            return None
        available = building().nodes[node].get("turnClearance")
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
        edge = building().graph[a][b]
        survey = edge.get("survey") or {}
        kind = survey.get("kind")
        door = building().doors.get(survey.get("door"), {})
        return (
            9 * (prefs.avoid_ramps and kind == "ramp")
            + 7 * (prefs.avoid_manual_doors and door.get("type") == "manual")
            + 2 * (prefs.avoid_turns and previous is not None and turning_angle(previous, a, b) > TURN_ANGLE)
            + 14 * (prefs.avoid_elevators and kind == "lift")
        )

    def effort_cost(self, previous: str | None, a: str, b: str) -> float:
        edge = building().graph[a][b]
        survey = edge.get("survey") or {}
        kind = survey.get("kind")
        distance = edge["distance"]
        if kind == "lift":
            return distance * .15
        if kind == "stairs":
            return distance * 3
        if kind == "ramp":
            ramp = building().survey["ramps"].get(survey.get("fixture"), {})
            return distance + 8 * (ramp.get("rise") or 0)
        turn = 1 if previous and turning_angle(previous, a, b) > TURN_ANGLE else 0
        manual = 2 if building().doors.get(survey.get("door"), {}).get("type") == "manual" else 0
        return distance + turn + manual

    def search(self, start: str, previous: str | None = None, *, preferred: bool = False, unknown: bool = False, objective: str | None = None):
        state = (previous, start)
        graph = self.surveyed if objective in {"diagnostic", "diagnostic_distance"} else self.states if unknown else self.verified
        return nx.single_source_dijkstra(graph, state, weight=objective or ("cost" if preferred else "metres"))

    def best_paths(self, start: str, previous: str | None = None, preferred: bool = False) -> dict[str, list[State]]:
        _, paths = self.search(start, previous, preferred=preferred)
        # Dijkstra delivers states by nondecreasing cost; the first state for a node is its best valid arrival.
        projected: dict[str, list[State]] = {}
        for state, path in paths.items():
            projected.setdefault(state[1], path)
        return projected

    def journey(self, start: str, previous: str | None = None, walked: float = 0,
                *, preferred: bool = False, unknown: bool = False, objective: str | None = None):
        weight = objective or ("cost" if preferred else "metres")
        key = (start, previous, walked, weight, unknown)
        if key not in self.journeys:
            graph = self.surveyed if objective in {"diagnostic", "diagnostic_distance"} else self.states if unknown else self.verified
            self.journeys[key] = explore(graph, (previous, start), walked, self.profile, self.changes, objective=weight, evidence=self.evidence)
        return self.journeys[key]

    def reachable_nodes(self, start: str, *, unknown: bool = False) -> set[str]:
        if self.profile.endurance.max_distance is not None:
            return set(self.journey(start, unknown=unknown).destinations)
        return {node for _, node in self.search(start, unknown=unknown)[0]}

    def reachable_distances(self, start: str) -> dict[str, float]:
        if self.profile.endurance.max_distance is not None:
            return {node: arrival.cost for node, arrival in self.journey(start).destinations.items()}
        cost, _ = self.search(start)
        nodes: dict[str, float] = {}
        for (_, node), length in cost.items():
            nodes.setdefault(node, length)
        return nodes

    def links_from(self, start: str, unknown: bool = False) -> set[frozenset[str]]:
        if self.profile.endurance.max_distance is not None:
            return self.journey(start, unknown=unknown).links
        graph = self.states if unknown else self.verified
        visited, _ = self.search(start, unknown=unknown)
        return {
            frozenset((state[1], next_state[1]))
            for state in visited for next_state in graph.successors(state)
        }

    def choose(self, start: str, end: str, previous: str | None = None, walked: float = 0,
               *, objective: str = "cost", unknown: bool = False) -> dict | None:
        endurance = self.profile.endurance
        rests = []
        if start == end:
            nodes = [start]
        elif endurance.max_distance is not None or objective == "cost" and self.profile.preferences.prefer_seating:
            arrival = self.journey(start, previous, walked, objective=objective, unknown=unknown).destinations.get(end)
            if arrival is None:
                return None
            nodes, rests = itinerary(arrival, endurance)
        else:
            _, paths = self.search(start, previous, objective=objective, unknown=unknown)
            path = next((path for (_, node), path in paths.items() if node == end), None)
            if path is None:
                return None
            nodes = [node for _, node in path]
        return self.describe_route(nodes, rests, previous)

    def describe_route(self, nodes: list[str], rests: list[dict], previous: str | None = None) -> dict:
        endurance = self.profile.endurance
        result = encode_route(nodes)
        for leg in result["legs"]:
            leg["walking_distance"] = walking_mm(leg) / 1000
        travel = sum(building().layout["elevatorSeconds"] if leg["elevator"] else leg["walking_distance"] / endurance.speed for leg in result["legs"])
        rest_time = sum(stop["seconds"] for stop in rests)
        effort = sum(self.effort_cost(prior, a, b) for prior, a, b in zip([previous, *nodes], nodes, nodes[1:]))
        return result | {
            **({"evidence": self.route_evidence(result["legs"], rests)} if self.evidence else {}),
            "effort": round(effort, 3),
            "rests": rests,
            "duration_seconds": round(travel + rest_time),
            "rest_seconds": rest_time,
        }

    def route_evidence(self, legs: list[dict], rests: list[dict]) -> dict:
        fixtures = [feature for leg in legs for feature in (*edge_blockers(leg), leg.get("boarding")) if feature]
        fixtures.extend(stop["feature"] for stop in rests)
        return self.evidence.summary(fixtures)

    def uncertain_alternative(self, start: str, end: str, previous: str | None, walked: float, verified: dict | None):
        if not self.evidence or not any(entry.state in UNCERTAIN_PENALTIES for entry in self.evidence.features.values()):
            return None
        candidate = self.choose(start, end, previous, walked, objective="diagnostic", unknown=True)
        if candidate and candidate["evidence"]["status"] == "uncertain" and (verified is None or candidate["distance"] < verified["distance"]):
            return candidate
        # A verified path can win the risk-weighted diagnostic search. Still surface a shorter uncertain option.
        if verified is not None:
            candidate = self.choose(start, end, previous, walked, objective="diagnostic_distance", unknown=True)
            if candidate and candidate["evidence"]["status"] == "uncertain" and candidate["distance"] < verified["distance"]:
                return candidate
        return None

    def endurance_decision(self, conventional: dict | None, walked: float) -> Decision | None:
        limit = self.profile.endurance.max_distance
        if conventional is None or limit is None:
            return None
        walking = sum(walking_mm(leg) for leg in conventional["legs"]) / 1000
        if walking > 0 and walking + walked > limit:
            prior = f" after {metres(walked)} already walked" if walked else ""
            return Decision("Shortest route", "walking_endurance",
                f"requires {metres(walking)} of walking without a scheduled rest{prior}. Your continuous limit is {metres(limit)}.")
        return None

    def walking_diagnostics(self, start: str, end: str, previous: str | None, walked: float) -> list[Decision]:
        """Explain a failed endurance check using profile-compatible paths and actual model lengths."""
        limit = self.profile.endurance.max_distance
        if limit is None:
            return []
        paths = self.best_paths(start, previous)
        path = paths.get(end)
        if not path:
            return []
        def distance(states):
            return sum(walking_mm(building().graph[a[1]][b[1]]) for a, b in zip(states, states[1:])) / 1000

        direct = distance(path)
        reasons = [Decision("Walking without a rest", "walking_endurance",
                            f"The shortest profile-compatible path covers {metres(direct)} of walking. "
                            f"Lift travel uses none of the {metres(limit)} continuous walking budget.")]
        if walked:
            reasons.append(Decision("Walking already used", "walking_endurance",
                                    f"{metres(walked)} since the last rest remains counted."))
        reached = self.journey(start, previous, walked).destinations
        rest_findings = 0
        for node, site in sorted(building().rests.items(), key=lambda item: distance(paths.get(item[0], []))):
            if rest_findings == 6:
                break
            approach = paths.get(node)
            if not approach:
                continue
            arrival = reached.get(node)
            heading = arrival.state[0] if arrival else approach[-1][0]
            onward = self.best_paths(node, heading).get(end)
            if not onward:
                continue
            feature = site["feature"]
            label = building().features[feature]["label"]
            rest_findings += 1
            if reason := suitability(site, self.profile, self.changes, self.evidence):
                reasons.append(Decision(label, "rest_unsuitable", reason, feature))
            elif arrival is None:
                reasons.append(Decision(label, "rest_unreachable", f"The shortest profile-compatible approach is "
                                        f"{metres(distance(approach))} of walking. This seat cannot be reached within the current walking budget.", feature))
            else:
                reasons.append(Decision(label, "rest_stretch",
                                        f"{metres(distance(approach))} of walking on the shortest approach. "
                                        f"The shortest continuation from this arrival uses {metres(distance(onward))} of walking without another rest.", feature))
        return reasons

    def decisions_on(self, path: list[str], previous: str | None = None) -> list[Decision]:
        reasons = []
        for a, b in zip(path, path[1:]):
            edge_reason = self.edge_reasons[frozenset((a, b))]
            turn_reason = self.turn_reasons.get((previous, a, b)) if previous else self.departure_decision(a)
            boarding_reason = self.boarding_reasons.get((a, b))
            reasons.extend(reason for reason in (edge_reason, boarding_reason, turn_reason) if reason)
            previous = a
        return reasons

    def exclusions(self, start: str, previous: str | None = None, walked: float = 0) -> list[Decision]:
        limited = self.profile.endurance.max_distance is not None
        reachable = self.journey(start, previous, walked).arrivals if limited else self.search(start, previous)[0]
        # Keep edge findings distinct from directional turn findings.
        reasons = []
        for a, b in sorted(building().graph.edges()):
            if reason := self.edge_reasons[frozenset((a, b))]:
                reasons.append(reason)
        for prev, node, next_node in sorted(self.turn_reasons):
            if ((prev, node) in reachable and (node, next_node) not in self.boarding_reasons
                    and self.edge_reasons[frozenset((node, next_node))] is None):
                reasons.append(self.turn_reasons[(prev, node, next_node)])
        if self.evidence:
            reasons.extend(reason for reason in self.boarding_reasons.values() if reason.evidence_state)
        if limited or self.profile.preferences.prefer_seating:
            for site in building().rests.values():
                if reason := suitability(site, self.profile, self.changes, self.evidence):
                    evidence_reason = self.fixture_evidence((site["feature"],))
                    reasons.append(evidence_reason or Decision(building().features[site["feature"]]["label"], "rest_unsuitable", reason, site["feature"]))
        return list(dict.fromkeys(reasons))

    def explanation(self, chosen: dict | None, conventional: dict | None, start: str,
                    end: str, previous: str | None, walked: float = 0, *, explain_preferences: bool = True) -> str:
        blocked = self.decisions_on(conventional["nodes"], previous) if conventional else []
        shortest_walk = self.endurance_decision(conventional, walked)
        if chosen is None:
            lead = "No verified route satisfies your mobility requirements."
            limit = self.profile.endurance.max_distance
            if limit is not None and end in self.best_paths(start, previous):
                return f"{lead} The available suitable rests cannot keep each walking stretch within {metres(limit)}."
            reason = blocked[0] if blocked else shortest_walk
            return f"{lead} {reason.name} {reason.detail}" if reason else lead

        lifts = list(dict.fromkeys(leg["elevator"] for leg in chosen["legs"] if leg["elevator"]))
        if lifts:
            names = " and ".join(building().features[lift]["label"].lower() for lift in lifts)
            opening = " / ".join(metres(building().survey["lifts"][lift]["clearWidth"]) for lift in lifts)
            result = f"Uses the {names} with {opening} door clearance."
        elif blocked:
            result = f"Avoids {blocked[0].name.lower()}: it {blocked[0].detail}"
        else:
            result = "The route meets the selected physical requirements."
        elevator_names = {feature["label"] for feature in building().features.values() if feature["type"] == "elevator"}
        alternatives = {
            decision.name: decision
            for decision in self.edge_reasons.values()
            if decision and decision.code in {"door_width", "cabin_size"}
            and decision.name in elevator_names
        }
        if lifts and alternatives:
            other = next(iter(alternatives.values()))
            result += f" {other.name} was excluded: it {other.detail}"
        if chosen["rests"]:
            names = ", ".join(building().features[stop["feature"]]["label"] for stop in chosen["rests"])
            if shortest_walk:
                result += f" {shortest_walk.name} {shortest_walk.detail}"
            result += f" Scheduled rest {'stops' if len(chosen['rests']) > 1 else 'stop'}: {names}."
        elif self.profile.endurance.max_distance is not None:
            result += f" Fits the {metres(self.profile.endurance.max_distance)} walking limit without a rest."
        if self.profile.preferences.prefer_seating and not chosen["rests"]:
            seats = [building().features[building().rests[node]["feature"]]["label"] for node in dict.fromkeys(chosen["nodes"])
                     if node in building().rests and suitability(building().rests[node], self.profile, self.changes, self.evidence) is None]
            if seats:
                result += f" Passes suitable seating at {', '.join(seats)}."
        if explain_preferences and any(self.profile.preferences.model_dump().values()):
            if self.profile.endurance.max_distance is not None:
                arrival = self.journey(start, previous, walked).destinations.get(end)
                shortest = itinerary(arrival, self.profile.endurance)[0] if arrival else None
            else:
                path = self.best_paths(start, previous).get(end)
                shortest = [node for _, node in path] if path else None
            if shortest and chosen["nodes"] != shortest:
                result += (" The route ranking weighs your preferences and scheduled rest time."
                           if self.profile.endurance.max_distance is not None
                           else " Your preferences favoured this path over the shortest verified route.")
        return result
