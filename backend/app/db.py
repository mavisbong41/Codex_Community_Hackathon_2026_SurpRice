from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Iterable

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "surprice.db"


SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,
  line_id TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  install_date TEXT NOT NULL,
  rated_speed TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'normal'
);

CREATE TABLE IF NOT EXISTS telemetry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id TEXT NOT NULL,
  ts TEXT NOT NULL,
  temp REAL,
  vibration REAL,
  load REAL,
  energy REAL,
  speed REAL,
  anomaly INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);

CREATE INDEX IF NOT EXISTS idx_telemetry_machine_ts ON telemetry(machine_id, ts);

CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id TEXT NOT NULL,
  ts TEXT NOT NULL,
  rul_hours INTEGER NOT NULL,
  health_score INTEGER NOT NULL,
  state TEXT NOT NULL,
  confidence INTEGER NOT NULL,
  change_point TEXT NOT NULL,
  reason TEXT NOT NULL,
  factors_json TEXT NOT NULL,
  model_version TEXT NOT NULL,
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);

CREATE INDEX IF NOT EXISTS idx_predictions_machine_ts ON predictions(machine_id, ts);

CREATE TABLE IF NOT EXISTS maintenance_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id TEXT NOT NULL,
  scheduled_for TEXT NOT NULL,
  priority TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned',
  created_at TEXT NOT NULL,
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);

CREATE TABLE IF NOT EXISTS model_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  model_name TEXT NOT NULL,
  dataset TEXT NOT NULL,
  mae_hours REAL NOT NULL,
  rmse_hours REAL NOT NULL,
  r2 REAL NOT NULL,
  notes TEXT NOT NULL
);
"""


def connect() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)


def rows_to_dicts(rows: Iterable[sqlite3.Row]) -> list[dict]:
    return [dict(row) for row in rows]
