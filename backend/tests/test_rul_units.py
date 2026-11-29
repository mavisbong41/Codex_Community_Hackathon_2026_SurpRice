import unittest
from unittest.mock import patch

import numpy as np

from backend.app import ml


class ConstantModel:
    def __init__(self, value):
        self.value = value

    def predict(self, features):
        return np.array([self.value])


class RulUnitTests(unittest.TestCase):
    def setUp(self):
        self.machine = {"name": "Test machine", "type": "conveyor"}
        self.rows = [{"temp": 40, "vibration": 0.6, "load": 70, "energy": 8}] * 12

    def test_cycles_are_not_clamped_or_classified_using_hour_thresholds(self):
        with patch.object(ml, "load_artifact", return_value={
            "model": ConstantModel(5), "targetUnit": "cycles", "version": "test"
        }):
            result = ml.predict(self.machine, self.rows)
        self.assertEqual((result["rulValue"], result["rulUnit"], result["rulBasis"]),
                         (5, "cycles", "cmapss_fd001"))
        self.assertEqual(result["state"], "Uncalibrated")
        self.assertIsNone(result["healthScore"])
        self.assertIsNone(result["confidence"])
        self.assertNotIn("rulHours", result)
        self.assertIn("No hours estimate", result["reason"])

    def test_synthetic_prediction_is_explicitly_hour_based(self):
        with patch.object(ml, "load_artifact", return_value={
            "model": ConstantModel(80), "targetUnit": "simulated_hours", "version": "test"
        }):
            result = ml.predict(self.machine, self.rows)
        self.assertEqual((result["rulValue"], result["rulUnit"], result["rulBasis"]),
                         (80, "hours", "synthetic_demo"))
        self.assertEqual(result["state"], "Impaired")

    def test_unknown_model_unit_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "targetUnit"):
            ml.artifact_unit({"targetUnit": "days"})

    def test_tracked_dashboard_artifact_declares_synthetic_hours(self):
        artifact = ml.load_artifact()
        self.assertIsNotNone(artifact)
        self.assertEqual(artifact["targetUnit"], "simulated_hours")
        self.assertEqual(ml.MODEL_READINESS["validation"]["unit"], "hours")


if __name__ == "__main__":
    unittest.main()
