"""Bearing module tests. Signals here are generated test fixtures, never presented as measured data."""

import math
import tempfile
import unittest
from pathlib import Path

import numpy as np

from backend.app import bearing
from backend.bearing_train import AgeBaseline, TABLE3, bearing_matrix


def fixture_signal(amplitude=0.3, impulses=0.0, seed=0, n=bearing.SAMPLES_PER_RECORD):
    rng = np.random.default_rng(seed)
    t = np.arange(n) / bearing.SAMPLING_HZ
    signal = amplitude * np.sin(2 * math.pi * 35 * t) + rng.normal(0, amplitude / 3, n)
    if impulses:
        signal[:: 237] += impulses
    return signal


def fixture_history(n, growth_from=None):
    rows = []
    for k in range(1, n + 1):
        scale = 1.0 if growth_from is None or k < growth_from else 1.0 + 0.15 * (k - growth_from)
        m = bearing.Measurement(k, fixture_signal(0.3 * scale, seed=k), fixture_signal(0.25 * scale, seed=1000 + k))
        rows.append(bearing.record_features(m))
    return rows


class ConstantModel:
    def __init__(self, value):
        self.value = value

    def predict(self, x):
        return np.full(len(x), self.value)


class BearingValidationTests(unittest.TestCase):
    def test_valid_measurement_passes(self):
        m = bearing.validate_measurement(3, fixture_signal(), fixture_signal(seed=1), 25_600, "g")
        self.assertEqual((m.sequence, m.elapsed_minutes, m.horizontal.size), (3, 2, bearing.SAMPLES_PER_RECORD))

    def test_incompatible_inputs_are_rejected_not_converted(self):
        good = fixture_signal()
        cases = [
            dict(unit="m/s^2"), dict(sampling_rate_hz=20_000), dict(sequence=0), dict(sequence=True),
            dict(horizontal=good[:1000]), dict(vertical=np.full(bearing.SAMPLES_PER_RECORD, 0.5)),
            dict(horizontal=np.where(np.arange(good.size) == 5, np.nan, good)), dict(horizontal=["a"] * good.size),
        ]
        for override in cases:
            args = {"sequence": 1, "horizontal": good, "vertical": fixture_signal(seed=2), "sampling_rate_hz": 25_600, "unit": "g"}
            args.update(override)
            with self.subTest(override=list(override)):
                with self.assertRaises(bearing.IncompatibleMeasurement):
                    bearing.validate_measurement(**args)

    def test_xjtu_csv_reader_keeps_recorded_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "1.csv"
            path.write_text("Horizontal_vibration_signals,Vertical_vibration_signals\n0.25,-0.5\n-0.125,0.75\n")
            h, v = bearing.read_xjtu_csv(path)
        np.testing.assert_array_equal(h, [0.25, -0.125])
        np.testing.assert_array_equal(v, [-0.5, 0.75])


class BearingFeatureTests(unittest.TestCase):
    def test_features_are_physically_consistent(self):
        sine = np.sin(2 * math.pi * 1000 * np.arange(bearing.SAMPLES_PER_RECORD) / bearing.SAMPLING_HZ)
        feats = bearing._channel_features(sine)
        self.assertAlmostEqual(feats["rms"], 1 / math.sqrt(2), places=3)
        self.assertAlmostEqual(feats["crest"], math.sqrt(2), places=2)
        self.assertAlmostEqual(feats["kurtosis"], 1.5, places=2)
        self.assertAlmostEqual(feats["centroid_hz"], 1000, delta=5)
        self.assertGreater(feats["band_1000_3000"], 0.99)

    def test_impulses_raise_kurtosis_and_crest(self):
        calm = bearing._channel_features(fixture_signal())
        impulsive = bearing._channel_features(fixture_signal(impulses=3.0))
        self.assertGreater(impulsive["kurtosis"], calm["kurtosis"] * 2)
        self.assertGreater(impulsive["crest"], calm["crest"])

    def test_model_vector_needs_baseline_and_uses_only_past(self):
        rows = fixture_history(40, growth_from=25)
        self.assertIsNone(bearing.model_vector(rows[:9]))
        early = bearing.model_vector(rows[:20])
        late = bearing.model_vector(rows)
        self.assertEqual(set(early), set(bearing.MODEL_FEATURES))
        self.assertAlmostEqual(early["h_rms_ratio"], 1.0, delta=0.1)
        self.assertGreater(late["h_rms_ratio"], 2.0)
        self.assertEqual(bearing.model_vector(rows[:20]), early)  # unaffected by later rows existing elsewhere
        self.assertEqual(bearing.model_vector(list(reversed(rows[:20]))), early)

    def test_excluded_recording_leaves_gap_without_shifting_labels(self):
        rows = [row for row in fixture_history(16) if row["sequence"] != 13]
        _, y, minutes = bearing_matrix(rows, total=16)
        self.assertEqual(list(y), [6.0, 5.0, 4.0, 2.0, 1.0, 0.0])
        self.assertEqual(list(minutes), [9, 10, 11, 13, 14, 15])

    def test_bearing_matrix_labels_remaining_minutes(self):
        rows = fixture_history(14)
        x, y, minutes = bearing_matrix(rows)
        self.assertEqual(list(y), [4.0, 3.0, 2.0, 1.0, 0.0])
        self.assertEqual(list(minutes), [9, 10, 11, 12, 13])
        self.assertEqual(x.shape, (5, len(bearing.MODEL_FEATURES)))


