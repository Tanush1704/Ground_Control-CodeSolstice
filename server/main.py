from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .resilient_routes import SegmentRequest, routed, locked_fallbacks
from .resilience import Strategy
from .accessibility import Mobility, PRESETS, Preset
from .benchmark import benchmark
from .mall_graph import FEATURES, GRAPH, NODES
from .routing import analysis, heatmap, route_pair
from .settings import allowed_origins

app = FastAPI(title="GroundControl Simulation API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class Scenario(BaseModel):
    start: str
    profile: Mobility | Preset
    changes: dict[str, bool] = Field(default_factory=dict)


class RouteRequest(Scenario):
    end: str
    previous: str | None = None
    walked: float = Field(default=0, ge=0, le=10000, allow_inf_nan=False)
    strategy: Strategy | None = None
    segment: SegmentRequest | None = None


class FallbackRequest(RouteRequest):
    nodes: list[str] = Field(min_length=1, max_length=150)
    rests: dict[int, str] = Field(default_factory=dict)


class CompareRequest(RouteRequest):
    alternative: Mobility


def routing_profile(profile: Mobility | Preset):
    # V2 callers can still send the three original profile IDs.
    return profile if isinstance(profile, Mobility) or profile in {"wheelchair", "elderly", "pedestrian"} else PRESETS[profile]


def validate_scenario(scenario: Scenario, *nodes: str) -> None:
    unknown_nodes = set((scenario.start, *nodes)) - NODES.keys()
    if unknown_nodes:
        raise HTTPException(status_code=422, detail=f"Unknown mall node: {', '.join(sorted(unknown_nodes))}")
    if scenario.changes.keys() - FEATURES.keys():
        raise HTTPException(status_code=422, detail="Unknown infrastructure feature")


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/routes")
def routes(payload: RouteRequest):
    validate_scenario(payload, payload.end)
    if payload.previous is not None and not GRAPH.has_edge(payload.previous, payload.start):
        raise HTTPException(status_code=422, detail="The incoming connection must meet the start node")
    profile = routing_profile(payload.profile)
    if isinstance(profile, Mobility) and (payload.strategy or payload.segment):
        return routed(profile, payload.start, payload.end, payload.changes, payload.previous, payload.walked,
                      payload.strategy or "balanced", payload.segment)
    return route_pair(payload.start, payload.end, profile, payload.changes, payload.previous, payload.walked)


@app.post("/api/fallbacks")
def fallbacks(payload: FallbackRequest):
    validate_scenario(payload, payload.end, *payload.nodes)
    if payload.nodes[0] != payload.start or payload.nodes[-1] != payload.end:
        raise HTTPException(status_code=422, detail="Remaining path must meet the requested origin and destination")
    profile = routing_profile(payload.profile)
    if not isinstance(profile, Mobility):
        raise HTTPException(status_code=422, detail="A functional profile is required")
    return locked_fallbacks(profile, payload.nodes, payload.changes, payload.previous, payload.walked, payload.rests,
                            payload.strategy or "balanced")


@app.post("/api/analysis")
def evaluate(payload: Scenario):
    validate_scenario(payload)
    return analysis(payload.start, routing_profile(payload.profile), payload.changes)


@app.post("/api/heatmap")
def evaluate_heatmap(payload: Scenario):
    validate_scenario(payload)
    return heatmap(payload.start, routing_profile(payload.profile), payload.changes)


@app.post("/api/compare")
def compare(payload: CompareRequest):
    validate_scenario(payload, payload.end)
    return [
        {
            "routes": routed(profile, payload.start, payload.end, payload.changes, None, 0, payload.strategy, None)
            if payload.strategy and isinstance(profile, Mobility) else route_pair(payload.start, payload.end, profile, payload.changes),
            "analysis": analysis(payload.start, profile, payload.changes),
            "heatmap": heatmap(payload.start, profile, payload.changes),
        }
        for profile in (routing_profile(payload.profile), payload.alternative)
    ]


@app.get("/api/benchmark")
def evaluate_benchmark():
    return benchmark()
