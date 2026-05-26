# SurpRice Predictive Maintenance Backend

FastAPI + SQLite backend for the SME predictive maintenance case study.

## Run

```powershell
cd C:\SurpRice
py -m pip install -r backend\requirements.txt
py backend\train_model.py
py backend\seed.py
py -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

The frontend can read from `http://127.0.0.1:8000/api`. If the API is not running, the React dashboard falls back to local demo data.

## Main Endpoints

- `GET /api/health`
- `GET /api/model`
- `GET /api/machines`
- `GET /api/machines/{machine_id}/telemetry?minutes=60`
- `GET /api/machines/{machine_id}/prediction`
- `GET /api/dashboard/{asset_id}`
- `POST /api/machines/{machine_id}/telemetry`
- `POST /api/predict/run`
- `POST /api/maintenance/{machine_id}/schedule`

## Case Study Coverage

- Temporal feature engineering: rolling temp/vibration/load/energy features.
- RUL estimation: trained `GradientBoostingRegressor` persisted at `backend/models/rul_regressor.joblib`.
- Change-point detection: detects transition from healthy baseline to impaired state.
- Noisy data handling: missing-window fill, rolling median smoothing, robust MAD clipping, and noisy training windows.
- Interpretability: feature-importance-based top factor impacts and human-readable reason.
- Scalability: machine types and telemetry are stored independently in SQLite.
