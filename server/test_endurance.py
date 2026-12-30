import unittest

from server.accessibility import PRESETS, Mobility
from server.mall_graph import FEATURES, MALL
from server.routing import analysis, heatmap, route_pair


def visitor(limit=16, **settings):
    base = PRESETS["elderly"]
    endurance = base.endurance.model_copy(update={"max_distance": limit, **settings})
    return base.model_copy(update={"endurance": endurance})


def rest_ids(route):
    return [rest["feature"] for rest in route["rests"]]


class EnduranceRoutingTest(unittest.TestCase):
    def test_longer_route_fits_only_with_explicit_rest(self):
        pair = route_pair("entrance", "cafe", visitor(), {})
        selected = pair["accessible"]
        self.assertEqual(pair["conventional"]["distance"], 18.6)
        self.assertGreater(selected["distance"], pair["conventional"]["distance"])
        self.assertEqual(rest_ids(selected), ["west_bench"])
        self.assertIn("continuous limit is 16 m", pair["explanation"])
        self.assertEqual(selected["rest_seconds"], 45)
        self.assertEqual(selected["duration_seconds"], 74)
        self.assert_within_limit(selected, 16)

    def test_multiple_rests_and_bench_improvement(self):
        result = route_pair("entrance", "exit", visitor(), {"east_bench": True})["accessible"]
        self.assertEqual(rest_ids(result), ["west_bench", "garden_bench", "east_bench"])
        nodes_by_feature = {rest["feature"]: rest["node"] for rest in MALL["restAreas"]}
        for stop in result["rests"]:
            self.assertEqual(result["nodes"][stop["index"]], nodes_by_feature[stop["feature"]])
        self.assertEqual(result["rest_seconds"], 135)
        self.assert_within_limit(result, 16)
        improvement = analysis("entrance", visitor(), {"east_bench": True})
        self.assertEqual(improvement["baseline"]["reachable"], 3)
        self.assertEqual(improvement["current"]["reachable"], 6)
        self.assertIn("exit", improvement["comparison"]["newly_accessible"])
        baseline = heatmap("entrance", visitor(), {})
        after = heatmap("entrance", visitor(), {"east_bench": True})
        self.assertEqual(baseline["nodes"]["exit"], "unreachable")
        self.assertEqual(after["nodes"]["exit"], "limited")
        self.assertTrue(after["endurance_active"])

    def test_unavailable_bench_does_not_reset_walking(self):
        changes = {"west_bench": False}
        pair = route_pair("entrance", "cafe", visitor(), changes)
        self.assertIsNone(pair["accessible"])
        self.assertIn("cannot keep each walking stretch within 16 m", pair["explanation"])
        self.assertIn("is temporarily unavailable.", [finding["detail"] for finding in pair["exclusions"]])
        # The approach stays a physically traversable area while seating is closed.
        self.assertIsNotNone(route_pair("entrance", "west_bench_approach", visitor(), changes)["accessible"])

    def test_replan_carries_distance_and_can_rest_at_the_current_node(self):
        ready = route_pair("west_bench_approach", "cafe", visitor(), {}, "south", 9.068)
        self.assertEqual(ready["accessible"]["rests"][0]["index"], 0)
        failed = route_pair("west_bench_approach", "cafe", visitor(), {"west_bench": False}, "south", 9.068)
        self.assertIsNone(failed["accessible"])
        fresh = route_pair("west_bench_approach", "cafe", visitor(), {"west_bench": False})
        self.assertEqual(rest_ids(fresh["accessible"]), [])

    def test_unreachable_when_seats_lack_required_support(self):
        supported = visitor(rest_requirement="back_and_arms")
        result = route_pair("entrance", "washroom", supported, {})
        self.assertIsNone(result["accessible"])
        self.assertTrue(any(finding["name"] == FEATURES["garden_bench"]["label"] and "armrests" in finding["detail"]
                            for finding in result["exclusions"]))
        self.assertIsNotNone(route_pair("entrance", "washroom", visitor(), {})["accessible"])

    def test_exact_boundary_unreachable_and_initial_distance(self):
        self.assertIsNotNone(route_pair("entrance", "south", visitor(6.1), {})["accessible"])
        self.assertIsNone(route_pair("entrance", "south", visitor(6.09), {})["accessible"])
        self.assertIsNone(route_pair("entrance", "south", visitor(6.1), {}, walked=.2)["accessible"])
        self.assertIsNone(route_pair("entrance", "cafe", visitor(6.09), {"east_bench": True})["accessible"])

    def test_seating_preference_can_make_a_detour_without_scheduling_rest(self):
        base = PRESETS["pedestrian"]
        preferred = base.model_copy(update={"preferences": base.preferences.model_copy(update={"prefer_seating": True})})
        original = route_pair("entrance", "cafe", base, {})["accessible"]
        result = route_pair("entrance", "cafe", preferred, {})
        self.assertGreater(result["accessible"]["distance"], original["distance"])
        self.assertEqual(rest_ids(result["accessible"]), [])
        self.assertIn("Passes suitable seating", result["explanation"])
        limited = preferred.model_copy(update={"endurance": preferred.endurance.model_copy(update={"max_distance": 5})})
        self.assertIsNone(route_pair("entrance", "cafe", limited, {})["accessible"])

    def test_speed_and_rest_duration_change_eta(self):
        faster = route_pair("entrance", "cafe", visitor(speed=1.5, rest_seconds=20), {})["accessible"]
        original = route_pair("entrance", "cafe", visitor(), {})["accessible"]
        self.assertEqual(original["nodes"], faster["nodes"])
        self.assertEqual(faster["rest_seconds"], 20)
        self.assertEqual(faster["duration_seconds"], 36)

    def test_elevator_travel_neither_counts_as_walking_nor_resets_it(self):
        start, end, previous = "west_ground_cabin", "west_upper", "west_ground"
        base = PRESETS["wheelchair"]
        profile = base.model_copy(update={"endurance": base.endurance.model_copy(update={"max_distance": 2.3})})
        route = route_pair(start, end, profile, {}, previous, 1)["accessible"]
        self.assertEqual(route["legs"][0]["walking_distance"], 0)
        self.assertIsNone(route_pair(start, end, profile, {}, previous, 1.5)["accessible"])

    def test_cinema_diagnostics_and_measured_west_elevator_travel(self):
        base = PRESETS["wheelchair"]
        for limit in (16, 25, 35):
            with self.subTest(limit=limit):
                profile = base.model_copy(update={"endurance": base.endurance.model_copy(update={"max_distance": limit})})
                pair = route_pair("entrance", "cinema", profile, {})
                if limit < 35:
                    self.assertIsNone(pair["accessible"])
                    self.assertIn("34.48 m", pair["exclusions"][0]["detail"])
                    west = next(item for item in pair["exclusions"] if item["name"] == "West concourse bench")
                    self.assertIn("31.348 m", west["detail"])
                    self.assertIn("without another rest", west["detail"])
                else:
                    route = pair["accessible"]
                    self.assertAlmostEqual(route["distance"], 39.08)
                    self.assertAlmostEqual(sum(leg["walking_distance"] for leg in route["legs"]), 34.48)
                    self.assertEqual(route["rests"], [])
                    self.assertEqual(next(leg["distance"] for leg in route["legs"] if leg["elevator"]), MALL["floorHeight"])

    def test_legacy_and_v32_profile_requests_keep_unlimited_walks(self):
        v32 = PRESETS["wheelchair"].model_dump(exclude={"endurance"})
        v32["preferences"].pop("prefer_seating")
        route = route_pair("entrance", "cinema", Mobility.model_validate(v32), {})["accessible"]
        self.assertEqual([leg["elevator"] for leg in route["legs"] if leg["elevator"]], ["west_lift"])
        old = route_pair("entrance", "cinema", "wheelchair", {})["accessible"]
        self.assertEqual(old["nodes"], route["nodes"])

    def assert_within_limit(self, route, limit):
        stretch, stops = 0, {stop["index"] for stop in route["rests"]}
        for index, leg in enumerate(route["legs"]):
            if index in stops:
                stretch = 0
            stretch += leg["walking_distance"]
            self.assertLessEqual(stretch, limit + 1e-9)
