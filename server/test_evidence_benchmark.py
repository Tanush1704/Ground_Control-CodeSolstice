import unittest

from server.evidence_benchmark import evidence_benchmark


class EvidenceBenchmarkTest(unittest.TestCase):
    def test_expanded_benchmark_calculates_consistent_outcomes(self):
        results = evidence_benchmark()
        self.assertEqual(len(results["scenarios"]), 17)
        self.assertEqual(len(results["strategies"]), 5)
        self.assertEqual(len(results["runs"]), 85)
        aware = next(row for row in results["strategies"] if row["id"] == "evidence")
        self.assertEqual(aware["uncertain"], 0)
        self.assertEqual(aware["violations"], 0)
        self.assertEqual(aware["unnecessary"], 0)
        self.assertGreater(aware["verified"], 0)
        self.assertTrue(all(row["recovered"] + row["stranded"] == 17 for row in results["strategies"]))
        self.assertTrue(all(row["planning_ms"] >= 0 for row in results["strategies"]))
        self.assertTrue(any(row["uncertain"] for row in results["strategies"] if row["id"] != "evidence"))

    def test_conflicting_corridor_behind_preserves_the_remaining_trip(self):
        results = evidence_benchmark()
        case = next(row for row in results["runs"]
                    if row["strategy"] == "evidence" and row["scenario"] == "Conflicting report behind visitor")
        self.assertTrue(case["recovered"])
        self.assertIsNone(case["replanning_ms"])
        self.assertFalse(case["unnecessary"])
