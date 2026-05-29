# SurpRice Backend

FastAPI + Firebase Firestore backend for the SME predictive maintenance case study.

## Run

```powershell
cd C:\SurpRice
py -m pip install -r backend\requirements.txt
$env:FIREBASE_PROJECT_ID="your-firebase-project-id"
$env:FIREBASE_CREDENTIALS="C:\SurpRice\firebase-service-account.json"
py backend\train_model.py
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

- Data source: trains on NASA CMAPSS FD001 if `backend/data/CMAPSSData.zip` exists; otherwise uses a generated noisy SME degradation benchmark.
- Simulated live IoT: `sensor_stream.py` writes new packets into Firestore and refreshes predictions.
- Temporal feature engineering: rolling temperature, vibration, load, energy, slope, variance and anomaly features.
- RUL estimation: trained `GradientBoostingRegressor` persisted at `backend/models/rul_regressor.joblib`.
- Change-point detection: detects transition from healthy baseline to impaired state.
- Noisy data handling: missing-window fill, rolling median smoothing, robust MAD clipping and noisy training windows.
- Interpretability: feature-importance-based top factor impacts and human-readable reason.
- Scalability: machine profiles and Firestore collections are modular.
