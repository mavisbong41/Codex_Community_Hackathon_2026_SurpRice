import unittest
from unittest.mock import patch

import numpy as np

from backend.app import ml, repository
from backend.tests.test_changepoint import series


class ConstantModel:
    def __init__(self, value):
        self.value = value

    def predict(self, features):
        return np.array([self.value])


def artifact(value, unit):
    return {"model": ConstantModel(value), "targetUnit": unit, "version": "test"}


class DegradationIntegrationTests(unittest.TestCase):
    machine = {"name": "Test conveyor", "type": "conveyor"}

    def predict(self, value, unit, history):
        with patch.object(ml, "load_artifact", return_value=artifact(value, unit)):
            return ml.predict(self.machine, history[-90:], history)

    def test_degradation_escalates_healthy_hour_state_and_reports_onset(self):
        history = series(onset=80)
        result = self.predict(260, "simulated_hours", history)
        self.assertEqual(result["degradation"]["level"], "Impaired")
        self.assertEqual(result["state"], "Impaired")
        self.assertEqual(result["changePoint"], history[result["degradation"]["onsetIndex"]]["time"])
        self.assertIn("Sustained", result["reason"])
        self.assertEqual((result["rulValue"], result["rulUnit"]), (260, "hours"))

    def test_stable_sensors_keep_rul_state_and_report_no_change(self):
        result = self.predict(260, "simulated_hours", series())
        self.assertEqual((result["state"], result["changePoint"]), ("Healthy", "None"))
        self.assertEqual(result["degradation"]["status"], "unverified")

    def test_degradation_never_improves_an_impaired_rul_state(self):
        result = self.predict(50, "simulated_hours", series())
        self.assertEqual(result["state"], "Impaired")

    def test_cycle_predictions_stay_uncalibrated_and_unscheduled(self):
        result = self.predict(40, "cycles", series(onset=80))
        self.assertEqual((result["state"], result["healthScore"], result["rulUnit"]), ("Uncalibrated", None, "cycles"))
        self.assertTrue(result["degradation"]["detected"])
        recommendation = repository.maintenance_recommendation(result)
        self.assertEqual((recommendation["priority"], recommendation["canSchedule"]), ("review", False))
        self.assertIn("Sustained", recommendation["summary"])
        self.assertEqual(recommendation["degradationLevel"], "Impaired")

    def test_impaired_degradation_raises_planned_priority_to_due_soon(self):
        prediction = {"rulValue": 250, "rulUnit": "hours", "reason": "ok",
                      "degradation": {"level": "Impaired", "detected": True, "summary": "Sustained rise."}}
        self.assertEqual(repository.maintenance_recommendation(prediction)["priority"], "dueSoon")
        prediction["rulValue"] = 50
        self.assertEqual(repository.maintenance_recommendation(prediction)["priority"], "critical")
        prediction.update(rulValue=250, degradation={"level": "Watch", "detected": True, "summary": "x"})
        self.assertEqual(repository.maintenance_recommendation(prediction)["priority"], "planned")

    def test_stored_degradation_drops_indices_and_legacy_records_decode(self):
        result = self.predict(260, "simulated_hours", series(onset=80))
        stored = repository._prediction_payload(result)
        self.assertNotIn("onsetIndex", stored["degradation"])
        self.assertEqual(stored["degradation"]["level"], "Impaired")
        decoded = repository.decode_prediction(stored)
        self.assertEqual(decoded["degradation"]["onset"], result["changePoint"])
        legacy = {k: v for k, v in stored.items() if k != "degradation"}
        self.assertIsNone(repository.decode_prediction(legacy)["degradation"])

    def test_mixed_unit_aggregate_has_no_degradation(self):
        mixed = repository._least_rul([{"rulUnit": "hours", "rulValue": 1}, {"rulUnit": "cycles", "rulValue": 2}])
        self.assertIsNone(mixed["degradation"])


if __name__ == "__main__":
    unittest.main()
