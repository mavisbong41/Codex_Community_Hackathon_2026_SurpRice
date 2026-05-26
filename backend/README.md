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

In another terminal, run the sensor stream if you want live telemetry packets instead of only seeded history:

```powershell
py backend\sensor_stream.py --interval 5
```

The frontend reads from `http://127.0.0.1:8000/api`. The dashboard now requires the backend; it does not silently replace model output with mock prediction data.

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

- Data source: trains on NASA CMAPSS FD001 if `backend/data/CMAPSSData.zip` exists; otherwise the script labels the run as generated noisy SME degradation benchmark.
- Simulated live IoT: `sensor_stream.py` writes new sensor packets into SQLite and refreshes predictions repeatedly.
- Temporal feature engineering: rolling temp/vibration/load/energy features.
- RUL estimation: trained `GradientBoostingRegressor` persisted at `backend/models/rul_regressor.joblib`.
- Change-point detection: detects transition from healthy baseline to impaired state.
- Noisy data handling: missing-window fill, rolling median smoothing, robust MAD clipping, and noisy training windows.
- Interpretability: feature-importance-based top factor impacts and human-readable reason.
- Scalability: machine types and telemetry are stored independently in SQLite.
