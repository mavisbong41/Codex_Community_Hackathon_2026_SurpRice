"""Permission and maintenance checks against a deployed SurpRice API, without passwords.

    py backend/verify_deployment.py --api https://<service>.onrender.com/api --web-api-key <Firebase web apiKey>

Needs GOOGLE_APPLICATION_CREDENTIALS (service-account JSON, kept outside the repository) and FIREBASE_PROJECT_ID.
It mints tokens for unique temporary operator, viewer, and admin identities plus two anonymous guests.
Only identities and sandbox records confirmed as created by this run are deleted afterward.

It verifies the completed shared maintenance action left by the earlier deploy-verifier run without
creating another shared plan. It creates one private guest sandbox plan, then removes that record.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from firebase_admin import auth, firestore  # noqa: E402

from backend.app.firebase_db import init_firebase  # noqa: E402

IDENTITY = "https://identitytoolkit.googleapis.com/v1/accounts:{}?key={}"


def http(method: str, url: str, body=None, headers=None) -> tuple[int, dict]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=120) as response:
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


class Checks:
    def __init__(self):
        self.results: list[tuple[bool, str]] = []

    def check(self, ok: bool, label: str) -> bool:
        self.results.append((ok, label))
        print(("PASS " if ok else "FAIL ") + label, flush=True)
        return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", required=True)
    parser.add_argument("--web-api-key", default=os.getenv("SURPRICE_WEB_API_KEY"))
    args = parser.parse_args()
    if not args.web_api_key:
        parser.error("set SURPRICE_WEB_API_KEY or pass --web-api-key")
    api, key = args.api.rstrip("/"), args.web_api_key
    init_firebase()
    c = Checks()
    created_uids: list[str] = []
    sandbox_records: list[tuple[str, str]] = []
    run_id = uuid.uuid4().hex[:12]

    def token_for_custom(uid: str, claims: dict) -> str:
        custom = auth.create_custom_token(uid, claims).decode()
        status, body = http("POST", IDENTITY.format("signInWithCustomToken", key), {"token": custom, "returnSecureToken": True})
        if status != 200:
            raise RuntimeError(f"custom token exchange failed: HTTP {status}")
        created_uids.append(uid)
        if auth.verify_id_token(body["idToken"], clock_skew_seconds=30).get("uid") != uid:
            raise RuntimeError("custom token exchange returned a different identity")
        return body["idToken"]

    def anonymous_token() -> str:
        status, body = http("POST", IDENTITY.format("signUp", key), {"returnSecureToken": True})
        if status != 200:
            raise RuntimeError(f"anonymous sign-in failed: HTTP {status}")
        uid = auth.verify_id_token(body["idToken"], clock_skew_seconds=30)["uid"]
        created_uids.append(uid)
        return body["idToken"], uid

    def bearer(token: str) -> dict:
        return {"Authorization": f"Bearer {token}"}

    try:
        operator = bearer(token_for_custom(f"batch6b-operator-{run_id}", {"role": "operator"}))
        viewer = bearer(token_for_custom(f"batch6b-viewer-{run_id}", {}))
        admin = bearer(token_for_custom(f"batch6b-admin-{run_id}", {"role": "admin"}))
        guest_a_token, guest_a_uid = anonymous_token()
        guest_b_token, _guest_b_uid = anonymous_token()
        guest_a, guest_b = bearer(guest_a_token), bearer(guest_b_token)

        status, ready = http("GET", f"{api}/ready")
        c.check(status == 200 and ready.get("status") == "ready", f"readiness: {ready.get('checks')}")
        c.check(http("GET", f"{api}/session", headers=operator)[1].get("role") == "operator", "verifier token has the operator role")
        c.check(http("GET", f"{api}/session", headers=viewer)[1].get("role") == "viewer", "viewer token remains read-only")
        c.check(http("GET", f"{api}/session", headers=admin)[1].get("role") == "admin", "admin token has administrator role")
        c.check(http("GET", f"{api}/session", headers=guest_a)[1].get("role") == "guest", "anonymous sign-in maps to guest")

        status, overview = http("GET", f"{api}/maintenance/overview", headers=operator)
        planned = {a["machineId"] for a in overview["actions"] if a["status"] == "planned" and not a.get("sandbox")}
        machine = next(m["id"] for m in overview["machines"] if m["id"] not in planned and m["recommendation"]["canSchedule"])
        today = date.today()
        day = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731

        c.check(http("POST", f"{api}/maintenance/{machine}/schedule", {"scheduledFor": day(3)})[0] == 401, "unauthenticated write rejected (401)")
        c.check(http("POST", f"{api}/maintenance/{machine}/schedule", {"scheduledFor": day(3)},
                     headers={"Authorization": "Bearer forged.token.value"})[0] == 401, "forged token rejected (401)")
        c.check(http("POST", f"{api}/maintenance/{machine}/schedule", {"scheduledFor": day(3)}, headers=viewer)[0] == 403,
                "viewer cannot schedule maintenance (403)")
        c.check(http("POST", f"{api}/predict/run?machineId=nonexistent", {}, headers=operator)[0] == 403,
                "operator cannot run administrator-only prediction (403)")
        c.check(http("POST", f"{api}/predict/run?machineId=nonexistent", {}, headers=admin)[0] == 404,
                "administrator reaches prediction handler; unknown machine rejected (404)")
        c.check(http("POST", f"{api}/machines/{machine}/telemetry", {"temp": 40}, headers=operator)[0] == 403,
                "operator cannot ingest telemetry (403)")
        c.check(http("POST", f"{api}/maintenance/{machine}/schedule", {"scheduledFor": day(-1)}, headers=operator)[0] == 422,
                "past date rejected (422)")

        prior = [a for a in overview["actions"] if a.get("createdBy", {}).get("uid") == "deploy-verifier"
                 and a.get("status") == "completed"]
        c.check(any([e.get("type") for e in a.get("history", [])] == ["scheduled", "rescheduled", "completed"]
                    and a["history"][-1].get("note") == "Deployment verification (automated)" for a in prior),
                "prior operator schedule, reschedule and completion persisted in shared history")
        if prior:
            c.check(http("POST", f"{api}/maintenance/actions/{prior[0]['id']}/complete", {}, headers=guest_a)[0] == 403,
                    "guest cannot complete a shared plan (403)")

        status, sandboxed = http("POST", f"{api}/maintenance/{machine}/schedule", {"scheduledFor": day(2)}, headers=guest_a)
        c.check(status == 200 and sandboxed.get("sandbox"), "guest plan stored in private sandbox")
        if status == 200 and sandboxed.get("sandbox") and sandboxed.get("createdBy", {}).get("uid") == guest_a_uid:
            sandbox_records.append((sandboxed["id"], guest_a_uid))
        visible = lambda headers: [a["id"] for a in http("GET", f"{api}/maintenance/overview", headers=headers)[1]["actions"]]  # noqa: E731
        c.check(sandboxed["id"] in visible(guest_a), "guest sees own sandbox plan")
        c.check(sandboxed["id"] not in visible(guest_b) and sandboxed["id"] not in visible({})
                and sandboxed["id"] not in visible(operator), "sandbox plan invisible to others")
        c.check(http("POST", f"{api}/maintenance/actions/{sandboxed['id']}/complete", {}, headers=guest_b)[0] == 404,
                "another guest cannot touch it (404)")
        status, moved = http("PATCH", f"{api}/maintenance/actions/{sandboxed['id']}/reschedule",
                             {"scheduledFor": day(4)}, headers=guest_a)
        c.check(status == 200 and moved.get("scheduledFor") == day(4), "guest rescheduled own sandbox plan")
        status, done = http("POST", f"{api}/maintenance/actions/{sandboxed['id']}/complete",
                            {"note": "Batch 6B isolated verification"}, headers=guest_a)
        c.check(status == 200 and done.get("status") == "completed", "guest completed own sandbox plan")
        own = next(a for a in http("GET", f"{api}/maintenance/overview", headers=guest_a)[1]["actions"]
                   if a["id"] == sandboxed["id"])
        c.check([e["type"] for e in own["history"]] == ["scheduled", "rescheduled", "completed"],
                "sandbox schedule, reschedule and completion persisted")
        c.check(sandboxed["id"] not in visible({}) and sandboxed["id"] not in visible(operator),
                "completed sandbox history stays private")

        status, sim = http("GET", f"{api}/demo/simulation")
        c.check(status == 200 and sim.get("synthetic") is True, f"simulation status: {sim.get('runsRemainingToday')} runs left")
        status, dash = http("GET", f"{api}/dashboard/{machine}")
        c.check(status == 200 and dash["prediction"]["rulUnit"] == "hours" and "fallback" not in dash["prediction"]["modelVersion"],
                f"dashboard prediction from {dash['prediction']['modelVersion']}")
    finally:
        for action_id, owner_uid in sandbox_records:
            ref = firestore.client().collection("maintenance_actions").document(action_id)
            snapshot = ref.get()
            row = snapshot.to_dict() if snapshot.exists else {}
            if row.get("sandbox_owner") == owner_uid and row.get("created_by", {}).get("uid") == owner_uid:
                ref.delete()
                print("Deleted this run's confirmed guest sandbox record", flush=True)
        for uid in created_uids:
            try:
                auth.delete_user(uid)
                print("Deleted this run's temporary identity", flush=True)
            except auth.UserNotFoundError:
                pass

    failed = [label for ok, label in c.results if not ok]
    print(f"\n{len(c.results) - len(failed)}/{len(c.results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