class BearingInferenceTests(unittest.TestCase):
    artifact = {"version": "test", "model": ConstantModel(30.0), "features": bearing.MODEL_FEATURES,
                "conditions": [1], "referenceLifeMinutes": {"1": 140.0}}

    def test_statuses_when_inference_is_not_reliable(self):
        rows = fixture_history(12)
        self.assertEqual(bearing.predict(None, rows, 1)["status"], "model_unavailable")
        self.assertEqual(bearing.predict(self.artifact, rows, 3)["status"], "unsupported")
        self.assertEqual(bearing.predict(self.artifact, rows[:5], 1)["status"], "insufficient_data")
        for status in ("insufficient_data", "detector_unavailable"):
            rec = bearing.evidence_recommendation({"status": status, "rule": None})
            # No recommendation can be supported, but a manual, operator-dated inspection is still allowed.
            self.assertEqual((rec["priority"], rec["inspectionRecommended"], rec["canSchedule"]), ("review", False, True))

    def test_prediction_uses_test_minutes_and_is_marked_unreliable(self):
        result = bearing.predict(self.artifact, fixture_history(12), 1)
        self.assertEqual((result["status"], result["rulValue"], result["rulUnit"]), ("ok", 30, "accelerated_test_minutes"))
        self.assertEqual(result["reliability"], "unreliable")
        self.assertIn("never sets an inspection date", result["summary"])

    def test_estimate_basis_is_reported_honestly(self):
        rows = fixture_history(12)
        self.assertEqual(bearing.predict(self.artifact, rows, 1)["estimateBasis"], "vibration_features")
        age = {**self.artifact, "model": AgeBaseline().fit(None, None, [100, 140])}
        result = bearing.predict(age, rows, 1)
        self.assertEqual((result["estimateBasis"], result["estimateKind"], result["rulValue"]),
                         ("age", "statistical_lifetime_baseline", 120 - 11))
        self.assertIn("Statistical lifetime baseline, not a vibration-based prediction", result["summary"])

    def test_recommendation_comes_from_vibration_evidence_only(self):
        warning = bearing.evidence_recommendation({"status": "warning", "rule": "HI >= 4.0 for 3 consecutive recordings",
                                                    "firstAlarmMinute": 134, "currentHi": 4.4})
        self.assertEqual((warning["priority"], warning["inspectionRecommended"], warning["validatedLimit"]), ("dueSoon", True, False))
        self.assertIn("not a validated operating limit", warning["summary"])
        self.assertIn("does not imply a failure date", warning["summary"])
        quiet = bearing.evidence_recommendation({"status": "no_warning", "rule": "r", "currentHi": 1.3})
        self.assertEqual((quiet["priority"], quiet["inspectionRecommended"], quiet["canSchedule"]), ("planned", False, True))
        self.assertNotIn("test-minutes remaining", quiet["summary"])


class TrainingPipelineTests(unittest.TestCase):
    def test_table3_matches_published_lifetimes(self):
        self.assertEqual(len(TABLE3), 15)
        self.assertEqual(sum(v[1] for v in TABLE3.values()), 9216)
        self.assertEqual({c for c, _, _ in TABLE3.values()}, {1, 2, 3})

    def test_saved_model_classes_live_in_an_importable_module(self):
        import pickle
        model = AgeBaseline().fit(None, None, [100, 120])
        self.assertEqual(AgeBaseline.__module__, "backend.app.bearing")
        self.assertIn(b"backend.app.bearing", pickle.dumps(model))

    def test_age_baseline_counts_down_from_median_training_life(self):
        x = np.zeros((3, len(bearing.MODEL_FEATURES)))
        x[:, bearing.MODEL_FEATURES.index("elapsed_minutes")] = [10, 100, 200]
        model = AgeBaseline().fit(x, None, [100, 150, 160])
        np.testing.assert_array_equal(model.predict(x), [140, 50, 0])


if __name__ == "__main__":
    unittest.main()
