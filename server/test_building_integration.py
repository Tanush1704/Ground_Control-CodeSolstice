from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi import Response

from server.accessibility import PRESETS
from server.building_api import builtin, import_building, record
from server.buildings import BuildingDocument, compile_building
from server.endurance import suitability
from server.evidence import EvidenceSnapshot, Observation, SimulationEvidence
from server.main import CompareRequest, RecoveryRequest, RouteRequest, Scenario, compare, evaluate, evaluate_heatmap, recovery, routes
from server.mall_graph import using_building
from server.report_api import list_reports, saved_report_evidence, submit_report
from server.reports import ReportInput
from server.resilience import dependencies

NOW = datetime(2026, 1, 1, 12, tzinfo=UTC)
TEST_SENSOR = {"landmark_id": "teaching_ground", "input": "sample", "kind": "notice"}


class AcademicIntegrationTests(TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.dict("os.environ", {"GROUNDCONTROL_BUILDING_DB": str(directory / "buildings.sqlite3"),
                                                  "GROUNDCONTROL_REPORT_DB": str(directory / "reports.sqlite3")}))
        self.doc, self.academic = builtin("academic")
        self.trip = dict(start="entrance", end="lab", profile=PRESETS["wheelchair"], strategy="shortest")

    def test_multifloor_profiles_and_fallback_use_the_same_building(self):
        with using_building(self.academic):
            comparison = compare(CompareRequest(**self.trip, alternative=PRESETS["powered"]))
            manual = comparison[0]["routes"]
            powered = comparison[1]["routes"]["accessible"]
            self.assertIn("teaching_lift", dependencies(manual["accessible"]))
            self.assertIn("public_lift", dependencies(powered))
            self.assertEqual(self.academic.nodes[powered["nodes"][-1]]["floor"], 1)
            checks = manual["resilience"]["failures"]
            failure = next(entry for entry in checks if entry["id"] == "teaching_lift")
            self.assertTrue(any("public_upper" in (check["recovery_nodes"] or []) for check in failure["checks"]))
            recovered = recovery(RecoveryRequest(**(self.trip | {"start": "reception"}), previous="entrance",
                                                 walked=4, reason="elevator", affected="teaching_lift"))
            self.assertEqual(recovered["outcome"], "destination")
            self.assertIn("public_lift", dependencies(recovered["routes"]["accessible"]))

    def test_endurance_heatmap_and_analysis_respect_suitable_rests(self):
        profile = PRESETS["powered"]
        profile = profile.model_copy(update={"endurance": profile.endurance.model_copy(update={"max_distance": 23})})
        request = self.trip | {"profile": profile}
        blocked = {"rest_atrium_seat": False}
        with using_building(self.academic):
            route = routes(RouteRequest(**request))["accessible"]
            self.assertEqual([rest["feature"] for rest in route["rests"]], ["rest_atrium_seat"])
            self.assertIsNone(routes(RouteRequest(**request, changes=blocked))["accessible"])
            self.assertEqual(evaluate_heatmap(Scenario(start="entrance", profile=profile, changes=blocked))["nodes"]["lab"],
                             "unreachable")
            self.assertIn("lab", evaluate(Scenario(start="entrance", profile=profile, changes=blocked))["current"]["inaccessible"])

    def test_imported_rest_provenance_and_expiry_preserve_endurance(self):
        profile = PRESETS["powered"]
        profile = profile.model_copy(update={"endurance": profile.endurance.model_copy(update={"max_distance": 23})})
        trip = self.trip | {"profile": profile}
        report = Observation(feature_id="rest_atrium_seat", available=True, observed_at=NOW,
                             valid_for_seconds=60, source="Seating operations")
        for provenance, elapsed, expected, reason in (
            ("unknown", 0, False, "unknown seating measurements"),
            ("estimated", 0, False, "estimated seating measurements"),
            ("measured", 0, True, None),
            ("measured", 60, False, "stale operational evidence"),
        ):
            with self.subTest(provenance=provenance, elapsed=elapsed):
                payload = self.doc.model_dump()
                seat = next(node for node in payload["nodes"] if node["id"] == "atrium_seat")
                seat["measurement"] = provenance
                document = BuildingDocument.model_validate(payload)
                simulation = SimulationEvidence(as_of=NOW + timedelta(seconds=elapsed),
                                                monitored={report.feature_id}, observations=[report])
                graph = compile_building("rest-test", document)
                with using_building(graph):
                    result = routes(RouteRequest(**trip, evidence=simulation))
                    self.assertEqual(bool(result["accessible"]), expected)
                    if not expected:
                        diagnostics = [item["detail"] for item in result["exclusions"]]
                        self.assertTrue(any(reason in detail for detail in diagnostics), diagnostics)
                    aid_profile = profile.model_copy(update={
                        "endurance": profile.endurance.model_copy(update={"rest_requirement": "aid_space"})})
                    if expected:
                        site = graph.rests["atrium_seat"]
                        verified = EvidenceSnapshot.resolve(simulation)
                        self.assertIn("no verified measurement", suitability(site | {"aidSpace": None}, aid_profile, {}, verified))
                        self.assertIn("does not provide", suitability(site | {"aidSpace": 0.2}, aid_profile, {}, verified))

    def test_scanner_and_embedded_observations_restrict_routes(self):
        scanner = Observation(feature_id="teaching_lift", available=False, observed_at=NOW, source="Visitor",
                              valid_for_seconds=900, scanner=TEST_SENSOR)
        simulated = SimulationEvidence(as_of=NOW, monitored={"teaching_lift"}, observations=[scanner])
        with using_building(self.academic):
            route = routes(RouteRequest(**self.trip, evidence=simulated))["accessible"]
            self.assertIn("public_lift", dependencies(route))
        document = BuildingDocument.model_validate(self.doc.model_dump() | {"evidence": [
            scanner.model_dump(exclude={"scanner"}) | {"source": "Visit audit"},
        ]})
        id_ = import_building(document)["id"]
        with using_building(record(id_)[1]):
            # Supply a historical clock only. The observation comes from the building document.
            trip = RouteRequest(**self.trip, evidence=SimulationEvidence(as_of=NOW, monitored=set()))
            self.assertIn("public_lift", dependencies(routes(trip)["accessible"]))

    def test_reports_with_identical_fixture_ids_stay_in_their_building(self):
        id_ = import_building(self.doc)["id"]
        with using_building(self.academic):
            payload = ReportInput(landmark_id="teaching_ground", feature_id="teaching_lift", observation_type="outage",
                                  observed_at=NOW, source="Visitor")
            report = submit_report(payload, Response())
            self.assertEqual(list_reports().reports, [report.report])
            self.assertEqual(saved_report_evidence(NOW)["features"]["teaching_lift"]["state"], "unavailable")
            trip = RouteRequest(**self.trip, use_saved_reports=True, evidence=SimulationEvidence(as_of=NOW, monitored=set()))
            self.assertIn("public_lift", dependencies(routes(trip)["accessible"]))
        with using_building(record(id_)[1]):
            self.assertEqual(list_reports().reports, [])
            self.assertEqual(saved_report_evidence(NOW)["features"], {})
            self.assertIn("teaching_lift", dependencies(routes(trip)["accessible"]))
        self.assertEqual(list_reports().reports, [])
