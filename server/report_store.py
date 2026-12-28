"""SQLite persistence. No routing or HTTP logic belongs in this adapter."""

import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path

from .reports import AccessibilityReport, MAX_VALIDITY_SECONDS, ReportInput, ReportStoreUnavailable

SCHEMA = f"""
    CREATE TABLE IF NOT EXISTS accessibility_reports (
        id INTEGER PRIMARY KEY,
        landmark_id TEXT NOT NULL,
        feature_id TEXT NOT NULL,
        observation_type TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        source TEXT NOT NULL,
        source_key TEXT NOT NULL,
        valid_for_seconds INTEGER NOT NULL CHECK (valid_for_seconds BETWEEN 1 AND {MAX_VALIDITY_SECONDS}),
        UNIQUE (landmark_id, feature_id, observation_type, observed_at, source_key)
    )
"""
COLUMNS = "id, landmark_id, feature_id, observation_type, observed_at, source, valid_for_seconds"
IDENTITY = "landmark_id, feature_id, observation_type, observed_at, source_key"


def utc_text(timestamp: datetime) -> str:
    return timestamp.astimezone(UTC).isoformat(timespec="microseconds")


class SQLiteReportRepository:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with closing(sqlite3.connect(self.path, timeout=5)) as connection, connection:
                connection.row_factory = sqlite3.Row
                connection.execute(SCHEMA)
                connection.execute("CREATE INDEX IF NOT EXISTS accessibility_reports_time ON accessibility_reports (observed_at)")
                yield connection
        except (sqlite3.Error, OSError) as error:
            raise ReportStoreUnavailable("Local accessibility report storage is unavailable") from error

    def submit(self, report: ReportInput) -> tuple[AccessibilityReport, bool]:
        identity = (report.landmark_id, report.feature_id, report.observation_type,
                    utc_text(report.observed_at), report.source_key)
        with self.connection() as db:
            inserted = db.execute(
                f"""INSERT INTO accessibility_reports ({IDENTITY}, source, valid_for_seconds)
                    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT ({IDENTITY}) DO NOTHING""",
                (*identity, report.source, report.valid_for_seconds),
            ).rowcount == 1
            row = db.execute(
                f"""SELECT {COLUMNS} FROM accessibility_reports
                    WHERE landmark_id = ? AND feature_id = ? AND observation_type = ?
                    AND observed_at = ? AND source_key = ?""",
                identity,
            ).fetchone()
            return AccessibilityReport.model_validate(dict(row)), inserted

    def get(self, report_id: int) -> AccessibilityReport | None:
        with self.connection() as db:
            row = db.execute(f"SELECT {COLUMNS} FROM accessibility_reports WHERE id = ?", (report_id,)).fetchone()
            return AccessibilityReport.model_validate(dict(row)) if row else None

    def page(self, *, feature_id: str | None, landmark_id: str | None,
             before_id: int | None, limit: int) -> list[AccessibilityReport]:
        conditions = []
        parameters = []
        for clause, value in (("feature_id = ?", feature_id), ("landmark_id = ?", landmark_id), ("id < ?", before_id)):
            if value is not None:
                conditions.append(clause)
                parameters.append(value)
        clause = "WHERE " + " AND ".join(conditions) if conditions else ""
        with self.connection() as db:
            rows = db.execute(f"SELECT {COLUMNS} FROM accessibility_reports {clause} ORDER BY id DESC LIMIT ?",
                              (*parameters, limit))
            return [AccessibilityReport.model_validate(dict(row)) for row in rows]

    def observed_through(self, as_of: datetime) -> list[AccessibilityReport]:
        with self.connection() as db:
            rows = db.execute(f"SELECT {COLUMNS} FROM accessibility_reports WHERE observed_at <= ?", (utc_text(as_of),))
            return [AccessibilityReport.model_validate(dict(row)) for row in rows]
