"""Manage SurpRice user roles (Firebase Authentication custom claims).

Roles: viewer (read-only, the default), operator (maintenance, inspections, healthy-reference calibration),
admin (operator plus telemetry and bearing ingestion). Anonymous guest sign-in is always read-only.

    py backend/manage_users.py set-role --email operator@example.com --role operator
    py backend/manage_users.py show --email operator@example.com
    py backend/manage_users.py create --email operator@example.test --role operator   # emulator only

``create`` reads the password from SURPRICE_NEW_USER_PASSWORD or prompts for it; it is never printed.
Against a real project (no FIREBASE_AUTH_EMULATOR_HOST) ``set-role`` requires --project-id to match the
configured project, so a role is never changed in the wrong project by accident. Create real users in the
Firebase console instead.
"""

from __future__ import annotations

import argparse
import getpass
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from firebase_admin import auth  # noqa: E402

from backend.app.auth import ASSIGNABLE_ROLES  # noqa: E402
from backend.app.firebase_db import DEFAULT_PROJECT_ID, init_firebase  # noqa: E402


def _configured_project() -> str:
    return os.getenv("FIREBASE_PROJECT_ID", DEFAULT_PROJECT_ID)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("set-role", "show", "create"):
        cmd = sub.add_parser(name)
        cmd.add_argument("--email", required=True)
        if name != "show":
            cmd.add_argument("--role", required=True, choices=ASSIGNABLE_ROLES)
        cmd.add_argument("--project-id", help="must equal FIREBASE_PROJECT_ID when not using the Auth emulator")
    args = parser.parse_args()

    emulator = bool(os.getenv("FIREBASE_AUTH_EMULATOR_HOST"))
    if not emulator and args.command != "show" and args.project_id != _configured_project():
        raise SystemExit(f"Refusing to change a real project: pass --project-id {_configured_project()} to confirm.")
    if args.command == "create" and not emulator:
        raise SystemExit("'create' is only available with FIREBASE_AUTH_EMULATOR_HOST; create real users in the console.")
    init_firebase()

    if args.command == "create":
        password = os.getenv("SURPRICE_NEW_USER_PASSWORD") or getpass.getpass("Password for the new emulator user: ")
        if len(password) < 8:
            raise SystemExit("Password must be at least 8 characters")
        user = auth.create_user(email=args.email, password=password, email_verified=True)
        auth.set_custom_user_claims(user.uid, {"role": args.role})
        print(f"Created emulator user {args.email} with role {args.role}")
        return 0

    user = auth.get_user_by_email(args.email)
    if args.command == "set-role":
        claims = dict(user.custom_claims or {})
        claims["role"] = args.role
        auth.set_custom_user_claims(user.uid, claims)
        print(f"{args.email}: role set to {args.role}. The user must sign in again (or refresh the token) to use it.")
    else:
        print(f"{args.email}: role {(user.custom_claims or {}).get('role', 'viewer')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
