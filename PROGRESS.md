# SurpRice improvement progress

## Batch 2 — RUL Unit Standardization (in progress)

- Completed: model inference now returns `rulValue`, `rulUnit`, and `rulBasis`; cycle estimates are not clamped or classified with hour thresholds. Unsupported artifact units fail closed.
- Completed: Firestore prediction and maintenance records now carry RUL unit and basis; APIs return them. Mixed-unit aggregates do not compare numeric RUL. Cycle-based maintenance scheduling returns 422 before writing.
- Completed: dashboard, welcome view, and static digital twin now label cycle/hour values and model basis without conversion; uncalibrated health and confidence show N/A. A pre-existing readiness-render crash was fixed so the dashboard can render these values.
- Remaining: update documentation, run final tests and build.
- Latest verified commits: `4c4f1b0` (model units), `69e8a1c` (Firestore/API and maintenance guard).
- Tests at this checkpoint: 21 Python tests, 2 Node unit tests, ESLint, and Vite build passed. Next: commit the UI change, then document the contract.

## Completed

- Inspected the existing feature pipeline and training script.
- Retained engine IDs for CMAPSS windows and split train/test by engine, with a fixed seed.
- Made synthetic training an explicit `--dataset synthetic` choice; CMAPSS is the default.
- Limited saved feature means to the training partition.
- Evaluated fixed GradientBoostingRegressor, Ridge, and median baselines on engine-disjoint FD001 partitions.
- Saved the separate CMAPSS candidate model, machine-readable results, held-out predictions, and two plots.
- Refreshed the synthetic dashboard model through an explicit dataset command; seeding now records its actual source and fails before writes if no dashboard model exists.
- Updated root and backend READMEs with commands, measured results, units, provenance, and limitations.

## Remaining in Batch 1

- None. Batch 1 is complete; Batch 2 has not started.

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
