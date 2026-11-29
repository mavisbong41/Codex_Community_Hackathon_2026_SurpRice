import math
import random
import unittest
from datetime import datetime, timedelta, timezone

from backend.app.changepoint import calibrate_healthy_reference, detect_degradation, legacy_detect_change_point, worse_state
from backend.evaluate_changepoint import evaluate, simulate


def series(n=150, onset=None, kind="gradual", seed=7, spikes=(), missing=()):
    rng = random.Random(seed)
    start = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    rows = []
    for i in range(n):
        level = 0.0
        if onset is not None and i >= onset:
            level = 0.6 if kind == "sudden" else (i - onset) / 30
        temp = 40 + math.sin(i / 8) * 0.5 + rng.uniform(-0.45, 0.45) + level * 6.4
        vib = 0.6 + rng.uniform(-0.08, 0.08) + level * 0.72
        if i in spikes:
            vib += 2.5
            temp += 12
        ts = start + timedelta(minutes=i)
        row = {"ts": ts.isoformat(timespec="seconds"), "time": ts.strftime("%H:%M"), "temp": temp, "vibration": vib,
               "anomaly": int(i in spikes)}
        if i in missing:
            row["temp"], row["vibration"] = None, float("nan")
        rows.append(row)
    return rows


class ChangePointTests(unittest.TestCase):
    def test_normal_operation_without_reference_is_unverified_not_healthy(self):
        result = detect_degradation(series())
        self.assertEqual((result["status"], result["level"], result["detected"]), ("unverified", "Unverified", False))
        self.assertEqual((result["onset"], result["baselineSource"]), ("None", "window_start"))
        self.assertIn("cannot be ruled out", result["summary"])

    def test_normal_operation_with_healthy_reference_is_healthy(self):
        reference = calibrate_healthy_reference(series(n=60, seed=99))
        result = detect_degradation(series(), reference=reference)
        self.assertEqual((result["status"], result["level"], result["baselineSource"]), ("stable", "Healthy", "machine_reference"))

    def test_already_degraded_window_is_detected_only_with_reference(self):
        # Degradation began 40 minutes before the window starts: the window baseline is already degraded.
        rows = series(n=190, onset=0)[40:]
        without = detect_degradation(rows)
        self.assertNotEqual(without["level"], "Healthy")
        plateau = [dict(row, temp=row["temp"] + 4.0, vibration=row["vibration"] + 0.45) for row in series(seed=3)]
        self.assertEqual(detect_degradation(plateau)["level"], "Unverified")
        reference = calibrate_healthy_reference(series(n=60, seed=99))
        with_ref = detect_degradation(plateau, reference=reference)
        self.assertTrue(with_ref["detected"])
        self.assertLessEqual(with_ref["alarmIndex"], 10)
        self.assertIn("healthy reference", with_ref["summary"])

    def test_rising_start_without_reference_is_uncertain(self):
        rising = [dict(row, temp=row["temp"] + 0.12 * i, vibration=row["vibration"] + 0.012 * i)
                  for i, row in enumerate(series(n=45, seed=5))]
        result = detect_degradation(rising)
        self.assertIn(result["level"], ("Uncertain", "Watch", "Impaired"))
        self.assertNotEqual(result["level"], "Healthy")

    def test_calibration_rejects_degrading_or_short_windows(self):
        with self.assertRaisesRegex(ValueError, "rises|sustained shift"):
            calibrate_healthy_reference(series(n=120, onset=40))
        with self.assertRaisesRegex(ValueError, "at least 30 valid readings"):
            calibrate_healthy_reference(series(n=20))
        reference = calibrate_healthy_reference(series(n=60))
        self.assertEqual(set(reference["signals"]), {"vibration", "temp"})
        self.assertGreater(reference["signals"]["temp"]["sigma"], 0)

    def test_reference_keeps_spike_protection(self):
        reference = calibrate_healthy_reference(series(n=60, seed=99))
        self.assertFalse(detect_degradation(series(spikes=(5, 6, 60, 61, 120)), reference=reference)["detected"])

    def test_isolated_spikes_do_not_alarm_but_legacy_did(self):
        rows = series(spikes=(60, 61, 95, 130))
        self.assertFalse(detect_degradation(rows)["detected"])
        self.assertIsNotNone(legacy_detect_change_point(rows, 0.0, 0.0))

    def test_gradual_degradation_detected_after_onset_with_bounded_delay(self):
        result = detect_degradation(series(onset=80))
        self.assertTrue(result["detected"])
        self.assertGreaterEqual(result["alarmIndex"], 80)
        self.assertLessEqual(result["alarmIndex"] - 80, 20)
        self.assertLessEqual(abs(result["onsetIndex"] - 80), 8)
        self.assertEqual(result["onset"], series()[result["onsetIndex"]]["time"])
        self.assertIn("since", result["summary"])

    def test_sudden_degradation_detected_quickly(self):
        result = detect_degradation(series(onset=70, kind="sudden"))
        self.assertTrue(result["detected"])
        self.assertLessEqual(result["alarmIndex"] - 70, 12)

    def test_healthy_to_impaired_transition_over_time(self):
        rows = series(onset=60)
        reference = calibrate_healthy_reference(series(n=60, seed=99))
        levels = [detect_degradation(rows[:end], reference=reference)["level"] for end in range(55, 151, 5)]
        self.assertEqual(levels[0], "Healthy")
        self.assertEqual(levels[-1], "Impaired")
        order = {"Healthy": 0, "Watch": 1, "Impaired": 2}
        self.assertEqual([order[level] for level in levels], sorted(order[level] for level in levels))

    def test_missing_readings_add_no_evidence(self):
        gaps = set(range(70, 82)) | set(range(100, 150, 4))
        self.assertFalse(detect_degradation(series(missing=gaps))["detected"])
        degraded = detect_degradation(series(onset=90, missing=gaps))
        self.assertTrue(degraded["detected"])
        self.assertGreater(degraded["missingRatio"], 0)

    def test_insufficient_or_mostly_missing_data_is_not_guessed(self):
        self.assertEqual(detect_degradation(series(n=25))["status"], "insufficient_data")
        self.assertEqual(detect_degradation([])["level"], "Unknown")
        mostly_missing = series(missing=set(range(0, 150, 1)) - set(range(0, 150, 3)))
        self.assertEqual(detect_degradation(mostly_missing)["status"], "insufficient_data")

    def test_labels_fall_back_to_iso_timestamp(self):
        rows = [{k: v for k, v in row.items() if k != "time"} for row in series(onset=80)]
        result = detect_degradation(rows)
        self.assertRegex(result["onset"], r"^\d{2}:\d{2}$")

    def test_worse_state_never_downgrades(self):
        self.assertEqual(worse_state("Healthy", "Impaired"), "Impaired")
        self.assertEqual(worse_state("Impaired", "Watch"), "Impaired")
        self.assertEqual(worse_state("Watch", "Healthy"), "Watch")

    def test_simulator_injects_known_onsets(self):
        rows, onset = simulate("gradual", 1)
        self.assertTrue(50 <= onset <= 100)
        self.assertEqual(simulate("normal", 1)[1], None)
        self.assertEqual(rows, simulate("gradual", 1)[0])

    def test_tuning_split_has_no_false_alarms_or_misses(self):
        results = evaluate("tuning")
        for scenario, stats in results.items():
            robust = stats["robust_cusum_v1"]
            self.assertEqual(robust["falsePositives"], 0, scenario)
            self.assertEqual(robust["falseNegatives"], 0, scenario)


if __name__ == "__main__":
    unittest.main()
