"""Request-local recovery from a visitor-confirmed building checkpoint."""

from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

from .accessibility import Mobility
from .endurance import suitability
from .evidence import EvidenceSnapshot
from .mall_graph import building
from .personalized import Restrictions
from .resilience import Checkpoint, ResiliencePlanner, Strategy, validate_itinerary, why_no_recovery
from .resilient_routes import itinerary_stops, routed

from .mall_graph import LANDMARKS
Reason = Literal["missed", "blocked", "elevator", "rest", "turn", "unexpected"]


class Reports(BaseModel):
    links: list[tuple[str, str]] = Field(default_factory=list, max_length=100)
    turns: list[tuple[str, str, str]] = Field(default_factory=list, max_length=100)
    heading_unknown: bool = False

    def restrictions(self, start: str, previous: str | None) -> Restrictions:
        if any(not building().graph.has_edge(a, b) for a, b in self.links):
            raise HTTPException(422, "A reported block must name a connection in the selected building")
        if any(not building().graph.has_edge(a, b) or not building().graph.has_edge(b, c) for a, b, c in self.turns):
            raise HTTPException(422, "A reported turn must name connected approach and departure segments")
        return Restrictions(frozenset(frozenset(link) for link in self.links), frozenset(self.turns),
                            start if self.heading_unknown and previous is None else None)


class RecoveryInput(BaseModel):
    reason: Reason
    affected: str | None = None
    remaining: list[str] = Field(default_factory=list, max_length=150)
    rest_stops: dict[int, str] = Field(default_factory=dict)


def checked_report(reason, affected, start, previous, changes, reports):
    changes = changes.copy()
    if reason == "blocked":
        if not affected or not building().graph.has_edge(start, affected):
            raise HTTPException(422, "Select the adjacent connection that is blocked")
        if not any({start, affected} == set(link) for link in reports.links):
            reports = reports.model_copy(update={"links": [*reports.links, (start, affected)]})
    if reason == "turn":
        if previous is None or not affected or not building().graph.has_edge(start, affected):
            raise HTTPException(422, "Select the approach and departure of the turn")
        turn = (previous, start, affected)
        if turn not in reports.turns:
            reports = reports.model_copy(update={"turns": [*reports.turns, turn]})
    if reason == "elevator":
        if not affected or building().features.get(affected, {}).get("type") != "elevator":
            raise HTTPException(422, "Select the elevator reported unavailable")
        changes[affected] = False
    return changes, reports


def recover(request: RecoveryInput, profile: Mobility, start: str, end: str, previous: str | None,
            walked: float, changes: dict, evidence: EvidenceSnapshot | None, strategy: Strategy,
            reports: Reports, *, landmark_required=True):
    if landmark_required and start not in building().landmarks:
        raise HTTPException(422, "Confirm a catalogued landmark before requesting recovery")
    changes, reports = checked_report(request.reason, request.affected, start, previous, changes, reports)
    reports = reports.model_copy(update={"heading_unknown": previous is None})
    restrictions = reports.restrictions(start, previous)
    engine = ResiliencePlanner(profile, changes, evidence, restrictions)
    planner = engine.planner()
    result = {"changes": changes, "reports": reports, "outcome": "hold", "routes": None, "rest_node": None,
              "message": "Pause where it is safe. If someone nearby can help, ask them to confirm your landmark or check the obstruction. Use a venue contact if you have one."}
    if request.reason != "rest":
        if request.remaining:
            nodes = request.remaining
            if nodes[0] != start or nodes[-1] != end or any(not building().graph.has_edge(a, b) for a, b in zip(nodes, nodes[1:])):
                raise HTTPException(422, "The remaining route must connect the confirmed landmark to the destination")
            plan = planner.describe_route(nodes, itinerary_stops(profile, nodes, request.rest_stops), previous)
            if not validate_itinerary(plan, planner, previous, walked):
                return result | {"outcome": "keep", "message": "The remaining route still satisfies your profile. Keep following it."}
        routes = routed(profile, start, end, changes, previous, walked, strategy, None, evidence, restrictions)
        if routes["accessible"]:
            return result | {"outcome": "destination", "routes": routes, "message": routes["explanation"]}
        explanation = why_no_recovery(planner, Checkpoint(0, start, previous, walked, 0), end)
        if departure := planner.departure_decision(start):
            explanation = f"{departure.name} {departure.detail}"
    else:
        explanation = "No verified suitable seat is reachable within your remaining walking distance."

    seats = []
    for node, seat in building().rests.items():
        if suitability(seat, profile, changes, evidence):
            continue
        plan = engine.choose(start, node, previous, walked, "metres")
        if plan is not None and not validate_itinerary(plan, planner, previous, walked):
            seats.append((plan["distance"], node, plan, seat))
    if seats:
        _, node, plan, seat = min(seats)
        stop = {"index": len(plan["legs"]), "node": node, "feature": seat["feature"], "seconds": profile.endurance.rest_seconds}
        plan = planner.describe_route(plan["nodes"], [*plan["rests"], stop], previous)
        message = f"Rest at {building().features[seat['feature']]['label']}. Your walking allowance resets after the scheduled rest completes."
        if request.reason != "rest":
            message = "No verified route to the destination. " + explanation + " " + message
        return result | {"outcome": "rest", "rest_node": node, "message": message,
                         "routes": {"accessible": plan, "conventional": None, "explanation": message}}
    return result | {"message": explanation + " " + result["message"]}
