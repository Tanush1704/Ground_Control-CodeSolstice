import unittest

from server.routing import GRAPH, analysis, filtered_graph, rejection, route, route_pair


class RoutingTest(unittest.TestCase):
    def test_demo_uses_stairs_or_west_elevator_by_mode(self):
        pair = route_pair("entrance", "cinema", "wheelchair", {})
        self.assertTrue(any(leg["stairs"] for leg in pair["conventional"]["legs"]))
        self.assertTrue(any(leg["elevator"] == "west_lift" for leg in pair["accessible"]["legs"]))
        self.assertFalse(any(leg["stairs"] for leg in pair["accessible"]["legs"]))
        self.assertLess(pair["conventional"]["distance"], pair["accessible"]["distance"])

    def test_failed_elevator_redirects_from_visitor_node(self):
        result = route("west_south", "cinema", "wheelchair", {"west_lift": False})
        self.assertEqual(result["nodes"][0], "west_south")
        self.assertEqual(result["nodes"][-1], "cinema")
        self.assertEqual([leg["elevator"] for leg in result["legs"] if leg["elevator"]], ["east_lift"])

    def test_two_elevator_failures_can_disconnect_a_floor(self):
        pair = route_pair("entrance", "cinema", "wheelchair", {"west_lift": False, "east_lift": False})
        self.assertIsNone(pair["accessible"])
        self.assertIsNotNone(pair["conventional"])

    def test_corridor_and_temporary_obstacle_remove_edges(self):
        changes = {"west_corridor": False, "temporary_obstacle": False}
        graph = filtered_graph("wheelchair", changes)
        self.assertFalse(graph.has_edge("west_south", "west_ground"))
        self.assertFalse(graph.has_edge("center_ground", "stair_ground"))
        result = route("entrance", "cinema", "wheelchair", changes)
        self.assertTrue(result)
        self.assertTrue(all(graph.has_edge(leg["from"], leg["to"]) for leg in result["legs"]))

    def test_profile_constraints_exclude_unsafe_edges(self):
        stairs = GRAPH["stair_ground"]["stair_upper"]
        self.assertEqual(rejection(stairs, "wheelchair", {}), "stairs")
        self.assertEqual(rejection(stairs, "elderly", {}), "stairs")
        self.assertIsNone(rejection(stairs, "pedestrian", {}))
        self.assertEqual(rejection(stairs | {"stairs": False, "width": .85}, "wheelchair", {}), "narrow passage")
        self.assertEqual(rejection(stairs | {"stairs": False, "gradient": .12}, "wheelchair", {}), "steep gradient")
        self.assertEqual(rejection(stairs | {"stairs": False, "surface": "loose_gravel"}, "wheelchair", {}), "unsuitable surface")
        self.assertEqual(rejection(stairs | {"stairs": False, "obstacle": True}, None, {}), "closed")
        self.assertEqual(rejection(GRAPH["escalator_ground"]["escalator_upper"], "elderly", {}), "visitor restriction")

    def test_accessible_astar_matches_weighted_shortest_path(self):
        import networkx as nx

        changes = {"west_lift": False}
        graph = filtered_graph("wheelchair", changes)
        expected = nx.dijkstra_path_length(graph, "entrance", "food", weight="distance")
        self.assertAlmostEqual(route("entrance", "food", "wheelchair", changes)["distance"], expected, places=3)

    def test_closing_ramp_and_adding_ramp_change_reachability(self):
        changed = analysis("entrance", "wheelchair", {"washroom_ramp": False, "proposed_ramp": True})
        self.assertIn("lounge", changed["baseline"]["inaccessible"])
        self.assertNotIn("lounge", changed["current"]["inaccessible"])
        self.assertIn("washroom", changed["current"]["inaccessible"])
        self.assertEqual(changed["baseline"]["critical_count"], 1)
        added = analysis("entrance", "wheelchair", {"proposed_ramp": True})
        self.assertEqual(added["current"]["reachable"], added["baseline"]["reachable"] + 1)

    def test_west_elevator_failure_is_measured_even_with_backup(self):
        changed = analysis("entrance", "wheelchair", {"west_lift": False})
        west = next(impact for impact in changed["current"]["impacts"] if impact["id"] == "west_lift")
        self.assertFalse(west["available"])
        self.assertFalse(west["lost"])
        self.assertGreater(west["detours"], 0)
        self.assertGreater(west["average_detour"], 0)
        self.assertGreater(changed["current"]["average_distance"], changed["baseline"]["average_distance"])

    def test_same_node_is_already_reached(self):
        result = route("entrance", "entrance", "wheelchair", {})
        self.assertEqual(result, {"nodes": ["entrance"], "legs": [], "distance": 0})
