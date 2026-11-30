"""Full API workflow against an isolated in-memory Firestore substitute."""

from functools import partial
import copy
import unittest
from datetime import date
from unittest.mock import patch

from fastapi import HTTPException
from google.cloud.firestore_v1 import ArrayUnion

from backend.app import main, repository
from backend.app.auth import Actor

TEST_ACTOR = Actor(uid="test-admin", role="admin", label="Test administrator", provider="test")



class Snapshot:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = copy.deepcopy(data)
        self.exists = data is not None

    def to_dict(self):
        return copy.deepcopy(self._data)


class Document:
    def __init__(self, collection, doc_id):
        self._collection = collection
        self.id = doc_id

    def get(self, **_kwargs):
        return Snapshot(self.id, self._collection.rows.get(self.id))

    def set(self, data, **_kwargs):
        self._collection.rows[self.id] = copy.deepcopy(data)

    def update(self, changes, **_kwargs):
        row = self._collection.rows[self.id]
        for key, value in changes.items():
            if isinstance(value, ArrayUnion):
                row.setdefault(key, []).extend(copy.deepcopy(value.values))
            else:
                row[key] = value

    def collection(self, name):
        return self._collection.database.collection(f"{self._collection.name}/{self.id}/{name}")


class Collection:
    def __init__(self, database, name):
        self.database, self.name, self.rows = database, name, {}
        self._sort_key = None
        self._reverse = False
        self._limit = None

    def document(self, doc_id=None):
        if doc_id is None:
            self.database.counter += 1
            doc_id = f"action-{self.database.counter}"
        return Document(self, doc_id)

    def order_by(self, key, direction=None):
        self._sort_key = key
        self._reverse = direction is not None
        return self

    def limit(self, count):
        self._limit = count
        return self

    def where(self, key=None, op=None, value=None, *, filter=None):
        if filter is not None:
            key, op, value = filter.field_path, filter.op_string, filter.value
        self.__dict__.setdefault("_filters", []).append((key, op, value))
        return self

    def stream(self, **_kwargs):
        entries = list(self.rows.items())
        checks = {">=": lambda a, b: a >= b, "<=": lambda a, b: a <= b, "==": lambda a, b: a == b}
        for key, op, value in self.__dict__.pop("_filters", []):
            entries = [item for item in entries if key in item[1] and checks[op](item[1][key], value)]
        if self._sort_key:
            entries.sort(key=lambda item: item[1].get(self._sort_key, ""), reverse=self._reverse)
        if self._limit is not None:
            entries = entries[:self._limit]
        # Real Firestore queries are immutable: reset so one query's order and limit never leak into the next.
        self._sort_key, self._reverse, self._limit = None, False, None
        return [Snapshot(key, value) for key, value in entries]


class FakeFirestore:
    def __init__(self):
        self.collections = {}
        self.counter = 0

    def collection(self, name):
        return self.collections.setdefault(name, Collection(self, name))


TODAY = date(2026, 11, 30)


class MaintenanceWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.database = FakeFirestore()
        self.database.collection("machines").document("line1-conveyor").set({
            "line_id": "line1", "type": "conveyor", "name": "Conveyor 1", "status": "normal",
        })
        self.database.collection("machines/line1-conveyor/telemetry").document("t1").set({
            "ts": "2026-11-30T10:00:00+00:00", "temp": 42, "vibration": 0.8,
            "load": 70, "speed": 1.2, "energy": 8, "anomaly": False,
        })
        self.database.collection("machines/line1-conveyor/predictions").document("p1").set({
            "ts": "2026-11-30T10:00:00+00:00", "rul_value": 80,
            "rul_unit": "hours", "rul_basis": "synthetic_demo", "health_score": 50,
            "state": "Impaired", "confidence": 84, "change_point": "10:00",
            "reason": "High vibration", "factors_json": "[]", "model_version": "test-model",
        })
        self.db_patch = patch.object(repository, "db", return_value=self.database)
        self.firebase_patch = patch.object(main, "init_firebase")
        self.today_patch = patch.object(repository, "utc_today", return_value=TODAY)
        self.db_patch.start()
        self.firebase_patch.start()
        self.today_patch.start()

    def tearDown(self):
        self.today_patch.stop()
        self.firebase_patch.stop()
        self.db_patch.stop()

    def test_prediction_to_schedule_reschedule_complete_and_history(self):
        initial = main.maintenance_snapshot()
        self.assertEqual(initial["actions"], [])
        machine = initial["machines"][0]
        self.assertEqual(machine["recommendation"]["priority"], "critical")
        self.assertTrue(machine["recommendation"]["canSchedule"])

        action = main.maintenance_schedule("line1-conveyor", main.MaintenanceIn(
            scheduledFor="2026-12-03", action="Inspect conveyor bearing",
        ), actor=TEST_ACTOR)
        self.assertEqual((action["rulValue"], action["rulUnit"], action["status"]), (80, "hours", "planned"))
        self.assertEqual([event["type"] for event in action["history"]], ["scheduled"])

        changed = main.reschedule_action(action["id"], main.RescheduleIn(scheduledFor="2026-12-05"), actor=TEST_ACTOR)
        self.assertEqual(changed["scheduledFor"], "2026-12-05")
        self.assertEqual(changed["history"][-1]["from"], "2026-12-03")

        completed = main.complete_action(action["id"], main.CompleteIn(note="Bearing replaced"), actor=TEST_ACTOR)
        self.assertEqual(completed["status"], "completed")
        self.assertEqual([event["type"] for event in completed["history"]],
                         ["scheduled", "rescheduled", "completed"])
        self.assertEqual(completed["history"][-1]["note"], "Bearing replaced")

        after = main.maintenance_snapshot()
        self.assertEqual(after["actions"][0]["status"], "completed")
        with self.assertRaises(HTTPException) as raised:
            main.reschedule_action(action["id"], main.RescheduleIn(scheduledFor="2026-12-06"), actor=TEST_ACTOR)
        self.assertEqual(raised.exception.status_code, 422)

    def test_cycle_prediction_recommends_review_and_cannot_schedule(self):
        prediction = self.database.collection("machines/line1-conveyor/predictions").rows["p1"]
        prediction.update({"rul_value": 5, "rul_unit": "cycles", "rul_basis": "cmapss_fd001",
                           "health_score": None, "state": "Uncalibrated", "confidence": None})
        machine = main.maintenance_snapshot()["machines"][0]
        self.assertEqual(machine["recommendation"]["priority"], "review")
        self.assertFalse(machine["recommendation"]["canSchedule"])
        self.assertIn("cycles", machine["recommendation"]["summary"])
        with self.assertRaises(HTTPException) as rejected:
            main.maintenance_schedule("line1-conveyor", main.MaintenanceIn(scheduledFor="2026-12-03"), actor=TEST_ACTOR)
        self.assertEqual(rejected.exception.status_code, 422)
        self.assertEqual(self.database.collection("maintenance_actions").rows, {})

    def test_invalid_reschedule_date_and_unknown_action(self):
        with self.assertRaises(HTTPException) as missing:
            main.reschedule_action("missing", main.RescheduleIn(scheduledFor="2026-12-03"), actor=TEST_ACTOR)
        self.assertEqual(missing.exception.status_code, 404)
        scheduled = main.maintenance_schedule("line1-conveyor", main.MaintenanceIn(scheduledFor="2026-12-03"), actor=TEST_ACTOR)
        with self.assertRaises(HTTPException) as invalid:
            main.reschedule_action(scheduled["id"], main.RescheduleIn(scheduledFor="2026-13-99"), actor=TEST_ACTOR)
        self.assertEqual(invalid.exception.status_code, 422)

    def expect(self, status, fn, *args):
        with self.assertRaises(HTTPException) as raised:
            fn(*args)
        self.assertEqual(raised.exception.status_code, status)
        return raised.exception.detail

    def test_past_and_far_future_dates_are_rejected_by_the_backend(self):
        self.assertIn("in the past", self.expect(422, partial(main.maintenance_schedule, actor=TEST_ACTOR), "line1-conveyor",
                                                 main.MaintenanceIn(scheduledFor="2026-11-29")))
        self.expect(422, partial(main.maintenance_schedule, actor=TEST_ACTOR), "line1-conveyor", main.MaintenanceIn(scheduledFor="2029-01-01"))
        self.assertEqual(self.database.collection("maintenance_actions").rows, {})
        today = main.maintenance_schedule("line1-conveyor", main.MaintenanceIn(scheduledFor="2026-11-30"), actor=TEST_ACTOR)
        self.assertIn("in the past", self.expect(422, partial(main.reschedule_action, actor=TEST_ACTOR), today["id"],
                                                 main.RescheduleIn(scheduledFor="2026-11-01")))

    def test_only_one_active_action_per_machine_and_no_repeated_completion(self):
        first = main.maintenance_schedule("line1-conveyor", main.MaintenanceIn(scheduledFor="2026-12-03"), actor=TEST_ACTOR)
        self.assertIn("already has planned maintenance",
                      self.expect(409, partial(main.maintenance_schedule, actor=TEST_ACTOR), "line1-conveyor", main.MaintenanceIn(scheduledFor="2026-12-04")))
        self.assertEqual(len(self.database.collection("maintenance_actions").rows), 1)
        main.complete_action(first["id"], main.CompleteIn(note="done"), actor=TEST_ACTOR)
        self.assertIn("Only planned", self.expect(422, partial(main.complete_action, actor=TEST_ACTOR), first["id"], main.CompleteIn(note="again")))
        stored = self.database.collection("maintenance_actions").rows[first["id"]]
        self.assertEqual([e["type"] for e in stored["history"]], ["scheduled", "completed"])
        # Once completed, a new plan may be created.
        second = main.maintenance_schedule("line1-conveyor", main.MaintenanceIn(scheduledFor="2026-12-10"), actor=TEST_ACTOR)
        self.assertEqual(second["status"], "planned")

    def test_missing_model_refuses_prediction_instead_of_inventing_one(self):
        from backend.app import ml
        self.database.collection("machines/line1-conveyor/predictions").rows.clear()
        with patch.object(ml, "load_artifact", return_value=None):
            with self.assertRaises(ml.ModelUnavailable):
                repository.compute_prediction("line1-conveyor")
            with self.assertRaises(ml.ModelUnavailable):
                main.create_telemetry("line1-conveyor", main.TelemetryIn(temp=40, vibration=0.5), actor=TEST_ACTOR)
        self.assertEqual(len(self.database.collection("machines/line1-conveyor/telemetry").rows), 1)
        self.assertEqual(self.database.collection("machines/line1-conveyor/predictions").rows, {})

    def test_text_fields_have_length_limits(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            main.CompleteIn(note="x" * 501)
        with self.assertRaises(ValidationError):
            main.MaintenanceIn(scheduledFor="2026-12-03", action="x" * 201)

    def test_legacy_action_without_rul_metadata_is_read_without_inventing_units(self):
        self.database.collection("maintenance_actions").document("old").set({
            "machine_id": "line1-conveyor", "scheduled_for": "2026-12-03",
            "priority": "planned", "action": "Old inspection", "status": "planned",
            "created_at": "2026-11-30T10:00:00+00:00",
        })
        action = main.maintenance_snapshot()["actions"][0]
        self.assertIsNone(action["rulValue"])
        self.assertEqual(action["rulUnit"], "unknown")
        self.assertEqual(action["rulBasis"], "legacy_action")


if __name__ == "__main__":
    unittest.main()
