from fastapi import HTTPException
from pydantic import BaseModel, Field

from .accessibility import Mobility

from .evidence import EvidenceSnapshot
from .mall_graph import building
from .personalized import Restrictions
from .resilience import ResiliencePlanner, Segment, Strategy, recovery_prefixes, validate_itinerary
from .routing import route


class SegmentRequest(BaseModel):
    source: str
    target: str
    progress: float = Field(gt=0, lt=1, allow_inf_nan=False)


def routed(profile: Mobility, start: str, end: str, changes: dict, previous: str | None, walked: float,
           strategy: Strategy, segment: SegmentRequest | None, evidence: EvidenceSnapshot | None = None,
           restrictions: Restrictions = Restrictions()):
    engine = ResiliencePlanner(profile, changes, evidence, restrictions)
    if segment is not None:
        if not building().graph.has_edge(segment.source, segment.target):
            raise HTTPException(status_code=422, detail="The current segment must be a connection in the selected building")
        positions = list(recovery_prefixes(Segment(**segment.model_dump()), profile, changes, walked, evidence))
        if not positions:
            return {"conventional": None, "accessible": None, "recovery_prefix": None,
                    "explanation": "No verified recovery from this position. Turning clearance or remaining walking endurance rules out clearing this segment.",
                    "exclusions": []}
    else:
        positions = [(start, previous, walked, None)]

    # Prefer to keep moving toward the planned waypoint. Reverse only when continuing has no verified recovery.
    for start, previous, walked, prefix in positions:
        plan, assessment = engine.recommend(start, end, previous, walked, strategy)
        if plan:
            break
    else:
        start, previous, walked, prefix = positions[0]
        assessment = None
    reference = route(start, end, None, changes)
    planner = engine.planner()
    reasons = planner.decisions_on(reference["nodes"], previous) if reference else []
    if endurance := planner.endurance_decision(reference, walked):
        reasons.append(endurance)
    if plan is None:
        reasons = planner.walking_diagnostics(start, end, previous, walked) + reasons
    reasons += planner.exclusions(start, previous, walked)
    result = {
        "conventional": reference, "accessible": plan, "resilience": assessment,
        "explanation": planner.explanation(plan, reference, start, end, previous, walked, explain_preferences=strategy == "balanced"),
        "exclusions": [reason.payload() for reason in dict.fromkeys(reasons)],
        "recovery_prefix": prefix,
        **({"uncertain_alternative": planner.uncertain_alternative(start, end, previous, walked, plan)} if evidence else {}),
    }
    if evidence and result["uncertain_alternative"] is not None and plan is None:
        result["explanation"] += " A possible route depends on uncertain environmental evidence."
    if prefix and prefix["to"] == 0 and plan:
        result["explanation"] = "Reverse to the previous waypoint using verified turning clearance. " + result["explanation"] if not prefix["exitOnly"] else result["explanation"]
    return result


def locked_fallbacks(profile: Mobility, nodes: list[str], changes: dict, previous: str | None, walked: float,
                     rests: dict[int, str], strategy: Strategy, evidence: EvidenceSnapshot | None = None,
                     restrictions: Restrictions = Restrictions()):
    if any(not building().graph.has_edge(a, b) for a, b in zip(nodes, nodes[1:])) or (previous and not building().graph.has_edge(previous, nodes[0])):
        raise HTTPException(status_code=422, detail="The remaining itinerary must follow the selected building’s graph")
    stops = itinerary_stops(profile, nodes, rests)
    engine = ResiliencePlanner(profile, changes, evidence, restrictions)
    planner = engine.planner()
    plan = planner.describe_route(nodes, stops, previous)
    if validate_itinerary(plan, planner, previous, walked):
        return None
    shortest = engine.choose(nodes[0], nodes[-1], previous, walked, "metres")
    if shortest is None:
        return None
    return engine.report(plan, engine.evaluate(plan, previous, walked), shortest, 1, strategy)


def itinerary_stops(profile: Mobility, nodes: list[str], rests: dict[int, str]) -> list[dict]:
    stops = []
    for index, feature in rests.items():
        if not 0 <= index < len(nodes) or building().rests.get(nodes[index], {}).get("feature") != feature:
            raise HTTPException(status_code=422, detail="A scheduled rest must be at the matching approach")
        stops.append({"index": index, "node": nodes[index], "feature": feature, "seconds": profile.endurance.rest_seconds})
    return sorted(stops, key=lambda stop: stop["index"])
