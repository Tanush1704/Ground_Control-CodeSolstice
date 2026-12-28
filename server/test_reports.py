from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException, Response
from pydantic import ValidationError

from server.accessibility import PRESETS
from server.evidence import Observation, SimulationEvidence
from server.main import RouteRequest, routes, simulate_evidence
from server.report_api import get_report, list_reports, saved_report_evidence, submit_report
from server.report_store import SQLiteReportRepository
from server.reports import ReportInput, ReportStoreUnavailable
from server.resilience import dependencies

NOW = datetime(2026, 1, 1, 12, tzinfo=UTC)


def input_report(**overrides):
    return ReportInput.model_validate({
        "landmark_id": "west_ground", "feature_id": "west_lift", "observation_type": "outage",
        "observed_at": NOW, "source": "Mall desk", "valid_for_seconds": 60,
    } | overrides)


class ReportsTests(TestCase):
    def setUp(self):
        directory = self.enterContext(TemporaryDirectory())
        self.path = Path(directory) / "local" / "reports.sqlite3"
        self.enterContext(patch.dict("os.environ", {"GROUNDCONTROL_REPORT_DB": str(self.path)}))
        self.store = SQLiteReportRepository(self.path)

    def test_submission_survives_reopen_and_duplicate_keeps_original_expiry(self):
        original = submit_report(input_report(), Response(status_code=201))
        duplicate_response = Response(status_code=201)
        duplicate = submit_report(input_report(source="  MALL  desk  ", observed_at="2026-01-01T17:30:00+05:30",
                                               valid_for_seconds=7200), duplicate_response)
        self.assertFalse(original.duplicate)
        self.assertTrue(duplicate.duplicate)
        self.assertEqual(duplicate_response.status_code, 200)
        self.assertEqual(duplicate.report, original.report)
        self.assertEqual(duplicate.report.expires_at, NOW + timedelta(minutes=1))
        self.assertEqual(SQLiteReportRepository(self.path).get(original.report.id), original.report)

    def test_concurrent_duplicates_write_one_row(self):
        report = input_report()
        with ThreadPoolExecutor(max_workers=6) as workers:
            attempts = list(workers.map(lambda _: self.store.submit(report), range(12)))
        self.assertEqual(sum(created for _, created in attempts), 1)
        self.assertEqual({item.id for item, _ in attempts}, {1})
        self.assertEqual(len(list_reports().reports), 1)

    def test_retrieval_filters_and_paginates_without_skipping_reports(self):
        first, _ = self.store.submit(input_report())
        east, _ = self.store.submit(input_report(feature_id="east_lift", landmark_id="east_ground"))
        latest, _ = self.store.submit(input_report(landmark_id="west_upper"))
        page = list_reports(limit=2)
        self.assertEqual([item.id for item in page.reports], [latest.id, east.id])
        self.assertEqual([item.id for item in list_reports(before_id=page.next_before_id).reports], [first.id])
        self.assertEqual(list_reports(landmark_id="west_upper", feature_id="west_lift").reports, [latest])
        self.assertEqual(list_reports(feature_id="west_lift").reports, [latest, first])
        self.assertEqual(get_report(first.id), first)
        with self.assertRaises(HTTPException) as error:
            get_report(latest.id + 1)
        self.assertEqual(error.exception.status_code, 404)

    def test_validates_landmark_feature_observation_timestamp_and_source(self):
        for fields in ({"landmark_id": "not-a-landmark"}, {"feature_id": "east_lift"},
                       {"observation_type": "safe"}, {"observed_at": "2026-01-01T12:00:00"},
                       {"valid_for_seconds": 0}, {"source": "  "}, {"source": "A\x00"},
                       {"image": "frames"}):
            with self.subTest(fields=fields), self.assertRaises(ValidationError):
                input_report(**fields)
        with self.assertRaises(HTTPException) as error:
            submit_report(input_report(observed_at=datetime.now(UTC) + timedelta(hours=1)), Response())
        self.assertEqual(error.exception.status_code, 422)
        self.assertFalse(self.path.exists())

    def test_conflict_expiry_and_later_confirmation_use_existing_resolver(self):
        self.store.submit(input_report(source="Floor team"))
        self.store.submit(input_report(source="Mall desk", observation_type="operational",
                                       observed_at=NOW - timedelta(minutes=1), valid_for_seconds=600))
        before_report = saved_report_evidence(NOW - timedelta(microseconds=1))
        self.assertEqual(before_report["features"]["west_lift"]["state"], "verified")
        self.assertEqual(saved_report_evidence(NOW)["features"]["west_lift"]["state"], "conflicting")
        boundary = NOW + timedelta(seconds=60)
        self.assertEqual(saved_report_evidence(boundary)["features"]["west_lift"]["state"], "stale")
        self.store.submit(input_report(source="Mall desk", observation_type="operational", observed_at=boundary))
        self.assertEqual(saved_report_evidence(boundary)["features"]["west_lift"]["state"], "verified")
        self.assertEqual(len(list_reports().reports), 3)

    def test_same_source_disagreement_at_same_instant_is_kept(self):
        self.store.submit(input_report())
        self.store.submit(input_report(observation_type="operational", source="MALL DESK"))
        self.assertEqual(saved_report_evidence(NOW)["features"]["west_lift"]["state"], "conflicting")

    def test_routing_opt_in_excludes_outages_without_changing_legacy_requests(self):
        scenario = {"start": "entrance", "end": "cinema", "profile": "wheelchair"}
        before = routes(RouteRequest(**scenario))
        self.assertFalse(self.path.exists())
        self.store.submit(input_report())
        evidence = SimulationEvidence(as_of=NOW, monitored=set())
        self.assertIn("west_lift", dependencies(routes(RouteRequest(**scenario))["accessible"]))
        opted_in = routes(RouteRequest(**scenario, use_saved_reports=True, evidence=evidence))
        fixtures = dependencies(opted_in["accessible"])
        self.assertIn("east_lift", fixtures)
        self.assertNotIn("west_lift", fixtures)
        self.assertIn("west_lift", dependencies(before["accessible"]))

    def test_stored_observations_never_override_mobility_or_remaining_endurance(self):
        self.store.submit(input_report(observation_type="operational"))
        self.store.submit(input_report(landmark_id="east_ground", feature_id="east_lift"))
        evidence = SimulationEvidence(as_of=NOW, monitored=set())
        powered = routes(RouteRequest(start="entrance", end="cinema", profile="powered", strategy="balanced",
                                      use_saved_reports=True, evidence=evidence))
        self.assertIsNone(powered["accessible"])
        mobility = PRESETS["elderly"]
        mobility = mobility.model_copy(update={"endurance": mobility.endurance.model_copy(update={"max_distance": 16})})
        request = dict(start="south", previous="entrance", walked=12, end="cafe", profile=mobility, strategy="balanced")
        self.assertIsNotNone(routes(RouteRequest(**request))["accessible"])
        self.store.submit(input_report(landmark_id="west_bench_approach", feature_id="west_bench", observation_type="obstruction"))
        self.assertIsNone(routes(RouteRequest(**request, use_saved_reports=True, evidence=evidence))["accessible"])

    def test_inline_and_saved_sources_do_not_supersede_each_other(self):
        self.store.submit(input_report())
        inline = Observation(feature_id="west_lift", available=True, source="Saved report · mall desk",
                             observed_at=NOW + timedelta(seconds=1), valid_for_seconds=60)
        evidence = SimulationEvidence(as_of=inline.observed_at, monitored={"west_lift"}, observations=[inline])
        scenario = dict(start="entrance", end="cinema", profile=PRESETS["wheelchair"], strategy="balanced", evidence=evidence)
        self.assertIn("west_lift", dependencies(routes(RouteRequest(**scenario))["accessible"]))
        result = routes(RouteRequest(**scenario, use_saved_reports=True))
        self.assertIn("east_lift", dependencies(result["accessible"]))
        self.assertTrue(any(item.get("evidence_state") == "conflicting" for item in result["exclusions"]))

    def test_combined_snapshot_for_navigation_keeps_local_sources_and_fixed_clock(self):
        self.store.submit(input_report())
        inline = Observation(feature_id="east_lift", available=True, source="Simulated independent inspection",
                             observed_at=NOW, valid_for_seconds=90)
        evidence = SimulationEvidence(as_of=NOW, monitored={"east_lift"}, observations=[inline])
        self.assertNotIn("west_lift", simulate_evidence(evidence)["features"])
        combined = simulate_evidence(evidence, use_saved_reports=True)["features"]
        self.assertEqual(combined["west_lift"]["state"], "unavailable")
        self.assertEqual(combined["east_lift"]["state"], "verified")
        self.assertEqual(combined["east_lift"]["observations"][0]["source"], "Simulation · Simulated independent inspection")

    def test_store_failures_have_a_storage_specific_error(self):
        self.path.parent.write_text("Not a directory")
        with self.assertRaises(ReportStoreUnavailable):
            list_reports()
