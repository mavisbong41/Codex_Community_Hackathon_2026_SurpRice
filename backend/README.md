# SurpRice Backend

FastAPI + Firebase Firestore backend for the SME predictive maintenance case study.

## Run

```powershell
cd C:\SurpRice
py -m pip install -r backend\requirements.txt
$env:FIREBASE_PROJECT_ID="your-firebase-project-id"
$env:FIREBASE_CREDENTIALS="C:\SurpRice\firebase-service-account.json"
py backend\train_model.py --dataset synthetic
py backend\seed.py
py -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

In another terminal, run the sensor stream if you want live telemetry packets:

```powershell
py backend\sensor_stream.py --interval 5
```

## Firebase Collections

- `machines`
- `machines/{machineId}/telemetry`
- `machines/{machineId}/predictions`
- `maintenance_actions`
- `model_runs`

## Case Study Coverage

- Data source: FD001 is the default for `train_model.py`; missing data causes a clear error. Synthetic demo training requires `--dataset synthetic`.
- Simulated live IoT: `sensor_stream.py` writes new packets into Firestore and refreshes predictions.
- Temporal feature engineering: rolling temperature, vibration, load, energy, slope, variance and anomaly features.
- RUL estimation: the synthetic dashboard model is persisted at `backend/models/rul_regressor.joblib`; the FD001 cycle-based candidate is saved separately at `backend/models/cmapss_fd001_regressor.joblib`.
- Change-point detection: `app/changepoint.py` (robust baseline, Hampel spike filter, clipped one-sided CUSUM on vibration and temperature) grades Healthy, Watch or Impaired and reports onset and detection time. Evaluate with `py backend/evaluate_changepoint.py`.
- Noisy data handling: missing-window fill, rolling median smoothing, robust MAD clipping and noisy training windows.
- Interpretability: feature-importance-based top factor impacts and human-readable reason.
- Scalability: machine profiles and Firestore collections are modular.

## Evaluation

Place NASA `CMAPSSData.zip` or unmodified `train_FD001.txt` under `backend/data/`, then run `py backend/train_model.py --dataset cmapss`. The committed [FD001 report](reports/FD001/evaluation.json) gives exact engine IDs, window counts, source hash, fixed model comparisons, and split method. Its plots are in `reports/FD001/`. Tests: `py -m unittest discover -s backend/tests -v`.

The FD001 internal held-out test has 22 engines / 1,193 windows. GradientBoostingRegressor: MAE 22.78 cycles, RMSE 30.75 cycles, R² 0.680. The median and Ridge baselines are reported alongside it. This is an evaluation on simulated turbofan trajectories; it does not validate hour-based predictions for rice machinery. The official FD001 test trajectories are not included in this internal split. `py backend/benchmark_fd001.py` evaluates them separately (official NASA PCoE archive in `backend/data/cmapss_official/`). The saved GBR artifact scores MAE 21.47, RMSE 28.51 and R² 0.529 on the 100 official test engines. Ridge on the same partition is statistically indistinguishable (paired bootstrap). Details are in [reports/FD001_official](reports/FD001_official/evaluation.json) and the root README.

## RUL unit contract

- Model artifacts declare `targetUnit`: `cycles` for FD001 or `simulated_hours` for the SME demo. Inference returns `rulValue`, `rulUnit` (`cycles` or `hours`), and `rulBasis`; unknown artifact units raise an error.
- Firestore predictions store `rul_value`, `rul_unit`, and `rul_basis`. The API returns the same information in camel case. Legacy `rul_hours` documents are read as hours only. Model-run validation metrics carry `metric_unit`.
- Cycle-based predictions do not use the demo's hour thresholds, health score, or confidence. Mixed-unit aggregates have no numeric RUL. The maintenance endpoint accepts hour-based RUL only; cycles return HTTP 422 without writing a schedule.
- The static digital-twin prediction overlay is labeled as a visual demo. The maintenance page reads `/api/maintenance/overview` and persists schedule, reschedule and completion events in `maintenance_actions`; it shows cycle-based machines as manual review and never converts cycles to hours.
- Emulator mode (`FIRESTORE_EMULATOR_HOST` set) uses anonymous credentials. Use a `demo-` project ID; `seed.py` resets collections.

Run `py -m unittest discover -s backend/tests -v`, `npm test`, `npm run lint`, and `npm run build` to verify the unit contract and frontend.
