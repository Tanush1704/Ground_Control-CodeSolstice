import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from server.report_api import evaluate_saved_reports
from server.report_evaluation import AS_OF, EXPIRED, OLDER
from server.report_store import SQLiteReportRepository
from server.reports import report_evidence


class ReportEvaluationTests(TestCase):
    def test_fixed_suite_uses_independent_temporary_data(self):
        with TemporaryDirectory() as directory:
            primary = Path(directory) / "user.sqlite3"
            with patch.dict("os.environ", {"GROUNDCONTROL_REPORT_DB": str(primary)}):
                result = evaluate_saved_reports()
            self.assertFalse(primary.exists())

        self.assertEqual(result["passed"], 8)
        self.assertEqual(result["false_clears"], 0)
        self.assertEqual(result["violations"], 0)
        rows = {row["label"]: row for row in result["rows"]}
        self.assertEqual(rows["Duplicate retry with a longer validity"]["duplicates"], 1)
        self.assertEqual(rows["Older operating report arrives late"]["state"], "conflicting")
        self.assertEqual(rows["Outage expires at the evaluation time"]["state"], "stale")
        self.assertEqual(rows["New operating report follows expiry"]["lift"], "west_lift")
        self.assertFalse(rows["Observation outside the route"]["route_changed"])
        self.assertIsNone(rows["Powered chair cannot use the narrower alternative"]["lift"])

    def test_sqlite_backup_preserves_expired_outage_and_duplicate_identity(self):
        with TemporaryDirectory() as directory:
            original = Path(directory) / "original.sqlite3"
            restored = Path(directory) / "restored.sqlite3"
            writer = SQLiteReportRepository(original)
            writer.submit(OLDER)
            outage, _ = writer.submit(EXPIRED)
            with closing(sqlite3.connect(original)) as source, closing(sqlite3.connect(restored)) as backup:
                source.backup(backup)

            reader = SQLiteReportRepository(restored)
            self.assertEqual(reader.get(outage.id), outage)
            self.assertEqual(report_evidence(reader, as_of=AS_OF).state("west_lift"), "stale")
            self.assertEqual(reader.submit(EXPIRED), (outage, False))
