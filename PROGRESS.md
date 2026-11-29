# SurpRice improvement progress

## Batch 3 — Prediction-Driven Maintenance Scheduling (in progress)

- Completed: a Firestore-backed maintenance overview combines actual machine predictions, health assessments, unit-aware recommendations, and recorded actions. Planned actions can be scheduled, rescheduled, and completed; each change records an event.
- Remaining: connect the Maintenance page to these APIs, remove mock actions and simulated controls, label financial assumptions, add UI tests and documentation, then verify the full batch.
- Latest verified commit: pending for the backend checkpoint.
- Tests: 26 Python tests passed against an isolated in-memory Firestore substitute, including prediction-to-maintenance lifecycle and cycle-based scheduling rejection.
- Blockers: no live Firebase credentials are available; backend workflow is verified in isolation. The Windows test environment cannot run FastAPI TestClient's socket transport, so tests call the API handlers directly.
- Exact next step: commit the verified backend lifecycle, then connect the Maintenance page to its responses.

## Batch 2 — RUL Unit Standardization (complete)

- Completed: model inference now returns `rulValue`, `rulUnit`, and `rulBasis`; cycle estimates are not clamped or classified with hour thresholds. Unsupported artifact units fail closed.
- Completed: Firestore prediction and maintenance records now carry RUL unit and basis; APIs return them. Mixed-unit aggregates do not compare numeric RUL. Cycle-based maintenance scheduling returns 422 before writing.
- Completed: dashboard, welcome view, and static digital twin now label cycle/hour values and model basis without conversion; uncalibrated health and confidence show N/A. A pre-existing readiness-render crash was fixed so the dashboard can render these values.
- Completed: README files document the API/Firestore unit contract, legacy hours, mixed-unit behavior, and scheduling limit.
- Remaining in Batch 2: none.
- Latest verified commits: `4c4f1b0` (model units), `69e8a1c` (Firestore/API guard), `2b11d73` (unit-labeled UI), `49bfb69` (mixed-unit UI guard), `82503da` (documentation).
- Tests: 22 Python tests and 3 Node tests passed; ESLint and Vite production build passed. Build emitted a pre-existing large-chunk warning.
- Blockers: no live Firebase credentials were available for an end-to-end database run. The maintenance page remains static demo data; the API rejects cycle-based time scheduling. CMAPSS cycle estimates have no validated conversion to hours or SME calibration.
- Exact next step in a separately authorized batch: connect the static maintenance page to the unit-aware API and real maintenance records, while keeping cycle-based time scheduling blocked. Do not start another batch automatically.

## Batch 1 completed

- Inspected the existing feature pipeline and training script.
- Retained engine IDs for CMAPSS windows and split train/test by engine, with a fixed seed.
- Made synthetic training an explicit `--dataset synthetic` choice; CMAPSS is the default.
- Limited saved feature means to the training partition.
- Evaluated fixed GradientBoostingRegressor, Ridge, and median baselines on engine-disjoint FD001 partitions.
- Saved the separate CMAPSS candidate model, machine-readable results, held-out predictions, and two plots.
- Refreshed the synthetic dashboard model through an explicit dataset command; seeding now records its actual source and fails before writes if no dashboard model exists.
- Updated root and backend READMEs with commands, measured results, units, provenance, and limitations.

## Remaining in Batch 1

- None. Batch 1 is complete.

## Latest verified commit

- `3373a90` (`fix(ml): split CMAPSS windows by engine and require explicit synthetic data`).
- `641c89f` (`feat(ml): evaluate CMAPSS models on engine-disjoint partitions`).
- `7e45d37` (`docs(ml): document evaluated data and explicit demo training`).

## Tests

- `.venv/Scripts/python.exe -m unittest discover -s backend/tests -v`: 7 passed on Python 3.13.
- `backend/train_model.py --dataset cmapss`: 5,347 windows / 100 engines; 62 train, 16 validation, 22 test engines. GBR test MAE 22.7794 cycles, RMSE 30.7527 cycles, R² 0.6801.
- `backend/train_model.py --dataset synthetic`: explicit demo run passed; the resulting metrics are synthetic-only (MAE 11.5 simulated hours, RMSE 15.9 simulated hours, R² 0.96).

## Blockers and next step

- NASA's direct archive endpoint stalled. The FD001 training text was obtained from a public mirror and matched byte-for-byte with a second mirror (SHA-256 `963b5e22825b34d8b21c69e1aeb4af3e647050eb672ee8834ba4b5d91d2de0f8`). Raw data is ignored by Git.
- The official FD001 test trajectories have not been evaluated. FD001 is simulated turbofan data, not rice-factory telemetry; its RUL unit is cycles. The separate CMAPSS artifact is not loaded by the dashboard.
- Next step in a separate authorized session: decide how to represent cycle-based CMAPSS predictions versus hour-based SME dashboard predictions before any model is deployed to the dashboard. Do not start Batch 2 automatically.
