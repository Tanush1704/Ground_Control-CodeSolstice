from unittest import TestCase

from fastapi import HTTPException
from pydantic import ValidationError

from server.accessibility import PRESETS
from server.evidence import Observation, SimulationEvidence
from server.evidence_benchmark import AS_OF, observation
from server.main import RouteRequest, resolve_simulation, routes
from server.mall_graph import FEATURES, GRAPH, SCANNER_LANDMARKS, edge_blockers
from server.recovery import LANDMARKS
from server.resilience import dependencies


def scanner_observation(**updates):
    data = {
        "feature_id": "west_lift", "available": False, "observed_at": AS_OF,
        "source": "Simulated visitor-confirmed scanner report", "valid_for_seconds": 900,
        "scanner": {"landmark_id": "west_ground", "input": "sample", "kind": "notice"},
    }
    return Observation.model_validate(data | updates)


class ScannerEvidenceTests(TestCase):
    def test_mapping_uses_existing_checkpoints_and_nearby_fixtures(self):
        for landmark, features in SCANNER_LANDMARKS.items():
            self.assertIn(landmark, LANDMARKS)
            for feature in features:
                self.assertIn(feature, FEATURES)
                near_edge = any(feature in edge_blockers(edge) or feature == (edge.get("survey") or {}).get("fixture")
                                for edge in GRAPH[landmark].values())
                self.assertTrue(near_edge or FEATURES[feature]["type"] in {"rest", "proposed_rest"}, (landmark, feature))

    def test_scanner_cannot_claim_availability_or_geometric_clearance(self):
        for fields in ({"available": True}, {"uncertainty_metres": .2}, {"detected_text": "private"}, {"image": "private"}):
            with self.subTest(fields=fields), self.assertRaises(ValidationError):
                scanner_observation(**fields)

    def test_landmark_must_match_the_reported_fixture(self):
        report = scanner_observation(scanner={"landmark_id": "east_ground", "input": "sample", "kind": "notice"})
        with self.assertRaises(HTTPException) as error:
            resolve_simulation(SimulationEvidence(as_of=AS_OF, monitored={"west_lift"}, observations=[report]))
        self.assertEqual(error.exception.status_code, 422)

    def test_report_remains_distinct_from_independent_simulated_inspection(self):
        report = scanner_observation()
        independent = observation("east_lift", source="Simulated independent inspection")
        data = SimulationEvidence(as_of=AS_OF, monitored={"west_lift", "east_lift"}, observations=[report, independent])
        evidence = resolve_simulation(data)
        self.assertEqual(evidence.state("west_lift"), "unavailable")
        self.assertEqual(evidence.state("east_lift"), "verified")
        payload = evidence.payload()["features"]
        self.assertEqual(payload["west_lift"]["observations"][0]["scanner"]["landmark_id"], "west_ground")
        self.assertNotIn("scanner", payload["east_lift"]["observations"][0])
        result = routes(RouteRequest(start="south", previous="entrance", walked=6.1, end="cinema",
                                     profile=PRESETS["wheelchair"], strategy="balanced", evidence=data))
        self.assertEqual(result["accessible"]["nodes"][0], "south")
        self.assertIn("east_lift", dependencies(result["accessible"]))
        self.assertNotIn("west_lift", dependencies(result["accessible"]))

    def test_expired_scanner_breakdown_does_not_confirm_availability(self):
        from datetime import timedelta

        old = observation("west_lift", age=60, validity=3600)
        data = SimulationEvidence(as_of=AS_OF + timedelta(minutes=15), monitored={"west_lift"},
                                  observations=[old, scanner_observation()])
        self.assertEqual(resolve_simulation(data).state("west_lift"), "stale")
