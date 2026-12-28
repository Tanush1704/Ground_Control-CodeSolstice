from unittest import TestCase

from fastapi import HTTPException

from server.accessibility import PRESETS
from server.checkpoint_benchmark import audit_stranded, run_scenario, SCENARIOS, with_limit
from server.evidence_benchmark import observation, snapshot
from server.main import RecoveryRequest, recovery
from server.personalized import PersonalRouter
from server.recovery import LANDMARKS, RecoveryInput, Reports, recover
from server.resilience import dependencies


class RecoveryTests(TestCase):
    def check(self, reason, *, start="south", end="cinema", previous="entrance", affected=None,
              profile=PRESETS["wheelchair"], walked=0, evidence=None, changes=None, remaining=None, reports=None):
        return recover(RecoveryInput(reason=reason, affected=affected, remaining=remaining or []),
                       profile, start, end, previous, walked, changes or {}, evidence, "shortest", reports or Reports())

    def test_requires_a_catalogued_checkpoint_and_real_approach(self):
        profile = PRESETS["wheelchair"]
        for start, previous in (("west_ground_cabin", None), ("south", "east_ground")):
            with self.assertRaises(HTTPException) as error:
                recovery(RecoveryRequest(start=start, end="cinema", profile=profile, previous=previous, reason="missed"))
            self.assertEqual(error.exception.status_code, 422)
        self.assertIn("south", LANDMARKS)

    def test_unknown_approach_cannot_bypass_turn_clearance(self):
        result = self.check("unexpected", start="west_ground", previous=None, profile=PRESETS["powered"])
        self.assertEqual(result["outcome"], "hold")
        self.assertIn("confirmed approach", result["message"])

    def test_unavailable_lift_uses_verified_compatible_alternative(self):
        outcome = self.check("elevator", affected="west_lift", evidence=snapshot(observation("east_lift")))
        self.assertEqual(outcome["outcome"], "destination")
        self.assertIn("east_lift", dependencies(outcome["routes"]["accessible"]))
        self.assertNotIn("west_lift", dependencies(outcome["routes"]["accessible"]))
        no_verified_lift = self.check("elevator", affected="west_lift", evidence=snapshot(monitored=["east_lift"]))
        self.assertNotEqual(no_verified_lift["outcome"], "destination")

    def test_link_and_directional_turn_reports_survive_replanning(self):
        block = self.check("blocked", affected="transfer_south", end="fashion")
        path = block["routes"]["accessible"]["nodes"]
        self.assertNotIn({"south", "transfer_south"}, [set(edge) for edge in zip(path, path[1:])])
        result = self.check("turn", affected="transfer_south", end="fashion")
        path = result["routes"]["accessible"]["nodes"]
        self.assertNotEqual(path[1], "transfer_south")
        saved = self.check("unexpected", end="fashion", reports=result["reports"])
        self.assertNotEqual(saved["routes"]["accessible"]["nodes"][1], "transfer_south")
        planner = PersonalRouter(PRESETS["wheelchair"], {}, restrictions=result["reports"].restrictions("south", "west_south"))
        self.assertIsNone(planner.turn_decision("west_south", "south", "transfer_south"))
        self.assertEqual(planner.turn_decision("entrance", "south", "transfer_south").code, "reported_turn")

    def test_rest_keeps_spent_endurance_and_rejects_uncertain_seat(self):
        profile = with_limit("elderly", 16)
        result = self.check("rest", profile=profile, walked=12)
        self.assertEqual(result["rest_node"], "west_bench_approach")
        plan = result["routes"]["accessible"]
        self.assertEqual(plan["rests"][-1]["index"], len(plan["legs"]))
        self.assertEqual(self.check("rest", profile=profile, walked=15)["outcome"], "hold")
        self.assertEqual(self.check("rest", profile=profile, walked=12, evidence=snapshot(monitored=["west_bench"]))["outcome"], "hold")

    def test_rest_can_start_at_current_checkpoint(self):
        result = self.check("rest", start="west_bench_approach", previous="south", profile=with_limit("elderly", 16), walked=16)
        self.assertEqual(result["routes"]["accessible"]["rests"][0]["index"], 0)
        self.assertEqual(result["routes"]["accessible"]["distance"], 0)

    def test_reports_that_do_not_affect_route_do_not_reroute(self):
        plan = self.check("missed", start="east_ground", previous="market_hall")["routes"]["accessible"]
        self.assertEqual(self.check("elevator", start="east_ground", previous="market_hall", affected="west_lift",
                                    remaining=plan["nodes"])["outcome"], "keep")

    def test_benchmark_distinguishes_wrong_origin_from_mobility_violations(self):
        assumed, confirmed = run_scenario(SCENARIOS[0])
        self.assertTrue(assumed["wrong_origin"])
        self.assertFalse(assumed["recovered"])
        self.assertTrue(confirmed["recovered"])
        self.assertEqual(confirmed["violations"], 0)

    def test_legacy_stranded_scenarios_keep_original_destination_and_report_rest_separately(self):
        audit = audit_stranded()
        self.assertEqual(len(audit), 6)
        self.assertEqual(sum(row["outcome"] == "rest" for row in audit), 4)
        self.assertFalse(any(row["outcome"] == "destination" for row in audit))
