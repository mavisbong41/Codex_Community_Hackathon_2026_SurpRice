import copy
import json
import math
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend.app import main, ml, profiles, repository
from backend.app.auth import Actor

TEST_ACTOR = Actor(uid="test-admin", role="admin", label="Test administrator", provider="test")

from backend.tests.test_maintenance_workflow import FakeFirestore


def telemetry(minutes, start, level_from=None, seed_phase=0.0):
    rows = []
    for minute in range(minutes):
        level = max(0.0, (minute - level_from) / 20) if level_from is not None and minute >= level_from else 0.0
        ts = (start + timedelta(minutes=minute)).isoformat(timespec="seconds")
        rows.append({"ts": ts, "temp": 40 + math.sin(minute / 8 + seed_phase) * 0.4 + level * 6,
                     "vibration": 0.6 + 0.03 * math.sin(minute * 1.7) + level * 0.7,
                     "load": 70, "energy": 8, "speed": 1.1, "anomaly": False})
    return rows


class MachineProfileTests(unittest.TestCase):
    def test_registered_profiles_match_previous_constants(self):
        self.assertEqual(profiles.type_codes(), {"husker": 0, "milling": 1, "conveyor": 2, "palletize": 3})
        self.assertEqual(profiles.base_rul_hours(), {"husker": 280, "milling": 300, "conveyor": 240, "palletize": 220})
        self.assertEqual(profiles.profile("palletize")["speedUnit"], "boxes/min")
        self.assertEqual(len(profiles.demo_machines()), 12)
        self.assertEqual(profiles.line_ids(), ("line1", "line2", "line3"))

    def test_unknown_machine_type_fails_closed(self):
        with self.assertRaises(profiles.UnknownMachineType):
            profiles.profile("dryer")
        with self.assertRaises(profiles.UnknownMachineType):
            ml.predict({"name": "Dryer 1", "type": "dryer"}, telemetry(60, datetime(2026, 1, 1, tzinfo=timezone.utc)))

    def test_invalid_profile_files_are_rejected(self):
        base = json.loads(profiles.DEFAULT_PATH.read_text(encoding="utf-8"))
        broken = copy.deepcopy(base)
        broken["types"]["milling"]["modelTypeCode"] = 0
        with self.assertRaisesRegex(ValueError, "unique"):
            profiles.validate(broken)
        broken = copy.deepcopy(base)
        del broken["types"]["husker"]["baseRulHours"]
        with self.assertRaisesRegex(ValueError, "missing"):
            profiles.validate(broken)
        broken = copy.deepcopy(base)
        broken["demoMachines"][0]["type"] = "dryer"
        with self.assertRaisesRegex(ValueError, "unregistered type"):
            profiles.validate(broken)

    def test_alternative_profile_file_can_register_a_new_type(self):
        base = json.loads(profiles.DEFAULT_PATH.read_text(encoding="utf-8"))
        base["types"]["dryer"] = {**base["types"]["husker"], "label": "Grain dryer", "modelTypeCode": 4}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profiles.json"
            path.write_text(json.dumps(base), encoding="utf-8")
            loaded = profiles.load(str(path))
        self.assertEqual(loaded["types"]["dryer"]["modelTypeCode"], 4)


class HealthyReferenceApiTests(unittest.TestCase):
    def setUp(self):
        self.database = FakeFirestore()
        self.start = datetime(2026, 11, 30, 8, 0, tzinfo=timezone.utc)
        self.database.collection("machines").document("line1-conveyor").set({
            "line_id": "line1", "type": "conveyor", "name": "Conveyor 1", "status": "normal"})
        self.patches = [patch.object(repository, "db", return_value=self.database), patch.object(main, "init_firebase")]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def add_rows(self, rows):
        telemetry_collection = self.database.collection("machines/line1-conveyor/telemetry")
        for row in rows:
            telemetry_collection.document(row["ts"]).set(row)

    def iso(self, minute):
        return (self.start + timedelta(minutes=minute)).isoformat(timespec="seconds")

    def test_calibration_stores_reference_and_prediction_uses_it(self):
        self.add_rows(telemetry(170, self.start, level_from=120))
        reference = main.healthy_reference("line1-conveyor", main.ReferenceIn(start=self.iso(0), end=self.iso(59)), actor=TEST_ACTOR)
        self.assertEqual(set(reference["signals"]), {"vibration", "temp"})
        stored = self.database.collection("machines").document("line1-conveyor").get().to_dict()
        self.assertEqual(stored["healthy_reference"]["from"], self.iso(0))
        prediction = repository.latest_prediction("line1-conveyor")
        self.assertEqual(prediction["degradation"]["baselineSource"], "machine_reference")
        self.assertTrue(prediction["degradation"]["detected"])
        self.assertEqual(repository.machine_health("line1-conveyor")["healthyReference"]["source"], "operator_confirmed_window")

    def test_degrading_or_unknown_calibration_is_rejected(self):
        self.add_rows(telemetry(120, self.start, level_from=20))
        with self.assertRaises(HTTPException) as ctx:
            main.healthy_reference("line1-conveyor", main.ReferenceIn(start=self.iso(0), end=self.iso(119)), actor=TEST_ACTOR)
        self.assertEqual(ctx.exception.status_code, 422)
        with self.assertRaises(HTTPException) as ctx:
            main.healthy_reference("missing", main.ReferenceIn(start=self.iso(0), end=self.iso(10)), actor=TEST_ACTOR)
        self.assertEqual(ctx.exception.status_code, 404)
        with self.assertRaises(HTTPException) as ctx:
            main.healthy_reference("line1-conveyor", main.ReferenceIn(start=self.iso(10), end=self.iso(0)), actor=TEST_ACTOR)
        self.assertEqual(ctx.exception.status_code, 422)

    def test_prediction_without_reference_reports_unverified(self):
        self.add_rows(telemetry(90, self.start))
        prediction = repository.compute_prediction("line1-conveyor")
        self.assertEqual(prediction["degradation"]["level"], "Unverified")
        self.assertIsNone(repository.machine_health("line1-conveyor")["healthyReference"])


if __name__ == "__main__":
    unittest.main()
