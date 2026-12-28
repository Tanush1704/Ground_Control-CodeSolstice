from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .routing import FEATURES, NODES, Profile, analysis, heatmap, route_pair

app = FastAPI(title="GroundControl Simulation API", version="0.1.0")


class Scenario(BaseModel):
    start: str
    profile: Profile
    changes: dict[str, bool] = Field(default_factory=dict)


class RouteRequest(Scenario):
    end: str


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
    return route_pair(payload.start, payload.end, payload.profile, payload.changes)


@app.post("/api/analysis")
def evaluate(payload: Scenario):
    validate_scenario(payload)
    return analysis(payload.start, payload.profile, payload.changes)


@app.post("/api/heatmap")
def evaluate_heatmap(payload: Scenario):
    validate_scenario(payload)
    return heatmap(payload.start, payload.profile, payload.changes)
