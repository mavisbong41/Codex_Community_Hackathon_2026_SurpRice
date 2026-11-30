"""End-to-end checks against a running backend wired to the Firestore and Auth emulators.

Skipped unless SURPRICE_EMULATOR_TESTS=1. Expects:
- backend at SURPRICE_API (default http://127.0.0.1:8000/api) with AUTH_MODE=firebase, the emulators and INGEST_API_KEY;
- emulator users operator@surprice.test / admin@surprice.test (backend/manage_users.py create) whose passwords are in
  OP_PASS / ADMIN_PASS;
- a seeded demo (backend/seed.py).
Writes only to the emulator; every test creates its own records.
"""

import json
import os
import unittest
import urllib.error
import urllib.request
import uuid
from datetime import date, timedelta

API = os.getenv("SURPRICE_API", "http://127.0.0.1:8000/api")
AUTH = "http://{}/identitytoolkit.googleapis.com/v1/accounts:{}?key=demo-local-key"
ENABLED = os.getenv("SURPRICE_EMULATOR_TESTS") == "1"


def call(method, path, body=None, headers=None, raw=None, content_type="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(f"{API}{path}", data=data, method=method,
                                 headers={"Content-Type": content_type, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def id_token(email=None, password=None):
    host = os.getenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    action, payload = ("signInWithPassword", {"email": email, "password": password, "returnSecureToken": True}) \
        if email else ("signUp", {"returnSecureToken": True})  # signUp without email = anonymous guest
    req = urllib.request.Request(AUTH.format(host, action), data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read())["idToken"]


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


@unittest.skipUnless(ENABLED, "set SURPRICE_EMULATOR_TESTS=1 with the emulator stack running")
class EmulatorIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.operator = bearer(id_token("operator@surprice.test", os.environ["OP_PASS"]))
        cls.admin = bearer(id_token("admin@surprice.test", os.environ["ADMIN_PASS"]))
        cls.guest = bearer(id_token())
        cls.ingest = {"X-Ingest-Key": os.environ["INGEST_API_KEY"]}
        cls.today = date.today()

    def day(self, offset):
        return (self.today + timedelta(days=offset)).isoformat()

    def free_machine(self):
        status, overview = call("GET", "/maintenance/overview")
        self.assertEqual(status, 200)
        planned = {a["machineId"] for a in overview["actions"] if a["status"] == "planned"}
        for machine in overview["machines"]:
            if machine["id"] not in planned and machine["recommendation"]["canSchedule"]:
                return machine["id"]
        self.skipTest("every machine already has a planned action")

    def test_readiness_and_sessions(self):
        status, ready = call("GET", "/ready")
        self.assertEqual((status, ready["status"]), (200, "ready"), ready)
        self.assertEqual(call("GET", "/session", headers=self.guest)[1]["role"], "viewer")
        self.assertEqual(call("GET", "/session", headers=self.operator)[1]["role"], "operator")
        self.assertEqual(call("GET", "/session", headers=self.admin)[1]["role"], "admin")

    def test_guest_and_anonymous_requests_cannot_write(self):
        machine = self.free_machine()
        self.assertEqual(call("POST", f"/maintenance/{machine}/schedule", {"scheduledFor": self.day(3)})[0], 401)
        self.assertEqual(call("POST", f"/maintenance/{machine}/schedule", {"scheduledFor": self.day(3)},
                              headers=self.guest)[0], 403)
        self.assertEqual(call("POST", f"/maintenance/{machine}/schedule", {"scheduledFor": self.day(3)},
                              headers={"Authorization": "Bearer forged.token.value"})[0], 401)

    def test_operator_maintenance_lifecycle_persists_with_actor(self):
        machine = self.free_machine()
        status, past = call("POST", f"/maintenance/{machine}/schedule", {"scheduledFor": self.day(-1)}, headers=self.operator)
        self.assertEqual(status, 422, past)
        status, action = call("POST", f"/maintenance/{machine}/schedule", {"scheduledFor": self.day(3)}, headers=self.operator)
        self.assertEqual(status, 200, action)
        self.assertEqual(action["createdBy"]["label"], "operator@surprice.test")
        self.assertEqual(call("POST", f"/maintenance/{machine}/schedule", {"scheduledFor": self.day(4)},
                              headers=self.operator)[0], 409)
        status, moved = call("PATCH", f"/maintenance/actions/{action['id']}/reschedule", {"scheduledFor": self.day(5)},
                             headers=self.operator)
        self.assertEqual((status, moved["scheduledFor"]), (200, self.day(5)))
        status, done = call("POST", f"/maintenance/actions/{action['id']}/complete", {"note": "integration"},
                            headers=self.operator)
        self.assertEqual(done["status"], "completed")
        self.assertEqual(call("POST", f"/maintenance/actions/{action['id']}/complete", {"note": "again"},
                              headers=self.operator)[0], 422)
        stored = next(a for a in call("GET", "/maintenance/overview")[1]["actions"] if a["id"] == action["id"])
        self.assertEqual([e["type"] for e in stored["history"]], ["scheduled", "rescheduled", "completed"])
        self.assertEqual(stored["history"][-1]["by"]["uid"], done["history"][-1]["by"]["uid"])

    def test_telemetry_ingestion_runs_model_inference(self):
        machine = self.free_machine()
        self.assertEqual(call("POST", f"/machines/{machine}/telemetry", {"temp": 45}, headers=self.operator)[0], 403)
        status, result = call("POST", f"/machines/{machine}/telemetry",
                              {"temp": 45.0, "vibration": 0.9, "load": 70, "energy": 9, "speed": 1.2}, headers=self.ingest)
        self.assertEqual(status, 200, result)
        self.assertEqual(result["prediction"]["rulUnit"], "hours")
        self.assertNotIn("fallback", result["prediction"]["modelVersion"])
        self.assertEqual(call("GET", f"/machines/{machine}/prediction")[1]["modelVersion"], result["prediction"]["modelVersion"])

    def test_bearing_ingestion_is_chronological_and_key_protected(self):
        asset = f"it-{uuid.uuid4().hex[:8]}"
        self.assertEqual(call("POST", f"/bearing-assets/{asset}", {"condition": 1}, headers=self.operator)[0], 403)
        self.assertEqual(call("POST", f"/bearing-assets/{asset}", {"condition": 1}, headers=self.ingest)[0], 200)
        csv = b"Horizontal_vibration_signals,Vertical_vibration_signals\n" + b"0.1,-0.1\n0.2,-0.2\n" * 16384
        status, skipped = call("POST", f"/bearing-assets/{asset}/measurements/csv?sequence=2&samplingRateHz=25600&unit=g",
                               raw=csv, headers=self.ingest, content_type="text/csv")
        self.assertEqual(status, 422, skipped)  # a future recording cannot be ingested before recording 1
        status, first = call("POST", f"/bearing-assets/{asset}/measurements/csv?sequence=1&samplingRateHz=25600&unit=g",
                             raw=csv, headers=self.ingest, content_type="text/csv")
        self.assertEqual(status, 200, first)
        self.assertEqual(call("GET", f"/bearing-assets/{asset}")[1]["records"], 1)


if __name__ == "__main__":
    unittest.main()
