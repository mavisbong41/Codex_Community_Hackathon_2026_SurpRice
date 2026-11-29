"""Bearing warning detectors. Inputs are constructed RMS sequences (fixtures), not measured data."""

import unittest

from backend import bearing_warning_eval as ev
from backend.app import bearing_warning as bw


def records(hi_values, h0=0.5, v0=0.4):
    """Records whose horizontal RMS ratio follows ``hi_values`` (vertical stays at baseline)."""
    return [{"sequence": i + 1, "h_rms": h0 * hi, "v_rms": v0} for i, hi in enumerate(hi_values)]


THRESHOLD = {"kind": "threshold", "T": 4.0, "m": 3}


class WarningDetectorTests(unittest.TestCase):
    def test_insufficient_baseline(self):
        state = bw.evaluate_state(records([1.0] * 9), THRESHOLD)
        self.assertEqual((state["status"], state["alarm"]), ("insufficient_data", False))

    def test_sustained_threshold_ignores_isolated_spikes(self):
        series = [1.0] * 20 + [6.0] + [1.0] * 10 + [4.5, 4.6] + [1.0] * 5
        self.assertFalse(bw.evaluate_state(records(series), THRESHOLD)["alarm"])
        series += [4.2, 4.4, 4.8, 5.0]
        state = bw.evaluate_state(records(series), THRESHOLD)
        self.assertEqual((state["alarm"], state["firstAlarmSequence"]), (True, len(series) - 1))
        self.assertEqual(state["baseline"]["hRms"], 0.5)

    def test_alarm_latches_and_persistence_counts_lapses(self):
        series = [1.0] * 15 + [5.0] * 3 + [1.0] * 3 + [5.0] * 4
        state = bw.evaluate_state(records(series), THRESHOLD)
        self.assertTrue(state["alarm"])
        self.assertTrue(state["currentConditionMet"])  # last three recordings are >= 4 again
        self.assertLess(state["persistence"], 1.0)
        self.assertEqual(state["firstAlarmSequence"], 18)

    def test_online_evaluation_equals_single_pass(self):
        """Causality: the first alarm from the full history equals evaluating each prefix in turn."""
        series = [1.0] * 12 + [1.1, 1.3, 1.6, 2.2, 3.0, 4.1, 4.4, 5.0, 6.0, 7.5]
        rows = records(series)
        for config in ev.GRID:
            full = bw.evaluate_state(rows, config)["firstAlarmSequence"]
            online = next((k for k in range(1, len(rows) + 1) if bw.evaluate_state(rows[:k], config)["alarm"]), None)
            self.assertEqual(full, online, config)

    def test_baseline_period_cannot_alarm(self):
        series = [5.0] * 10 + [5.0] * 5
        state = bw.evaluate_state(records(series), {"kind": "threshold", "T": 2.0, "m": 1})
        self.assertFalse(state["alarm"])  # HI is relative to the bearing's own (elevated) start

    def test_rolling_and_cusum_detect_sustained_rise(self):
        series = [1.0] * 20 + [3.5] * 10
        for config in ({"kind": "rolling", "T": 3.0, "w": 5}, {"kind": "cusum", "k": 1.0, "h": 10.0}):
            self.assertTrue(bw.evaluate_state(records(series), config)["alarm"], config)
        with self.assertRaises(ValueError):
            bw.evaluate_state(records(series), {"kind": "mystery"})

    def test_trend_and_description(self):
        self.assertIsNone(bw.trend(records([1.0] * 5)))
        self.assertGreater(bw.trend(records([1.0] * 10 + [1.1, 1.3, 1.6, 2.0])), 0)
        self.assertEqual(bw.describe(THRESHOLD), "HI >= 4.0 for 3 consecutive recordings")


class WarningEvaluationTests(unittest.TestCase):
    def item(self, series):
        return {"records": records(series), "totalRecordings": len(series)}

    def test_scoring_lead_missed_and_premature(self):
        late = ev.score_bearing(self.item([1.0] * 80 + [5.0] * 20), THRESHOLD)
        self.assertEqual((late["missed"], late["premature"], late["firstAlarmMinute"], late["leadMinutes"]), (False, False, 82, 17))
        early = ev.score_bearing(self.item([1.0] * 12 + [5.0] * 88), THRESHOLD)
        self.assertTrue(early["premature"])
        never = ev.score_bearing(self.item([1.0] * 50), THRESHOLD)
        self.assertEqual((never["warned"], never["missed"]), (False, True))
        last_only = ev.score_bearing(self.item([1.0] * 47 + [5.0] * 3), THRESHOLD)
        self.assertEqual((last_only["leadMinutes"], last_only["missed"]), (0, True))

    def test_selection_uses_only_given_bearings_and_interval_bounds(self):
        features = {"a": self.item([1.0] * 80 + [5.0] * 20), "b": self.item([1.0] * 60 + [4.5] * 40)}
        config, summary = ev.select(features, ["a"])
        self.assertEqual(summary["bearings"], 1)
        self.assertIn(config, ev.GRID)
        self.assertEqual(ev.clopper_pearson(0, 15)[0], 0.0)
        low, high = ev.clopper_pearson(1, 15)
        self.assertTrue(0 < low < 1 / 15 < high < 0.4)


if __name__ == "__main__":
    unittest.main()
