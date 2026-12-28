import unittest
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException

from server.accessibility import PRESETS
from server.evidence import EvidenceSnapshot, Observation, SimulationEvidence
from server.main import FallbackRequest, RouteRequest, fallbacks, routes, simulate_evidence
from server.resilience import ResiliencePlanner, Segment, recovery_prefixes
from server.routing import heatmap, route_pair


NOW = datetime(2026, 12, 18, 12, tzinfo=UTC)
PROFILE = PRESETS["wheelchair"]


def report(feature, available=True, *, age=0, validity=3600, source="simulated check"):
    return Observation(feature_id=feature, available=available, source=source,
                       observed_at=NOW - timedelta(seconds=age), valid_for_seconds=validity)


def scenario(monitored, *reports, as_of=NOW):
    return SimulationEvidence(as_of=as_of, monitored=monitored, observations=reports)


def cinema(state, changes=None):
    return route_pair("entrance", "cinema", PROFILE, changes or {}, evidence=EvidenceSnapshot.resolve(state))


class EvidenceRoutingTest(unittest.TestCase):
    def test_stale_west_lift_produces_a_verified_east_detour(self):
        result = cinema(scenario({"west_lift", "east_lift"}, report("west_lift", age=3600), report("east_lift")))
        self.assertEqual(result["accessible"]["evidence"]["features"], {"east_lift": "verified"})
        self.assertEqual(result["uncertain_alternative"]["evidence"]["features"], {"west_lift": "stale"})
        self.assertGreater(result["accessible"]["distance"], result["uncertain_alternative"]["distance"])
        self.assertTrue(any(item.get("evidence_state") == "stale" for item in result["exclusions"]))

    def test_expired_breakdown_needs_a_new_availability_observation(self):
        failed = report("west_lift", False, age=60, validity=120)
        before = cinema(scenario({"west_lift", "east_lift"}, failed), {"west_lift": True})
        expired = cinema(scenario({"west_lift", "east_lift"}, failed, as_of=NOW + timedelta(seconds=60)), {"west_lift": True})
        confirmed = cinema(scenario({"west_lift", "east_lift"}, failed, report("west_lift")))
        self.assertIsNone(before["accessible"])
        self.assertIsNone(expired["accessible"])
        self.assertEqual(expired["uncertain_alternative"]["evidence"]["features"], {"west_lift": "stale"})
        self.assertIn("west_lift", confirmed["accessible"]["evidence"]["features"])

    def test_conflict_never_enters_the_verified_route_or_fallback(self):
        state = scenario({"east_lift"}, report("east_lift"), report("east_lift", False, source="second simulated check"))
        planner = ResiliencePlanner(PROFILE, {}, EvidenceSnapshot.resolve(state))
        _, assessment = planner.recommend("entrance", "cinema", None, 0, "balanced")
        failure = next(item for item in assessment["failures"] if item["id"] == "west_lift")
        self.assertTrue(failure["single_point"])
        self.assertTrue(all(check["recovery_nodes"] is None and "uncertain" in check["reason"] for check in failure["checks"]))

    def test_unknown_corridor_does_not_relax_required_width(self):
        state = EvidenceSnapshot.resolve(scenario({"west_corridor"}))
        base = PROFILE.hard.model_copy(update={"passage": 2.5})
        profile = PROFILE.model_copy(update={"hard": base})
        result = route_pair("west_south", "west_ground", profile, {}, evidence=state)
        self.assertIsNone(result["accessible"])
        self.assertIsNone(result["uncertain_alternative"])

    def test_explicit_closure_wins_over_recent_confirmation(self):
        result = cinema(scenario({"west_lift"}, report("west_lift")), {"west_lift": False})
        self.assertNotIn("west_lift", result["accessible"]["evidence"]["features"])
        self.assertIn("east_upper", result["accessible"]["nodes"])

    def test_uncertain_seating_never_resets_accumulated_walking(self):
        state = EvidenceSnapshot.resolve(scenario({"west_bench"}))
        profile = PRESETS["elderly"]
        profile = profile.model_copy(update={"endurance": profile.endurance.model_copy(update={"max_distance": 16})})
        result = route_pair("entrance", "cafe", profile, {}, evidence=state)
        self.assertIsNone(result["accessible"])
        self.assertIsNone(result["uncertain_alternative"])
        self.assertFalse(heatmap("entrance", profile, {}, evidence=state)["nodes"]["cafe"] == "reachable")

    def test_occupied_lift_clears_to_nearer_landing_after_expiry(self):
        state = EvidenceSnapshot.resolve(scenario({"west_lift"}, report("west_lift", False, age=3600)))
        options = list(recovery_prefixes(Segment("west_ground_cabin", "west_upper_cabin", .7),
                                        PROFILE, {}, 12, state))
        self.assertEqual([(node, walked) for node, _, walked, _ in options], [("west_upper_cabin", 12)])
        self.assertTrue(options[0][3]["exitOnly"])

    def test_api_rechecks_locked_routes_with_new_evidence(self):
        payload = dict(start="entrance", end="cinema", profile=PROFILE, strategy="balanced")
        initial = routes(RouteRequest(**payload))
        route = initial["accessible"]["nodes"]
        self.assertIsNotNone(fallbacks(FallbackRequest(**payload, nodes=route)))
        state = scenario({"west_lift"}, report("west_lift", age=3600))
        self.assertIsNone(fallbacks(FallbackRequest(**payload, nodes=route, evidence=state)))
        self.assertEqual(routes(RouteRequest(**payload, evidence=state))["accessible"]["nodes"][-1], "cinema")

    def test_api_snapshot_uses_fixed_time_and_preserves_original_observation(self):
        seen = report("west_lift", False, age=600, validity=600)
        payload = simulate_evidence(scenario({"west_lift", "east_lift"}, seen))
        self.assertEqual(payload["features"]["west_lift"]["state"], "stale")
        self.assertEqual(payload["features"]["east_lift"]["state"], "unknown")
        self.assertEqual(payload["features"]["west_lift"]["observations"][0]["source"], seen.source)
        self.assertLess(EvidenceSnapshot.resolve(scenario({"east_lift"}, report("east_lift"))).penalty("east_lift"),
                        EvidenceSnapshot.resolve(scenario({"east_lift"}, report("east_lift", age=3000))).penalty("east_lift"))
        with self.assertRaises(HTTPException):
            simulate_evidence(scenario({"missing_fixture"}))

    def test_heatmap_keeps_possible_only_destination_out_of_verified_reachability(self):
        state = EvidenceSnapshot.resolve(scenario({"west_lift", "east_lift"}))
        self.assertEqual(heatmap("entrance", PROFILE, {}, evidence=state)["nodes"]["cinema"], "unknown")
        self.assertIn(heatmap("entrance", PROFILE, {})["nodes"]["cinema"], {"reachable", "limited"})
