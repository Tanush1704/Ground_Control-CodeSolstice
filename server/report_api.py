"""FastAPI endpoints for local simulated accessibility reports."""

from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import AwareDatetime, BaseModel

from .building_api import building_scope, require_shared_writes
from .mall_graph import MALL_BUILDING, building, using_building
from .report_evaluation import evaluate_reports
from .report_store import SQLiteReportRepository
from .reports import AccessibilityReport, ReportInput, ReportRepository, report_evidence
from .settings import report_database_path

router = APIRouter(prefix="/api/reports", tags=["local reports"], dependencies=[Depends(building_scope)])
judge_reports = ContextVar("judge_reports", default=False)
MAX_REPORT_ID = 2**63 - 1


def report_repository() -> ReportRepository:
    path = report_database_path()
    if judge_reports.get():
        path = path.parent / "judge" / path.name
    return SQLiteReportRepository(path if building().id == "mall" else path.with_name(f"{path.stem}-{building().id}{path.suffix}"))


class ReportSubmission(BaseModel):
    report: AccessibilityReport
    duplicate: bool


class ReportPage(BaseModel):
    reports: list[AccessibilityReport]
    next_before_id: int | None


@router.post("", status_code=201, dependencies=[Depends(require_shared_writes)], responses={200: {"model": ReportSubmission, "description": "Duplicate report"}})
def submit_report(payload: ReportInput, response: Response) -> ReportSubmission:
    if payload.observed_at > datetime.now(UTC):
        raise HTTPException(422, "Report observation time cannot be in the future")
    report, created = report_repository().submit(payload)
    if not created:
        response.status_code = 200
    return ReportSubmission(report=report, duplicate=not created)


@router.get("")
def list_reports(
    feature_id: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
    landmark_id: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
    before_id: Annotated[int | None, Query(gt=0, le=MAX_REPORT_ID)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> ReportPage:
    if feature_id is not None and feature_id not in building().features:
        raise HTTPException(422, "Unknown infrastructure feature")
    if landmark_id is not None and landmark_id not in building().report_landmarks:
        raise HTTPException(422, "Unknown reportable landmark")
    reports = report_repository().page(feature_id=feature_id, landmark_id=landmark_id, before_id=before_id, limit=limit + 1)
    return ReportPage(reports=reports[:limit], next_before_id=reports[limit - 1].id if len(reports) > limit else None)


@router.get("/evidence")
def saved_report_evidence(as_of: AwareDatetime | None = None):
    return report_evidence(report_repository(), as_of=as_of or datetime.now(UTC)).payload()


@router.get("/evaluation")
def evaluate_saved_reports():
    with using_building(MALL_BUILDING):
        return evaluate_reports()


@router.get("/{report_id}")
def get_report(report_id: Annotated[int, Path(gt=0, le=MAX_REPORT_ID)]) -> AccessibilityReport:
    report = report_repository().get(report_id)
    if report is None:
        raise HTTPException(404, "Accessibility report not found")
    return report
