"""Authentication and authorization over HTTP, with an in-memory Firestore double and stubbed token checks."""

import os
import unittest
from datetime import date
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import auth, bearing_repository, main, repository
from backend.tests.test_maintenance_workflow import FakeFirestore

TOKENS = {
    "anon-token": {"uid": "anon-1", "firebase": {"sign_in_provider": "anonymous"}},
    "viewer-token": {"uid": "u-viewer", "email": "viewer@example.test", "firebase": {"sign_in_provider": "password"}},
    "operator-token": {"uid": "u-op", "email": "operator@example.test", "role": "operator",
                       "firebase": {"sign_in_provider": "password"}},
    "admin-token": {"uid": "u-admin", "email": "admin@example.test", "role": "admin",
                    "firebase": {"sign_in_provider": "password"}},
    "forged-role-token": {"uid": "u-x", "email": "x@example.test", "role": "superuser",
                          "firebase": {"sign_in_provider": "password"}},
}
INGEST_KEY = "k" * 40


def fake_verify(token):
    if token not in TOKENS:
        raise ValueError("signature mismatch: internal detail that must not leak")
    return TOKENS[token]


def bearer(name):
    return {"Authorization": f"Bearer {name}"}


class AuthApiTests(unittest.TestCase):
    def setUp(self):
        self.database = FakeFirestore()
        self.database.collection("machines").document("line1-conveyor").set({
            "line_id": "line1", "type": "conveyor", "name": "Conveyor 1", "status": "normal"})
        self.database.collection("machines/line1-conveyor/predictions").document("p1").set({
            "ts": "2026-11-30T10:00:00+00:00", "rul_value": 80, "rul_unit": "hours", "rul_basis": "synthetic_demo",
            "health_score": 50, "state": "Impaired", "confidence": 84, "change_point": "10:00",
            "reason": "High vibration", "factors_json": "[]", "model_version": "test-model"})
        env = {k: v for k, v in os.environ.items() if k not in ("AUTH_MODE", "INGEST_API_KEY", "FIRESTORE_EMULATOR_HOST")}
        env["INGEST_API_KEY"] = INGEST_KEY
        self.patches = [patch.dict(os.environ, env, clear=True),
                        patch.object(repository, "db", return_value=self.database),
                        patch.object(bearing_repository, "db", return_value=self.database),
                        patch.object(repository, "utc_today", return_value=date(2026, 11, 30)),
                        patch.object(main, "init_firebase"),
                        patch.object(auth, "_verify_id_token", side_effect=fake_verify)]
        for p in self.patches:
            p.start()
        self.client = TestClient(main.app)

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def schedule(self, headers):
        return self.client.post("/api/maintenance/line1-conveyor/schedule", json={"scheduledFor": "2026-12-03"},
                                headers=headers)

    def test_reads_are_public_but_writes_need_sign_in(self):
        self.assertEqual(self.client.get("/api/maintenance/overview").status_code, 200)
        response = self.schedule({})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.headers.get("www-authenticate"), "Bearer")
        self.assertEqual(self.database.collection("maintenance_actions").rows, {})

    def test_guest_and_viewer_are_read_only(self):
        for token in ("anon-token", "viewer-token", "forged-role-token"):
            response = self.schedule(bearer(token))
            self.assertEqual(response.status_code, 403, token)
        self.assertEqual(self.database.collection("maintenance_actions").rows, {})

    def test_invalid_token_is_rejected_without_leaking_the_reason(self):
        response = self.schedule(bearer("tampered"))
        self.assertEqual(response.status_code, 401)
        self.assertNotIn("signature", response.text)

    def test_operator_actions_record_the_actor(self):
        created = self.schedule(bearer("operator-token"))
        self.assertEqual(created.status_code, 200, created.text)
        action = created.json()
        self.assertEqual(action["createdBy"]["label"], "operator@example.test")
        self.assertEqual(action["history"][0]["by"]["role"], "operator")
        done = self.client.post(f"/api/maintenance/actions/{action['id']}/complete", json={"note": "ok"},
                                headers=bearer("operator-token"))
        self.assertEqual(done.json()["history"][-1]["by"]["uid"], "u-op")

    def test_operator_cannot_ingest_or_run_admin_operations(self):
        telemetry = self.client.post("/api/machines/line1-conveyor/telemetry", json={"temp": 40},
                                     headers=bearer("operator-token"))
        self.assertEqual(telemetry.status_code, 403)
        bearing = self.client.post("/api/bearing-assets/b1", json={"condition": 1}, headers=bearer("operator-token"))
        self.assertEqual(bearing.status_code, 403)
        run = self.client.post("/api/predict/run?machineId=line1-conveyor", headers=bearer("operator-token"))
        self.assertEqual(run.status_code, 403)

    def test_ingest_key_only_grants_ingestion(self):
        key = {"X-Ingest-Key": INGEST_KEY}
        self.assertEqual(self.client.post("/api/bearing-assets/b1", json={"condition": 1}, headers=key).status_code, 200)
        self.assertEqual(self.schedule(key).status_code, 403)
        self.assertEqual(self.client.post("/api/bearing-assets/b2", json={"condition": 1},
                                          headers={"X-Ingest-Key": "wrong"}).status_code, 401)

    def test_short_or_missing_ingest_key_disables_key_access(self):
        with patch.dict(os.environ, {"INGEST_API_KEY": "short"}):
            response = self.client.post("/api/bearing-assets/b1", json={"condition": 1}, headers={"X-Ingest-Key": "short"})
        self.assertEqual(response.status_code, 401)

    def test_session_reports_role_and_permissions(self):
        self.assertEqual(self.client.get("/api/session").json()["authenticated"], False)
        guest = self.client.get("/api/session", headers=bearer("anon-token")).json()
        self.assertEqual((guest["role"], guest["permissions"]), ("viewer", []))
        operator = self.client.get("/api/session", headers=bearer("operator-token")).json()
        self.assertIn("maintenance:write", operator["permissions"])
        self.assertNotIn("telemetry:ingest", operator["permissions"])

    def test_local_dev_mode_requires_the_emulator(self):
        with patch.dict(os.environ, {"AUTH_MODE": "local-dev"}):
            with self.assertRaises(RuntimeError):
                auth.auth_mode()
        with patch.dict(os.environ, {"AUTH_MODE": "local-dev", "FIRESTORE_EMULATOR_HOST": "127.0.0.1:8085"}):
            self.assertEqual(self.client.get("/api/session").json()["role"], "admin")
        with patch.dict(os.environ, {"AUTH_MODE": "open"}):
            with self.assertRaises(RuntimeError):
                auth.auth_mode()


if __name__ == "__main__":
    unittest.main()
