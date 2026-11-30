from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import firebase_admin
from firebase_admin import credentials, firestore
from google.api_core.exceptions import (
    DeadlineExceeded, PermissionDenied, ResourceExhausted, RetryError, ServiceUnavailable, Unauthenticated,
)
from google.auth.credentials import AnonymousCredentials


DEFAULT_PROJECT_ID = "surprice-predictive-maintenance"


class EmulatorCredential(credentials.Base):
    """Anonymous credential used only when FIRESTORE_EMULATOR_HOST is set."""

    def get_credential(self) -> AnonymousCredentials:
        return AnonymousCredentials()


class DatabaseUnavailable(RuntimeError):
    """Firestore is not configured or cannot be initialised (HTTP 503, never a stack trace)."""

    def __init__(self, message: str, reason: str = "database_unavailable"):
        super().__init__(message)
        self.reason = reason


# Every Firestore call is bounded and not retried by the SDK. The SDK's default retry treats RESOURCE_EXHAUSTED
# (the Spark plan's daily quota) as retryable and backs off for up to its full deadline, which made production
# requests hang for 20-120 s on an idle instance instead of failing. A single bounded attempt fails in well under
# a second when the quota is exhausted and within the deadline when Firestore is unreachable.
READ_TIMEOUT_SECONDS = 5
WRITE_TIMEOUT_SECONDS = 10
_FAILURES = (ResourceExhausted, DeadlineExceeded, ServiceUnavailable, PermissionDenied, Unauthenticated, RetryError)


def _read_failure(exc: Exception) -> DatabaseUnavailable:
    if isinstance(exc, ResourceExhausted):
        return DatabaseUnavailable("Firestore quota is exhausted", "database_quota_exceeded")
    if isinstance(exc, (PermissionDenied, Unauthenticated)):
        return DatabaseUnavailable("Firestore access was denied", "database_access_denied")
    return DatabaseUnavailable("Firestore did not respond within the deadline", "database_unavailable")


def read_stream(query: Any) -> list[Any]:
    """Run a query with one bounded attempt; quota, timeout and access failures become DatabaseUnavailable."""
    try:
        return list(query.stream(timeout=READ_TIMEOUT_SECONDS, retry=None))
    except _FAILURES as exc:
        raise _read_failure(exc) from exc


def read_doc(ref: Any) -> Any:
    try:
        return ref.get(timeout=READ_TIMEOUT_SECONDS, retry=None)
    except _FAILURES as exc:
        raise _read_failure(exc) from exc


def write_set(ref: Any, data: dict) -> None:
    try:
        ref.set(data, timeout=WRITE_TIMEOUT_SECONDS, retry=None)
    except _FAILURES as exc:
        raise _read_failure(exc) from exc


def write_update(ref: Any, changes: dict, **kwargs: Any) -> None:
    try:
        ref.update(changes, timeout=WRITE_TIMEOUT_SECONDS, retry=None, **kwargs)
    except _FAILURES as exc:
        raise _read_failure(exc) from exc


def init_firebase() -> None:
    if firebase_admin._apps:
        return

    project_id = os.getenv("FIREBASE_PROJECT_ID", DEFAULT_PROJECT_ID)
    emulator_host = os.getenv("FIRESTORE_EMULATOR_HOST")
    credential_path = os.getenv("FIREBASE_CREDENTIALS") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")

    options = {"projectId": project_id}
    try:
        if emulator_host:
            # The emulator accepts unauthenticated requests; without an explicit credential the Admin SDK
            # would demand Application Default Credentials and fail on machines without gcloud.
            firebase_admin.initialize_app(EmulatorCredential(), options=options)
        elif credential_path:
            path = Path(credential_path).expanduser()
            firebase_admin.initialize_app(credentials.Certificate(path), options=options)
        else:
            firebase_admin.initialize_app(credentials.ApplicationDefault(), options=options)
    except Exception as exc:
        raise DatabaseUnavailable(
            reason="database_not_configured", message="Firebase is not configured. Set FIREBASE_CREDENTIALS to your service-account JSON "
            "or set GOOGLE_APPLICATION_CREDENTIALS / FIRESTORE_EMULATOR_HOST before starting the backend."
        ) from exc


def db() -> firestore.Client:
    init_firebase()
    return firestore.client()


def doc_to_dict(snapshot: Any) -> dict | None:
    if not snapshot.exists:
        return None
    data = snapshot.to_dict() or {}
    return {"id": snapshot.id, **data}


def docs_to_dicts(snapshots: list[Any]) -> list[dict]:
    return [{"id": snapshot.id, **(snapshot.to_dict() or {})} for snapshot in snapshots]


def reset_collection(collection_name: str, batch_size: int = 250) -> None:
    client = db()
    collection = client.collection(collection_name)
    while True:
        docs = list(collection.limit(batch_size).stream())
        if not docs:
            return
        batch = client.batch()
        for doc in docs:
            batch.delete(doc.reference)
        batch.commit()


def reset_subcollection(parent_collection: str, parent_id: str, subcollection: str, batch_size: int = 250) -> None:
    client = db()
    collection = client.collection(parent_collection).document(parent_id).collection(subcollection)
    while True:
        docs = list(collection.limit(batch_size).stream())
        if not docs:
            return
        batch = client.batch()
        for doc in docs:
            batch.delete(doc.reference)
        batch.commit()
