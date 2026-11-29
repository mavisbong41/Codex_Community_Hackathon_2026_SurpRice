import unittest

from backend import evaluate_changepoint as batch4
from backend import evaluate_changepoint_v2 as v2


class ChangePointV2EvaluationTests(unittest.TestCase):
    def test_pre_degraded_scenarios_start_before_the_window(self):
        for scenario in ("pre_degraded_ramp", "pre_degraded_step"):
            rows, reference, onset = v2.simulate(scenario, 3)
            self.assertLess(onset, 0)
            self.assertEqual((len(rows), len(reference)), (v2.WINDOW, v2.REFERENCE_MINUTES))
            self.assertLess(reference[-1]["ts"], rows[0]["ts"])

    def test_operating_change_has_no_degradation_but_moves_load(self):
        rows, _, onset = v2.simulate("operating_change", 4)
        self.assertIsNone(onset)
        self.assertGreater(rows[-1]["load"] - rows[0]["load"], 3)

    def test_batch4_vibration_temperature_stream_is_unchanged(self):
        old_rows, old_onset = batch4.simulate("gradual", 1001)
        new_rows, _, new_onset = v2.simulate("gradual", 1001)
        self.assertEqual(old_onset, new_onset)
        self.assertEqual([r["vibration"] for r in old_rows], [r["vibration"] for r in new_rows])

    def test_extended_signal_rule_rejects_added_false_positives(self):
        def table(fp, delay):
            return {s: {"falsePositives": fp if s == "operating_change" else 0,
                        "delayMinutes": {"median": delay if s in v2.DEGRADING else None}} for s in v2.SCENARIOS}
        results = {"window/core": table(0, 12), "window/extended": table(5, 8),
                   "reference/core": table(0, 12), "reference/extended": table(0, 8)}
        rule = v2.decision(results)
        self.assertFalse(rule["window"]["adoptExtended"])
        self.assertTrue(rule["reference"]["adoptExtended"])


if __name__ == "__main__":
    unittest.main()
