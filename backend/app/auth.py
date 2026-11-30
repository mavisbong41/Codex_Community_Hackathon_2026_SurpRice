"""Request authentication and role-based authorization.

Identity comes from a Firebase Authentication ID token (``Authorization: Bearer <token>``), verified by the
Firebase Admin SDK (signature, expiry, audience). The role is the ``role`` custom claim set by an
administrator (``backend/manage_users.py``); anything else, including anonymous guest sign-in, is a viewer.

Machine-to-machine ingestion (historical replay, telemetry feeders) may instead send ``X-Ingest-Key``,
compared in constant time with ``INGEST_API_KEY``. The key only grants ingestion.

``AUTH_MODE=local-dev`` treats unauthenticated requests as a local administrator. It is refused unless the
backend talks to the Firestore emulator, so it can never apply to a real database.

Reads are public: every write endpoint declares the permission it needs.
"""

from __future__ import annotations

import hmac
import os
from dataclasses import dataclass

from fastapi import HTTPException, Request

from .firebase_db import init_firebase
from .limits import WRITE_LIMITER, write_rate_per_minute

ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "viewer": frozenset(),
    # Anonymous guests: run bounded demo simulations and try maintenance in a private, expiring sandbox.
    "guest": frozenset({"demo:simulate", "sandbox:maintenance"}),
    "operator": frozenset({"maintenance:write", "reference:write", "demo:simulate"}),
    "admin": frozenset({"maintenance:write", "reference:write", "telemetry:ingest", "bearing:ingest", "prediction:run",
                        "demo:simulate"}),
    "ingest": frozenset({"telemetry:ingest", "bearing:ingest"}),
}
ASSIGNABLE_ROLES = ("viewer", "operator", "admin")
MIN_INGEST_KEY_LENGTH = 32


@dataclass(frozen=True)
class Actor:
    uid: str
    role: str
    label: str
    provider: str

    @property
    def permissions(self) -> frozenset[str]:
        return ROLE_PERMISSIONS.get(self.role, frozenset())

    def record(self) -> dict:
        """What is stored with an action to say who performed it."""
        return {"uid": self.uid, "role": self.role, "label": self.label, "provider": self.provider}


def auth_mode() -> str:
    mode = os.getenv("AUTH_MODE", "firebase").strip().lower()
    if mode not in ("firebase", "local-dev"):
        raise RuntimeError(f"AUTH_MODE must be 'firebase' or 'local-dev', not {mode!r}")
    if mode == "local-dev" and not os.getenv("FIRESTORE_EMULATOR_HOST"):
        raise RuntimeError("AUTH_MODE=local-dev is only allowed together with FIRESTORE_EMULATOR_HOST")
    return mode


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def _verify_id_token(token: str) -> dict:
    from firebase_admin import auth as firebase_auth

    init_firebase()
    return firebase_auth.verify_id_token(token)


def actor_from_token(token: str) -> Actor:
    try:
        claims = _verify_id_token(token)
    except Exception:  # invalid signature, expired, wrong project, malformed: never echo the reason
        raise _unauthorized("Invalid or expired sign-in token") from None
    uid = claims.get("uid") or claims.get("sub")
    if not uid:
        raise _unauthorized("Invalid or expired sign-in token")
    provider = (claims.get("firebase") or {}).get("sign_in_provider", "")
    if provider == "anonymous":
        return Actor(uid=uid, role="guest", label="Guest (anonymous)", provider="firebase_anonymous")
    role = claims.get("role") if claims.get("role") in ASSIGNABLE_ROLES else "viewer"
    return Actor(uid=uid, role=role, label=claims.get("email") or uid, provider="firebase")


def actor_from_ingest_key(key: str) -> Actor:
    expected = os.getenv("INGEST_API_KEY", "")
    if len(expected) < MIN_INGEST_KEY_LENGTH or not hmac.compare_digest(key.encode(), expected.encode()):
        raise _unauthorized("Invalid ingestion key")
    return Actor(uid="ingest-key", role="ingest", label="Ingestion service", provider="ingest_key")


def current_actor(request: Request) -> Actor | None:
    header = request.headers.get("authorization", "")
    if header[:7].lower() == "bearer ":
        return actor_from_token(header[7:].strip())
    key = request.headers.get("x-ingest-key")
    if key:
        return actor_from_ingest_key(key)
    if auth_mode() == "local-dev":
        return Actor(uid="local-dev", role="admin", label="Local developer (emulator only)", provider="local_dev")
    return None


def require(*permissions: str):
    """FastAPI dependency: the authenticated actor, if it holds any of ``permissions``."""
    permission = permissions[0]

    def dependency(request: Request) -> Actor:
        actor = current_actor(request)
        if actor is None:
            raise _unauthorized("Sign in required for this action")
        if not actor.permissions & set(permissions):
            raise HTTPException(status_code=403, detail=f"Your role ({actor.role}) is not allowed to perform this action")
        WRITE_LIMITER.check(f"{actor.provider}:{actor.uid}", write_rate_per_minute(actor.role))
        return actor

    dependency.__name__ = f"require_{permission.replace(':', '_')}"
    return dependency
