import unittest

from server.accessibility import PRESETS
from server.benchmark import SCENARIOS, benchmark
from server.mall_graph import MALL
from server.resilience import ResiliencePlanner, Segment, dependencies, recovery_prefixes
from server.resilient_routes import SegmentRequest, locked_fallbacks, routed


def with_limit(distance, **hard):
    base = PRESETS["wheelchair"]
    return base.model_copy(update={
        "endurance": base.endurance.model_copy(update={"max_distance": distance}),
        "hard": base.hard.model_copy(update=hard),
    })


class ResilienceTest(unittest.TestCase):
    def test_route_dependencies_include_doorway_corridor_and_lift(self):
        plan, report = ResiliencePlanner(PRESETS["wheelchair"], {}).recommend("entrance", "cinema", None, 0, "shortest")
        fixtures = {failure["id"]: failure for failure in report["failures"]}
        self.assertEqual(set(dependencies(plan)), {"main_entry", "west_corridor", "west_lift", "cinema_door"})
        self.assertTrue(fixtures["cinema_door"]["single_point"])
        self.assertFalse(fixtures["west_lift"]["single_point"])
        self.assertTrue(all("east_upper" in point["recovery_nodes"] for point in fixtures["west_lift"]["checks"]))
        self.assertGreater(fixtures["west_lift"]["checks"][-1]["additional_distance"], 0)

    def test_powered_chair_has_no_compatible_west_lift_fallback(self):
        plan, report = ResiliencePlanner(PRESETS["powered"], {}).recommend("entrance", "cinema", None, 0, "resilient")
        lift = next(failure for failure in report["failures"] if failure["id"] == "east_lift")
        self.assertTrue(lift["single_point"])
        self.assertTrue(all(check["recovery_nodes"] is None and check["reason"] for check in lift["checks"]))
        self.assertNotIn("west_upper", plan["nodes"])

    def test_resilient_bench_choice_preserves_a_late_fallback(self):
        demo = MALL["resilienceDemo"]
        engine = ResiliencePlanner(with_limit(demo["maxDistance"]), demo["changes"])
        short, short_report = engine.recommend(demo["start"], demo["end"], None, 0, "shortest")
        robust, report = engine.recommend(demo["start"], demo["end"], None, 0, "resilient")
        self.assertGreater(robust["distance"], short["distance"])
        self.assertLess(report["critical"], short_report["critical"])
        short_bench = next(failure for failure in short_report["failures"] if failure["id"] == "east_bench")
        self.assertIsNotNone(short_bench["checks"][0]["recovery_distance"])
        self.assertIsNone(short_bench["checks"][-1]["recovery_distance"])
        bench = next(failure for failure in report["failures"] if failure["id"] == "garden_bench")
        last = bench["checks"][-1]
        self.assertEqual(last["node"], demo["at"])
        self.assertGreater(last["walking_since_rest"], 17)
        self.assertEqual(last["additional_distance"], 3.1)
        self.assertIn("east_bench", last["recovery_features"])

    def test_ramp_and_required_rest_are_critical_under_the_right_profile(self):
        engine = ResiliencePlanner(with_limit(16), {})
        _, washroom = engine.recommend("entrance", "washroom", None, 0, "resilient")
        fixtures = {failure["id"]: failure for failure in washroom["failures"]}
        self.assertTrue(fixtures["washroom_ramp"]["single_point"])
        self.assertTrue(fixtures["garden_bench"]["single_point"])

    def test_partial_segment_reversal_keeps_accumulated_walking_distance(self):
        position = SegmentRequest(source="south", target="west_south", progress=.2)
        changes = {"west_bench": False}
        allowed = routed(with_limit(15), "south", "entrance", changes, "entrance", 7, "shortest", position)
        self.assertIsNotNone(allowed["accessible"])
        self.assertEqual(allowed["recovery_prefix"]["to"], 0)
        self.assertIn("Reverse", allowed["explanation"])
        self.assertIsNone(routed(with_limit(14), "south", "entrance", changes, "entrance", 7, "shortest", position)["accessible"])
        self.assertIsNone(routed(with_limit(15, turning=2.6), "south", "entrance", changes, "entrance", 7, "shortest", position)["accessible"])

    def test_blocked_narrow_segment_cannot_claim_clearance_behind(self):
        segment = Segment("west_south", "west_ground", .2)
        self.assertEqual(list(recovery_prefixes(segment, with_limit(20, turning=2.6), {"west_corridor": False}, 8)), [])
        prefixes = list(recovery_prefixes(segment, with_limit(20), {"west_corridor": False}, 8))
        self.assertEqual(prefixes[0][0], "west_south")
        self.assertAlmostEqual(prefixes[0][2], 8.8)
        self.assertTrue(prefixes[0][3]["exitOnly"])

    def test_remaining_itinerary_can_be_reassessed_after_entrance_is_behind(self):
        p = PRESETS["wheelchair"]
        engine = ResiliencePlanner(p, {})
        plan, _ = engine.recommend("entrance", "cinema", None, 0, "shortest")
        assessment = locked_fallbacks(p, plan["nodes"][1:], {"main_entry": False}, "entrance", 6.1, {}, "shortest")
        self.assertIsNotNone(assessment)
        self.assertNotIn("main_entry", [finding["id"] for finding in assessment["failures"]])
        self.assertIn("west_lift", [finding["id"] for finding in assessment["failures"]])

    def test_benchmark_reports_actual_repeatable_outcomes(self):
        data = benchmark()
        self.assertEqual(len(data["runs"]), len(SCENARIOS) * 4)
        results = {result["id"]: result for result in data["strategies"]}
        self.assertEqual([row["recovered"] for row in data["strategies"]], [1, 2, 5, 6])
        self.assertEqual(results["resilient"]["violations"], 0)
        self.assertGreater(results["conventional"]["violations"], 0)
        self.assertTrue(all(row["recovered"] + row["stranded"] == len(SCENARIOS) for row in data["strategies"]))
        self.assertTrue(all(row["planning_ms"] >= 0 for row in data["strategies"]))
