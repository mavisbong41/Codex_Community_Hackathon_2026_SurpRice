# SurpRice Predictive Maintenance for SME Resilience

SurpRice is a full-stack predictive maintenance prototype for ASEAN SME factories, aligned with SDG 9 Target 9.4. It predicts Remaining Useful Life (RUL), detects machine degradation change-points, explains why risk is rising, and helps operators plan maintenance before downtime happens.

## What Is Complete

- React + Vite dashboard for machine health, telemetry charts, RUL countdowns and maintenance decisions.
- FastAPI backend serving real API endpoints for machines, telemetry, predictions, model metrics and maintenance scheduling.
- Firebase Firestore database for machines, telemetry, predictions, maintenance actions and model run records.
- Trained scikit-learn GradientBoostingRegressor persisted at `backend/models/rul_regressor.joblib`.
- Temporal feature engineering for temperature, vibration, load, energy, anomaly count, slopes and variance.
- Change-point detection that identifies when a machine leaves healthy baseline behavior.
- Noise handling with missing-value fill, robust clipping, rolling median smoothing and noisy training windows.
- Interpretability through top feature factors and human-readable prediction reasons.
- Live sensor stream simulator that writes new telemetry to Firestore and refreshes predictions.

## Tech Stack

- Frontend: React, Vite, styled-components, Recharts, Three.js
- Backend: FastAPI, Python
- Database: Firebase Firestore
- Machine Learning: scikit-learn, NumPy, joblib
- Suggested dataset support: NASA CMAPSS FD001 via `backend/data/CMAPSSData.zip`

If the NASA CMAPSS zip is not present locally, the trainer uses a generated noisy SME rice-machinery degradation benchmark so the AI pipeline still works end to end.

## Firebase Setup

Create a Firebase project, enable Firestore, then create a service account JSON file.

PowerShell example:

```powershell
cd C:\SurpRice
py -m pip install -r backend\requirements.txt
$env:FIREBASE_PROJECT_ID="your-firebase-project-id"
$env:FIREBASE_CREDENTIALS="C:\SurpRice\firebase-service-account.json"
```

Do not commit the service account JSON. The repo ignores common Firebase credential filenames.

For local emulator use:

```powershell
$env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
$env:FIREBASE_PROJECT_ID="surprice-predictive-maintenance"
```

## Run

```powershell
npm install
npm run model:train
npm run firebase:seed
npm run backend
npm run dev
```

Optional live telemetry stream:

```powershell
npm run sensor:stream
```

Backend docs:

- `http://127.0.0.1:8000/docs`
- `http://127.0.0.1:8000/api/model`

## Main API Endpoints

- `GET /api/health`
- `GET /api/model`
- `GET /api/machines`
- `GET /api/machines/{machine_id}`
- `GET /api/machines/{machine_id}/health`
- `GET /api/machines/{machine_id}/telemetry?minutes=60`
- `POST /api/machines/{machine_id}/telemetry`
- `GET /api/machines/{machine_id}/prediction`
- `POST /api/predict/run`
- `GET /api/dashboard/{asset_id}`
- `POST /api/maintenance/{machine_id}/schedule`

## Case Study Coverage

- Temporal Feature Engineering: `backend/app/ml.py` builds rolling, slope, variance, anomaly and machine-type features.
- RUL Regression Modeling: `backend/train_model.py` trains and validates the persisted RUL regressor with MAE, RMSE and R2.
- Anomaly Change-Point Detection: `detect_change_point` flags the transition from healthy baseline to impaired state.
- Health Dashboard Visualization: `src/components/dashboard/DashboardShell.jsx` renders RUL, health score, telemetry, factors and robustness metrics.
- Noisy Data Handling: missing fill, median smoothing, MAD clipping and noisy/outlier training samples.
- Model Interpretability: API responses include top feature impacts and plain-language reasons.
- Scalability: Firestore collections and machine type profiles allow adding machinery with minimal retraining.

## Project Structure

```text
C:\SurpRice
├── backend
│   ├── app
│   │   ├── firebase_db.py
│   │   ├── main.py
│   │   ├── ml.py
│   │   └── repository.py
│   ├── data
│   ├── models
│   ├── seed.py
│   ├── sensor_stream.py
│   └── train_model.py
├── public
├── src
│   ├── components
│   ├── pages
│   ├── services
│   └── styles
└── package.json
```

## References

- NASA CMAPSS dataset
- UCI MetroPT-3 dataset
- UCI AI4I 2020 Predictive Maintenance dataset
