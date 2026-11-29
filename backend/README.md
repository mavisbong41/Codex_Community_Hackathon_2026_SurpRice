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
- Change-point detection: detects transition from healthy baseline to impaired state.
- Noisy data handling: missing-window fill, rolling median smoothing, robust MAD clipping and noisy training windows.
- Interpretability: feature-importance-based top factor impacts and human-readable reason.
- Scalability: machine profiles and Firestore collections are modular.

## Evaluation

Place NASA `CMAPSSData.zip` or unmodified `train_FD001.txt` under `backend/data/`, then run `py backend/train_model.py --dataset cmapss`. The committed [FD001 report](reports/FD001/evaluation.json) gives exact engine IDs, window counts, source hash, fixed model comparisons, and split method. Its plots are in `reports/FD001/`. Tests: `py -m unittest discover -s backend/tests -v`.

The FD001 internal held-out test has 22 engines / 1,193 windows. GradientBoostingRegressor: MAE 22.78 cycles, RMSE 30.75 cycles, R² 0.680. The median and Ridge baselines are reported alongside it. This is an evaluation on simulated turbofan trajectories; it does not validate hour-based predictions for rice machinery. The official FD001 test trajectories are not included in this internal split.
