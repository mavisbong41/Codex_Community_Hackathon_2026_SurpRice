import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from backend.app import main, repository
from backend.app.auth import Actor

TEST_ACTOR = Actor(uid="test-admin", role="admin", label="Test administrator", provider="test")

from backend import seed


def prediction(value=5, unit="cycles", basis="cmapss_fd001"):
    return {
        "rulValue": value, "rulUnit": unit, "rulBasis": basis,
        "healthScore": None if unit == "cycles" else 50,
        "state": "Uncalibrated" if unit == "cycles" else "Impaired",
        "confidence": None if unit == "cycles" else 85,
        "changePoint": "None", "reason": "test", "topFactors": [],
        "modelVersion": "test", "factorsJson": "[]",
    }


class PersistenceTests(unittest.TestCase):
    def test_cycle_record_round_trips_without_hour_field(self):
        stored = repository._prediction_payload(prediction())
        self.assertEqual((stored["rul_value"], stored["rul_unit"]), (5, "cycles"))
        self.assertNotIn("rul_hours", stored)
        decoded = repository.decode_prediction(stored)
        self.assertEqual((decoded["rulValue"], decoded["rulUnit"]), (5, "cycles"))

    def test_legacy_hour_field_is_read_as_hours_only(self):
        stored = repository._prediction_payload(prediction(80, "hours", "synthetic_demo"))
        stored.pop("rul_value")
        stored.pop("rul_unit")
        stored.pop("rul_basis")
        stored["rul_hours"] = 80
        self.assertEqual(repository.decode_prediction(stored)["rulUnit"], "hours")
        self.assertEqual(repository.decode_prediction(stored)["rulBasis"], "legacy_hours")

    def test_conflicting_cycle_and_hour_fields_are_rejected(self):
        stored = repository._prediction_payload(prediction())
        stored["rul_hours"] = 5
        with self.assertRaisesRegex(ValueError, "conflicting"):
            repository.decode_prediction(stored)

    def test_mixed_units_are_not_ranked_numerically(self):
        mixed = repository._least_rul([
            {**prediction(5), "source": "engine"},
            {**prediction(80, "hours", "synthetic_demo"), "source": "conveyor"},
        ])
        self.assertIsNone(mixed["rulValue"])
        self.assertEqual(mixed["rulUnit"], "mixed")

    def test_machine_health_does_not_invent_score_for_cycles(self):
        machine = {"id": "engine", "name": "Engine", "line_id": "line1", "type": "conveyor"}
        fleet = {"machines": [machine], "byId": {"engine": machine}, "predictions": {"engine": prediction()},
                 "latest": {"engine": {}}}
        health = repository.machine_health("engine", fleet)
        self.assertIsNone(health["healthScore"])
        self.assertEqual(health["status"], "unrated")
        self.assertEqual(health["metrics"], [None] * 7)

    def test_dashboard_refreshes_model_unit_metadata(self):
        with patch.object(repository, "model_status") as status, \
             patch.object(repository, "fleet_snapshot", return_value={}), \
             patch.object(repository, "asset_prediction", return_value=prediction()), \
             patch.object(repository, "asset_health", return_value={}), \
             patch.object(repository, "cached_telemetry", return_value=[]):
            dashboard = repository.dashboard("engine")
        status.assert_called_once()
        self.assertEqual(dashboard["modelReadiness"]["rulUnit"], "cycles")
        self.assertIsNone(dashboard["modelReadiness"]["validation"]["mae"])

    def test_dashboard_hides_metrics_for_legacy_prediction_basis(self):
        legacy = prediction(80, "hours", "legacy_hours")
        with patch.object(repository, "model_status"), \
             patch.object(repository, "fleet_snapshot", return_value={}), \
             patch.object(repository, "asset_prediction", return_value=legacy), \
             patch.object(repository, "asset_health", return_value={}), \
             patch.object(repository, "cached_telemetry", return_value=[]), \
             patch.dict(repository.MODEL_READINESS, {"rulUnit": "hours", "rulBasis": "synthetic_demo"}):
            dashboard = repository.dashboard("engine")
        self.assertIsNone(dashboard["modelReadiness"]["validation"]["mae"])

    def test_cycle_based_maintenance_is_rejected_before_firestore_write(self):
        with patch.object(repository, "get_machine", return_value={"name": "Engine"}), \
             patch.object(repository, "prediction_for_write", return_value=prediction()), \
             patch.object(repository, "db") as database:
            with self.assertRaisesRegex(ValueError, "cannot be converted"):
                repository.schedule_maintenance("engine", {})
            database.assert_not_called()

    def test_hour_based_maintenance_persists_unit_and_priority(self):
        database = MagicMock()
        database.collection.return_value.document.return_value.id = "action-1"
        with patch.object(repository, "get_machine", return_value={"name": "Conveyor"}), \
             patch.object(repository, "prediction_for_write", return_value=prediction(80, "hours", "synthetic_demo")), \
             patch.object(repository, "db", return_value=database), \
             patch.object(repository, "utc_today", return_value=__import__("datetime").date(2026, 11, 30)):
            result = repository.schedule_maintenance("conveyor", {"scheduledFor": "2026-12-01"})
        self.assertEqual((result["priority"], result["rulUnit"], result["rulValue"]),
                         ("critical", "hours", 80))
        stored = database.collection.return_value.document.return_value.set.call_args.args[0]
        self.assertEqual((stored["rul_unit"], stored["rul_basis"]), ("hours", "synthetic_demo"))

    def test_api_returns_422_for_cycle_scheduling(self):
        with patch.object(main, "schedule_maintenance", side_effect=ValueError("cycles cannot be scheduled")):
            with self.assertRaises(HTTPException) as raised:
                main.maintenance_schedule("engine", main.MaintenanceIn(), actor=TEST_ACTOR)
        self.assertEqual(raised.exception.status_code, 422)

    def test_seed_rejects_cycle_model_before_database_write(self):
        with patch.object(seed, "load_artifact", return_value={"targetUnit": "cycles"}), \
             patch.object(seed, "reset_collection") as reset:
            with self.assertRaisesRegex(RuntimeError, "cannot be seeded as hours"):
                seed.main()
            reset.assert_not_called()


if __name__ == "__main__":
    unittest.main()
