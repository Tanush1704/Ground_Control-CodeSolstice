import unittest
from datetime import UTC, datetime, timedelta

from pydantic import ValidationError

from server.evidence import EvidenceSnapshot, InfrastructureState as State, Observation, resolve_state


NOW = datetime(2026, 12, 18, 12, tzinfo=UTC)


def observe(*, available=True, minutes_ago=0, validity=600, source="mall desk", feature_id="west_lift"):
    return Observation(
        feature_id=feature_id,
        available=available,
        observed_at=NOW - timedelta(minutes=minutes_ago),
        source=source,
        valid_for_seconds=validity,
    )


class InfrastructureEvidenceTest(unittest.TestCase):
    def test_missing_future_and_other_fixture_reports_are_unknown(self):
        reports = [observe(minutes_ago=-1), observe(feature_id="east_lift")]
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW), State.UNKNOWN)

    def test_fresh_availability_is_verified_until_the_expiry_boundary(self):
        reports = [observe(validity=10)]
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW + timedelta(seconds=9)), State.VERIFIED)
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW + timedelta(seconds=10)), State.STALE)

    def test_expired_breakdown_leaves_even_an_older_fresh_confirmation_uncertain(self):
        old_confirmation = observe(minutes_ago=3, source="maintenance")
        breakdown = observe(available=False, minutes_ago=1, validity=120)
        self.assertEqual(resolve_state("west_lift", [breakdown], as_of=NOW), State.UNAVAILABLE)
        expiry = NOW + timedelta(minutes=1)
        self.assertEqual(resolve_state("west_lift", [breakdown], as_of=expiry), State.STALE)
        self.assertEqual(resolve_state("west_lift", [old_confirmation, breakdown], as_of=expiry), State.STALE)

    def test_recheck_skips_expiry_when_another_observation_keeps_the_state(self):
        reports = [observe(validity=10), observe(validity=30, source="maintenance")]
        snapshot = EvidenceSnapshot.from_observations(NOW, {"west_lift"}, reports)
        self.assertEqual(snapshot.features["west_lift"].recheck_at, NOW + timedelta(seconds=30))
        stale = EvidenceSnapshot.from_observations(NOW + timedelta(seconds=30), {"west_lift"}, reports)
        self.assertIsNone(stale.features["west_lift"].recheck_at)

    def test_current_reports_from_different_sources_can_conflict(self):
        reports = [observe(validity=30), observe(available=False, source="maintenance")]
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW), State.CONFLICTING)
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW + timedelta(seconds=30)), State.UNAVAILABLE)

    def test_newer_reports_supersede_the_same_sources_previous_reports(self):
        old_breakdown = observe(available=False, minutes_ago=2)
        confirmation = observe(minutes_ago=1, validity=120)
        self.assertEqual(resolve_state("west_lift", [confirmation, old_breakdown], as_of=NOW), State.VERIFIED)
        self.assertEqual(resolve_state("west_lift", [old_breakdown, confirmation], as_of=NOW + timedelta(minutes=1)), State.STALE)

    def test_later_confirmation_can_clear_an_expired_breakdown(self):
        reports = [observe(available=False, minutes_ago=2, validity=60), observe(source="maintenance")]
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW), State.VERIFIED)

    def test_simultaneous_disagreement_is_independent_of_input_order(self):
        reports = [observe(), observe(available=False)]
        self.assertEqual(resolve_state("west_lift", reports, as_of=NOW), State.CONFLICTING)
        self.assertEqual(resolve_state("west_lift", reversed(reports), as_of=NOW), State.CONFLICTING)

    def test_validates_provenance_time_and_validity(self):
        encoded = observe().model_dump(mode="json")
        for update in (
            {"observed_at": "2026-12-18T12:00:00"}, {"source": " "}, {"feature_id": ""},
            {"valid_for_seconds": 0}, {"valid_for_seconds": -1}, {"valid_for_seconds": float("inf")},
            {"available": "true"},
        ):
            with self.subTest(update=update), self.assertRaises(ValidationError):
                Observation.model_validate(encoded | update)
        equivalent_time = Observation.model_validate(encoded | {"observed_at": "2026-12-18T17:30:00+05:30"})
        self.assertEqual(equivalent_time.observed_at, NOW)
        self.assertIs(equivalent_time.observed_at.tzinfo, UTC)
        with self.assertRaises(ValueError):
            resolve_state("west_lift", [], as_of=NOW.replace(tzinfo=None))
