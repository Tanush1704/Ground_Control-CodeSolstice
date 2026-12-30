from datetime import UTC, datetime

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .accounts import router as account_router
from .account_store import AccountStoreUnavailable, ProfileNotFound
from .resilient_routes import SegmentRequest, routed, locked_fallbacks
from .resilience import Strategy
from .recovery import RecoveryInput, Reports, recover
from .accessibility import Mobility, PRESETS, Preset
from .benchmark import benchmark
from .building_api import building_scope, router as building_router
from .checkpoint_benchmark import checkpoint_benchmark
from .evidence import EvidenceSnapshot, SimulationEvidence
from .evidence_benchmark import evidence_benchmark
from .mall_graph import building
from .report_api import judge_reports, report_repository, router as report_router
from .reports import ReportStoreUnavailable, report_evidence
from .routing import analysis, heatmap, route_pair
from .settings import allowed_origins, private_storage_conflict

app = FastAPI(title="GroundControl Simulation API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Content-Type", "X-GroundControl-Building", "X-GroundControl-Building-Revision", "X-GroundControl-Mode"],
)

app.include_router(report_router)
app.include_router(building_router)

app.include_router(account_router)


@app.middleware("http")
async def request_scope(request: Request, call_next):
    # All route, evidence and reporting endpoints share the same request-local store selection.
    judge = request.headers.get("x-groundcontrol-mode") == "judge"
    account = request.url.path.startswith("/api/account/")
    if account and judge:
        return JSONResponse({"detail": "Use User Mode for account access"}, 403, headers={"Cache-Control": "no-store"})
    token = judge_reports.set(judge)
    try:
        if request.url.path.startswith("/api/") and request.url.path != "/api/health" and private_storage_conflict():
            response = JSONResponse({"detail": "Storage configuration is invalid"}, 503)
        else:
            response = await call_next(request)
    finally:
        judge_reports.reset(token)
    if account or request.url.path.startswith("/api/reports"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_errors(request: Request, error: RequestValidationError):
    if request.url.path.startswith("/api/account/"):
        # FastAPI's default validation response includes submitted input values.
        messages = {"email": "Enter a valid email address", "password": "Check the password length"}
        fields = {part for item in error.errors() for part in item["loc"] if isinstance(part, str)}
        detail = ". ".join(message for field, message in messages.items() if field in fields)
        return JSONResponse(status_code=422, content={"detail": detail or "Check the submitted account details"})
    # Keep useful field guidance without reflecting raw measurements or uploaded documents.
    details = [{"msg": item["msg"], "type": item["type"], "loc": item["loc"]} for item in error.errors()]
    return JSONResponse(status_code=422, content={"detail": details})


@app.exception_handler(AccountStoreUnavailable)
async def account_storage_error(_request: Request, _error: AccountStoreUnavailable):
    return JSONResponse(status_code=503, content={"detail": "Account storage is temporarily unavailable"})


@app.exception_handler(ProfileNotFound)
async def profile_not_found(_request: Request, _error: ProfileNotFound):
    return JSONResponse(status_code=404, content={"detail": "Mobility profile not found"})


@app.exception_handler(ReportStoreUnavailable)
async def report_store_unavailable(_request: Request, error: ReportStoreUnavailable):
    return JSONResponse(status_code=503, content={"detail": str(error)})


class Scenario(BaseModel):
    start: str
    profile: Mobility | Preset
    changes: dict[str, bool] = Field(default_factory=dict)
    evidence: SimulationEvidence | None = None
    use_saved_reports: bool = False


class RouteRequest(Scenario):
    end: str
    previous: str | None = None
    walked: float = Field(default=0, ge=0, le=10000, allow_inf_nan=False)
    strategy: Strategy | None = None
    segment: SegmentRequest | None = None
    reports: Reports = Field(default_factory=Reports)


class FallbackRequest(RouteRequest):
    nodes: list[str] = Field(min_length=1, max_length=150)
    rests: dict[int, str] = Field(default_factory=dict)


class RecoveryRequest(RouteRequest, RecoveryInput):
    profile: Mobility


class CompareRequest(RouteRequest):
    alternative: Mobility


def routing_profile(profile: Mobility | Preset, *, use_saved_reports: bool = False):
    # Keep the original V2 path for existing calls. Stored evidence uses functional presets.
    if isinstance(profile, Mobility) or building().id == "mall" and not use_saved_reports and profile in {"wheelchair", "elderly", "pedestrian"}:
        return profile
    return PRESETS[profile]


def validate_scenario(scenario: Scenario, *nodes: str) -> None:
    unknown_nodes = set((scenario.start, *nodes)) - building().nodes.keys()
    if unknown_nodes:
        raise HTTPException(status_code=422, detail=f"Unknown building node: {', '.join(sorted(unknown_nodes))}")
    if scenario.changes.keys() - building().features.keys():
        raise HTTPException(status_code=422, detail="Unknown infrastructure feature")


def resolve_simulation(data: SimulationEvidence | None, *, use_saved_reports: bool = False) -> EvidenceSnapshot | None:
    if data is not None:
        if data.monitored - building().features.keys() or any(report.feature_id not in data.monitored for report in data.observations):
            raise HTTPException(status_code=422, detail="Evidence must reference monitored features in the selected building")
        for report in data.observations:
            if report.scanner and report.feature_id not in building().report_landmarks.get(report.scanner.landmark_id, []):
                raise HTTPException(422, "A scanner report must match its confirmed infrastructure landmark")
    baseline = getattr(building(), "observations", ())
    if not use_saved_reports and not baseline:
        return EvidenceSnapshot.resolve(data) if data is not None else None
    instant = data.as_of if data else datetime.now(UTC)
    monitored = set(data.monitored if data else ()) | {obs.feature_id for obs in baseline}
    baseline = tuple(obs.model_copy(update={"source": f"Building survey · {obs.source}"}) for obs in baseline)
    observations = (*baseline, *(data.observations if data else ()))
    if use_saved_reports:
        return report_evidence(report_repository(), as_of=instant, monitored=monitored, observations=observations)
    return EvidenceSnapshot.from_observations(instant, monitored, observations)


@app.post("/api/evidence", dependencies=[Depends(building_scope)])
def simulate_evidence(data: SimulationEvidence, use_saved_reports: bool = False):
    return resolve_simulation(data, use_saved_reports=use_saved_reports).payload()


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/routes", dependencies=[Depends(building_scope)])
def routes(payload: RouteRequest):
    validate_scenario(payload, payload.end)
    if payload.previous is not None and not building().graph.has_edge(payload.previous, payload.start):
        raise HTTPException(status_code=422, detail="The incoming connection must meet the start node")
    evidence = resolve_simulation(payload.evidence, use_saved_reports=payload.use_saved_reports)
    profile = routing_profile(payload.profile, use_saved_reports=payload.use_saved_reports)
    if isinstance(profile, Mobility) and (payload.strategy or payload.segment):
        return routed(profile, payload.start, payload.end, payload.changes, payload.previous, payload.walked,
                      payload.strategy or "balanced", payload.segment, evidence, payload.reports.restrictions(payload.start, payload.previous))
    return route_pair(payload.start, payload.end, profile, payload.changes, payload.previous, payload.walked, evidence)


@app.post("/api/fallbacks", dependencies=[Depends(building_scope)])
def fallbacks(payload: FallbackRequest):
    validate_scenario(payload, payload.end, *payload.nodes)
    if payload.nodes[0] != payload.start or payload.nodes[-1] != payload.end:
        raise HTTPException(status_code=422, detail="Remaining path must meet the requested origin and destination")
    profile = routing_profile(payload.profile, use_saved_reports=payload.use_saved_reports)
    if not isinstance(profile, Mobility):
        raise HTTPException(status_code=422, detail="A functional profile is required")
    evidence = resolve_simulation(payload.evidence, use_saved_reports=payload.use_saved_reports)
    return locked_fallbacks(profile, payload.nodes, payload.changes, payload.previous, payload.walked, payload.rests,
                            payload.strategy or "balanced", evidence,
                            payload.reports.restrictions(payload.start, payload.previous))


@app.post("/api/recovery", dependencies=[Depends(building_scope)])
def recovery(payload: RecoveryRequest):
    validate_scenario(payload, payload.end)
    if payload.previous is not None and not building().graph.has_edge(payload.previous, payload.start):
        raise HTTPException(422, "The confirmed incoming connection must meet the landmark")
    evidence = resolve_simulation(payload.evidence, use_saved_reports=payload.use_saved_reports)
    return recover(payload, payload.profile, payload.start, payload.end, payload.previous, payload.walked,
                   payload.changes, evidence, payload.strategy or "balanced", payload.reports)


@app.post("/api/analysis", dependencies=[Depends(building_scope)])
def evaluate(payload: Scenario):
    validate_scenario(payload)
    profile = routing_profile(payload.profile, use_saved_reports=payload.use_saved_reports)
    evidence = resolve_simulation(payload.evidence, use_saved_reports=payload.use_saved_reports)
    return analysis(payload.start, profile, payload.changes, evidence)


@app.post("/api/heatmap", dependencies=[Depends(building_scope)])
def evaluate_heatmap(payload: Scenario):
    validate_scenario(payload)
    profile = routing_profile(payload.profile, use_saved_reports=payload.use_saved_reports)
    evidence = resolve_simulation(payload.evidence, use_saved_reports=payload.use_saved_reports)
    return heatmap(payload.start, profile, payload.changes, evidence)


@app.post("/api/compare", dependencies=[Depends(building_scope)])
def compare(payload: CompareRequest):
    validate_scenario(payload, payload.end)
    evidence = resolve_simulation(payload.evidence, use_saved_reports=payload.use_saved_reports)
    primary = routing_profile(payload.profile, use_saved_reports=payload.use_saved_reports)
    return [
        {
            "routes": routed(profile, payload.start, payload.end, payload.changes, None, 0, payload.strategy, None, evidence)
            if payload.strategy and isinstance(profile, Mobility) else route_pair(payload.start, payload.end, profile, payload.changes, evidence=evidence),
            "analysis": analysis(payload.start, profile, payload.changes, evidence),
            "heatmap": heatmap(payload.start, profile, payload.changes, evidence),
        }
        for profile in (primary, payload.alternative)
    ]


@app.get("/api/benchmark")
def evaluate_benchmark():
    return benchmark()


@app.get("/api/benchmark/evidence")
def evaluate_evidence_benchmark():
    return evidence_benchmark()


@app.get("/api/benchmark/checkpoints")
def evaluate_checkpoint_benchmark():
    return checkpoint_benchmark()
