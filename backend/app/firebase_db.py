from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import firebase_admin
from firebase_admin import credentials, firestore
from google.auth.credentials import AnonymousCredentials


DEFAULT_PROJECT_ID = "surprice-predictive-maintenance"


class EmulatorCredential(credentials.Base):
    """Anonymous credential used only when FIRESTORE_EMULATOR_HOST is set."""

    def get_credential(self) -> AnonymousCredentials:
        return AnonymousCredentials()


class DatabaseUnavailable(RuntimeError):
    """Firestore is not configured or cannot be initialised (HTTP 503, never a stack trace)."""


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
            "Firebase is not configured. Set FIREBASE_CREDENTIALS to your service-account JSON "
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
