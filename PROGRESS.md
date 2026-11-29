# Batch 1 progress — Reliable RUL training and evaluation

## Completed

- Inspected the existing feature pipeline and training script.
- Retained engine IDs for CMAPSS windows and split train/test by engine, with a fixed seed.
- Made synthetic training an explicit `--dataset synthetic` choice; CMAPSS is the default.
- Limited saved feature means to the training partition.
- Evaluated fixed GradientBoostingRegressor, Ridge, and median baselines on engine-disjoint FD001 partitions.
- Saved the separate CMAPSS candidate model, machine-readable results, held-out predictions, and two plots.

## Remaining in Batch 1

- Update the seeder and READMEs for the explicit dataset choice and correct units.
- Run all relevant tests and commit each remaining logical improvement.

## Latest verified commit

- `3373a90` (`fix(ml): split CMAPSS windows by engine and require explicit synthetic data`). Evaluation implementation is tested and awaiting commit.

## Tests

- `.venv/Scripts/python.exe -m unittest discover -s backend/tests -v`: 6 passed on Python 3.13.
- `backend/train_model.py --dataset cmapss`: 5,347 windows / 100 engines; 62 train, 16 validation, 22 test engines. GBR test MAE 22.7794 cycles, RMSE 30.7527 cycles, R² 0.6801.

## Blockers and next step

- NASA's direct archive endpoint stalled. The FD001 training text was obtained from a public mirror and matched byte-for-byte with a second mirror (SHA-256 `963b5e22825b34d8b21c69e1aeb4af3e647050eb672ee8834ba4b5d91d2de0f8`). Raw data is ignored by Git.
- The official FD001 test trajectories have not been evaluated. FD001 is simulated turbofan data, not rice-factory telemetry; its RUL unit is cycles. The separate CMAPSS artifact is not loaded by the dashboard.
- Commit the evaluated pipeline, then update seeding and documentation.
