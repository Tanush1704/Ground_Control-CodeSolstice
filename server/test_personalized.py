import unittest
from unittest.mock import patch

from server.accessibility import PRESETS
from server.mall_graph import GRAPH
from server.personalized import PersonalRouter, turning_angle
from server.routing import analysis, heatmap, route_pair


def manual(**hard):
    base = PRESETS["wheelchair"]
    return base.model_copy(update={"hard": base.hard.model_copy(update=hard)})


def lifts(route):
    return [leg["elevator"] for leg in route["legs"] if leg["elevator"]]


class PersonalizedRoutingTest(unittest.TestCase):
    def test_doorway_and_passage_clearance_are_separate(self):
        router = PersonalRouter(manual(passage=1.6), {})
        reason = router.edge_decision("washroom_hall", "washroom")
        self.assertEqual(reason.code, "door_width")
        self.assertIn("1.55 m door", reason.detail)
        self.assertEqual(router.edge_decision("west_upper", "lounge_hall").code, "passage_width")

    def test_long_equipment_excludes_a_short_cabin(self):
        profile = manual(length=1.42)
        result = route_pair("entrance", "cinema", profile, {})
        self.assertEqual(lifts(result["accessible"]), ["east_lift"])
        self.assertTrue(any(issue["name"] == "West elevator" and issue["code"] == "cabin_size" for issue in result["exclusions"]))

    def test_incoming_and_outgoing_edges_control_turn_feasibility(self):
        router = PersonalRouter(manual(turning=2.5), {})
        self.assertAlmostEqual(turning_angle("south", "west_south", "west_ground"), 90)
        self.assertEqual(router.turn_decision("south", "west_south", "west_ground").code, "turning_clearance")
        self.assertIsNone(router.turn_decision("west_ground", "west_south", "seating"))
        self.assertIsNotNone(router.choose("west_south", "seating", "west_ground"))
        self.assertIsNone(router.choose("west_south", "seating", "south"))
        result = route_pair("entrance", "cinema", manual(turning=1.7), {})
        self.assertEqual(lifts(result["accessible"]), ["east_lift"])

    def test_washroom_ramp_slope_changes_reachability(self):
        strict = manual(slope=5.0)
        result = route_pair("entrance", "washroom", strict, {})
        self.assertIsNone(result["accessible"])
        self.assertIn("No verified route", result["explanation"])
        self.assertTrue(any(issue["code"] == "ramp_gradient" and "6.3%" in issue["detail"] for issue in result["exclusions"]))
        self.assertIsNotNone(route_pair("entrance", "washroom", manual(slope=6.3), {})["accessible"])
        self.assertIn("washroom", analysis("entrance", strict, {})["current"]["inaccessible"])

    def test_unknown_threshold_is_never_a_verified_shortcut(self):
        profile = manual()
        first, second = "transfer_north", "transfer_south"
        router = PersonalRouter(profile, {})
        self.assertEqual(router.edge_decision(first, second).code, "measurement_unknown")
        pair = router.choose(first, second)
        self.assertGreater(len(pair["nodes"]), 2)
        report = heatmap("entrance", profile, {})
        link = next(item for item in report["links"] if {item["from"], item["to"]} == {first, second})
        self.assertEqual(link["status"], "unknown")

    def test_missing_turning_space_keeps_a_manoeuvre_unverified(self):
        from server.mall_graph import NODES

        with patch.dict(NODES["west_south"], {"turnClearance": None}):
            router = PersonalRouter(manual(), {})
            self.assertEqual(router.turn_decision("south", "west_south", "west_ground").code, "measurement_unknown")
            self.assertIsNone(router.turn_decision("west_ground", "west_south", "seating"))

    def test_presets_take_different_paths_and_outages_recalculate(self):
        manual_profile, powered = PRESETS["wheelchair"], PRESETS["powered"]
        self.assertEqual(lifts(route_pair("entrance", "cinema", manual_profile, {})["accessible"]), ["west_lift"])
        self.assertEqual(lifts(route_pair("entrance", "cinema", powered, {})["accessible"]), ["east_lift"])
        failed = route_pair("entrance", "cinema", manual_profile, {"west_lift": False})
        self.assertEqual(lifts(failed["accessible"]), ["east_lift"])
        self.assertIsNone(route_pair("entrance", "cinema", powered, {"east_lift": False})["accessible"])

    def test_failed_elevator_allows_egress_without_new_boarding(self):
        router = PersonalRouter(manual(), {"west_lift": False})
        self.assertIsNone(router.choose("west_ground", "west_ground_cabin"))
        clear = router.choose("west_upper_cabin", "cinema", "west_ground_cabin")
        self.assertEqual(clear["nodes"][:2], ["west_upper_cabin", "west_upper"])
        self.assertNotIn("west_lift", lifts(clear))

    def test_preferences_rerank_two_verified_routes(self):
        base = PRESETS["pedestrian"]
        preferred = base.model_copy(update={
            "preferences": base.preferences.model_copy(update={"avoid_elevators": True}),
        })
        original = route_pair("entrance", "lounge", base, {})
        ranked = route_pair("entrance", "lounge", preferred, {})
        self.assertEqual(lifts(original["accessible"]), ["west_lift"])
        self.assertEqual(lifts(ranked["accessible"]), [])
        self.assertGreater(ranked["accessible"]["distance"], original["accessible"]["distance"])
        self.assertEqual(PersonalRouter(preferred, {}).decisions_on(ranked["accessible"]["nodes"]), [])
        self.assertIn("preferences favoured this path", ranked["explanation"])

    def test_soft_weight_never_creates_an_unverified_transition(self):
        profile = manual(passage=1.21)
        profile.preferences = profile.preferences.model_copy(update={"avoid_elevators": True, "avoid_turns": True})
        router = PersonalRouter(profile, {})
        chosen = router.choose("entrance", "cinema")
        self.assertEqual(lifts(chosen), ["east_lift"])
        self.assertFalse(any(leg["stairs"] for leg in chosen["legs"]))
        self.assertIsNone(PersonalRouter(profile, {"east_lift": False}).choose("entrance", "cinema"))

    def test_threshold_surface_and_door_operation_are_physical_constraints(self):
        self.assertEqual(PersonalRouter(manual(step=.005), {}).edge_decision("cinema_hall", "cinema").code, "step_height")
        self.assertEqual(PersonalRouter(manual(surfaces=["tile"]), {}).edge_decision("washroom_hall", "washroom").code, "surface")
        router = PersonalRouter(manual(doors="automatic_or_open"), {"proposed_ramp": True})
        self.assertEqual(router.edge_decision("lounge_ramp_landing", "lounge").code, "door_operation")

    def test_removing_the_survey_does_not_reuse_legacy_defaults(self):
        key = GRAPH["cinema_hall"]["cinema"]
        with patch.dict(key, {"survey": None}):
            router = PersonalRouter(manual(), {})
            self.assertIsNone(router.choose("entrance", "cinema"))
