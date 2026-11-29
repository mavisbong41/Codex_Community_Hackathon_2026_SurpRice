# SurpRice

SurpRice is a full-stack predictive maintenance prototype for ASEAN SME rice factories. It combines live machine telemetry, Remaining Useful Life (RUL) prediction, anomaly change-point detection, maintenance scheduling, and a visual factory dashboard to help small and medium manufacturers reduce unplanned downtime.

The project is aligned with **SDG 9 Target 9.4** by supporting more resilient, efficient, and data-informed industrial operations for SMEs.

## Project Overview

SurpRice monitors rice production machinery such as huskers, milling units, conveyors, and palletizing equipment. Sensor readings are stored in Firebase Firestore, processed by a FastAPI backend, and converted into actionable health insights for the React dashboard.

The system can:

- Predict machine Remaining Useful Life using a trained scikit-learn regression model.
- Detect machine degradation change-points from recent telemetry windows.
- Explain why risk is rising through top contributing features and plain-language reasons.
- Visualize live factory health through dashboard cards, charts, alerts, and a 3D digital twin.
- Schedule maintenance actions based on RUL and machine risk level.
- Simulate live IoT telemetry streams for demo and testing.
- Evaluate NASA CMAPSS FD001 when its data is supplied; generate the synthetic SME demo model only on explicit request.

## Architecture Diagram

```mermaid
flowchart LR
  subgraph Local["Local Development and Model Pipeline"]
    Dev["Developer Machine"]
    Scripts["npm / Python Scripts"]
    Trainer["Model Trainer<br/>backend/train_model.py"]
    Seed["Firestore Seeder<br/>backend/seed.py"]
    Stream["Sensor Stream Simulator<br/>backend/sensor_stream.py"]
    Dataset["Explicit dataset choice:<br/>NASA FD001 or synthetic demo"]
    Model["Separate FD001 candidate<br/>and synthetic dashboard model"]
  end

  subgraph Frontend["User-Facing Frontend"]
    React["React + Vite Client"]
    Login["Login and Welcome Flow"]
    Twin["3D Factory Digital Twin"]
    Dashboard["Health Dashboard"]
    Maintenance["Maintenance Schedule"]
    Advisor["AI Advisor"]
  end

  subgraph Backend["FastAPI Application"]
    API["FastAPI Server<br/>backend/app/main.py"]
    ML["Feature Engineering and Inference<br/>backend/app/ml.py"]
    Repo["Repository Layer<br/>backend/app/repository.py"]
    Implementation["Implementation Readiness API"]
  end

  subgraph Firebase["Firebase Firestore"]
    Machines["machines"]
    Telemetry["machines/{id}/telemetry"]
    Predictions["machines/{id}/predictions"]
    Actions["maintenance_actions"]
    Runs["model_runs"]
  end

  Dev --> Scripts
  Scripts --> Trainer
  Scripts --> Seed
  Scripts --> Stream
  Dataset --> Trainer
  Trainer --> Model
  Seed --> Firebase
  Stream --> Telemetry
  Stream --> API

  React --> Login
  React --> Twin
  React --> Dashboard
  React --> Maintenance
  React --> Advisor
  React -- "HTTP /api requests" --> API

  API --> ML
  API --> Repo
  API --> Implementation
  ML --> Model
  Repo --> Machines
  Repo --> Telemetry
  Repo --> Predictions
  Repo --> Actions
  Repo --> Runs
```

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, React Router, styled-components |
| Visualization | Recharts, Three.js, @react-three/fiber, @react-three/drei |
| Backend | FastAPI, Uvicorn, Pydantic |
| Database | Firebase Firestore |
| Machine Learning | scikit-learn, NumPy, joblib |
| Model Type | GradientBoostingRegressor for RUL prediction |
| Development | PowerShell scripts through npm commands |

## Core Features

### Factory Health Dashboard

The dashboard displays overall factory, production line, and individual machine health. It includes telemetry charts, unit-labeled RUL estimates, health scores where available, anomaly indicators, model readiness, and prediction reasons. A cycle-based estimate is displayed as cycles; it is never converted to hours. Mixed-unit line or factory views show no numeric aggregate RUL.

### Predictive Maintenance Model

The backend trains and serves a persisted RUL regression model. It uses temporal features such as:

- Temperature, vibration, load, energy, and speed.
- Rolling averages and rolling variance.
- Sensor slopes and recent degradation trend.
- Anomaly count and machine-type profile.
- Robust noisy-data handling through missing-value fill, clipping, and smoothing.

### Change-Point Detection

SurpRice identifies when a machine leaves its healthy baseline behavior. This helps operators understand not only that a machine is risky, but also when the degradation pattern started.

The detector (`backend/app/changepoint.py`, method `robust_cusum_v1`) runs on up to 180 minutes of telemetry per prediction:

1. A fixed baseline from the first 30 valid readings, using the median and 1.4826 × MAD, with floors of 0.03 mm/s and 0.5 °C so normal thermal cycling is not mistaken for drift.
2. A Hampel filter that replaces isolated spikes with the trailing median.
3. Standardised residuals clipped to ±3.
4. A one-sided CUSUM per signal for vibration and temperature (k = 1.25, h = 12).

Missing readings add no evidence. Fewer than 40 valid readings, or more than half missing, returns `insufficient_data`. An alarm on one signal is **Watch**; both signals alarmed, or a recent shift of at least 6 robust deviations, is **Impaired**. Anomaly flags and single spikes cannot trigger an alarm on their own.

Predictions return a `degradation` object (`status`, `level`, `onset`, `detectedAt`, `summary`, per-signal shift) and use its onset as `changePoint`. For hour-based RUL, Watch or Impaired can only make the state worse. Impaired raises a `planned` maintenance item to `dueSoon`. Cycle-based predictions stay `Uncalibrated` and unscheduled; the degradation summary is shown for manual review.

`py backend/evaluate_changepoint.py` evaluates the detector on simulated telemetry with injected onsets and writes [the held-out report](backend/reports/changepoint/evaluation.json). Thresholds were chosen on tuning seeds 0–59. Held-out seeds 1000–1199 (200 runs per scenario):

| Scenario | False positives | False negatives | Median / p90 / max delay (min) | Legacy detector |
|---|---|---|---|---|
| Normal | 0 | – | – | 0 FP |
| Gradual ramp | 0 | 0 | 12 / 16 / 20 | 23 FN, 146 late, median 45 |
| Sudden step | 0 | 0 | 10 / 10 / 10 | 200 FN |
| Isolated spikes | 0 | – | – | 200 FP |
| Missing readings, no degradation | 0 | – | – | 0 FP |
| Gradual + 20% missing + 10-min gap | 0 | 0 | 16 / 25 / 31 (1 run > 30 min) | 22 FN, 156 late |
| Gradual + spikes | 0 | 0 | 12 / 16 / 20 | 175 FP |

This is simulated data from the demo generator, not field telemetry. The thresholds have not been validated on real machines.

### AI Advisor and Simulators

The frontend includes AI-oriented planning and advisory views for understanding predicted risk, comparing machine states, and exploring maintenance decisions.

### Maintenance Scheduling

The maintenance API creates planned actions for **hour-based** predictions. Priority is derived from hour-based RUL:

- `critical` for high-risk short RUL windows.
- `dueSoon` for machines that need attention soon.
- `planned` for regular maintenance windows.

Cycle-based predictions have no validated cycle-to-hour conversion or time-based priority. The scheduling API returns HTTP 422 before writing a maintenance action. The dashboard marks cycle-based health and confidence as uncalibrated rather than applying the hour thresholds.

The Maintenance Schedule page reads `/api/maintenance/overview` (latest prediction, health assessment, recommendation and recorded actions for every machine). Machines are sorted by urgency. For hour-based predictions an operator can confirm a date, reschedule it, and mark the work completed with an optional note; every change is stored on the Firestore `maintenance_actions` document with a timestamped `history` entry and the RUL value, unit and basis captured at scheduling time. Cycle-based machines show a manual-review notice and no date picker. The page has loading, error-with-retry and empty states. The budget and "downtime loss avoided" cards state that no cost data is recorded and that savings are unverified business assumptions; the earlier simulated "AI reschedule" savings were removed.

## Getting Started

### Prerequisites

Install the following before running the project:

- Node.js
- Python 3.11 or newer
- Firebase project with Firestore enabled
- Firebase service account JSON file

### Installation

```powershell
cd C:\SurpRice
npm install
py -m pip install -r backend\requirements.txt
```

### Firebase Configuration

Create a Firebase project, enable Firestore, and download a service account JSON file. Keep the credential file local and do not commit it.

PowerShell example:

```powershell
$env:FIREBASE_PROJECT_ID="your-firebase-project-id"
$env:FIREBASE_CREDENTIALS="C:\SurpRice\firebase-service-account.json"
```

For local emulator usage:

```powershell
$env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
$env:FIREBASE_PROJECT_ID="demo-surprice"
```

Use a `demo-` project ID so the Firebase tools can never reach a real project. In emulator mode the backend uses anonymous credentials, so no service-account file or gcloud login is needed. Start the emulator with `npx firebase-tools emulators:start --only firestore --project demo-surprice` (requires Java). `npm run firebase:seed` **deletes and recreates** the machine, telemetry, prediction and maintenance collections, so run it only against the emulator or a dedicated test project. On some Windows JDKs the emulator fails with "Unable to establish loopback connection"; setting `$env:JAVA_TOOL_OPTIONS="-Djdk.net.unixdomain.tmpdir=C:\Users\Public\fsock"` (an existing short directory) fixes it.

### Train and Seed Data

```powershell
npm run model:train:synthetic
npm run firebase:seed
```

The seed script uses the synthetic dashboard model at `backend/models/rul_regressor.joblib` and records its actual dataset name. The tracked model is for demonstration; its metrics are not evidence of performance on factory machines. Training synthetic data requires the explicit command above. No dataset is substituted when CMAPSS is missing.

### Reproduce the FD001 evaluation

Download [NASA's CMAPSSData.zip](https://data.nasa.gov/docs/legacy/CMAPSSData.zip) to `backend/data/CMAPSSData.zip`, or put the unmodified `train_FD001.txt` in `backend/data/train_FD001.txt`. Raw data is ignored by Git. The committed evaluation used a [public FD001 mirror](https://github.com/DemetraAS/C-MAPSS/blob/main/train_FD001.txt); its SHA-256 is `963b5e22825b34d8b21c69e1aeb4af3e647050eb672ee8834ba4b5d91d2de0f8`, independently matched against [a second mirror](https://github.com/SumantMalekar/CMAPSSData/blob/main/train_FD001.txt). NASA's direct download stalled in the evaluation environment, so the mirror was used and is identified in the report.

```powershell
npm run model:train
py -m unittest discover -s backend/tests -v
```

`model:train` defaults to FD001 and fails clearly if the data is absent. It creates a separate `backend/models/cmapss_fd001_regressor.joblib`, [machine-readable metrics](backend/reports/FD001/evaluation.json), [held-out predictions](backend/reports/FD001/test_predictions.csv), and [evaluation plots](backend/reports/FD001/held_out_predictions.png). It does not replace the dashboard's synthetic demo model because FD001 RUL is in **cycles**; the SME demo model predicts **simulated hours**. Both artifacts declare `targetUnit`.

The 100 run-to-failure FD001 training engines yielded 5,347 overlapping 48-cycle windows (stride 3). A fixed-seed, engine-disjoint split assigned 62 engines / 3,353 windows to training, 16 / 801 to validation, and 22 / 1,193 to held-out testing. Feature extraction uses only each window's own observations; the Ridge scaler fits its training partition. All candidate specifications were fixed before test evaluation. GradientBoostingRegressor remains the candidate model; the test set was not used to select or tune it. The official FD001 *test* trajectories were not used in this internal engine-held-out evaluation; they are evaluated separately below.

| Fixed model | Held-out MAE (cycles) | RMSE (cycles) | R² |
| --- | ---: | ---: | ---: |
| Median baseline | 45.16 | 54.71 | -0.013 |
| Ridge baseline | 23.71 | 30.78 | 0.679 |
| GradientBoostingRegressor | 22.78 | 30.75 | 0.680 |

The [actual-versus-predicted plot](backend/reports/FD001/held_out_predictions.png) shows underprediction at high actual RUL. CMAPSS is simulated turbofan data, not rice-factory sensor data. Its anonymized channels are mapped to illustrative factory-style signals in this prototype, so these scores do not establish accuracy on SME machinery. The separately evaluated CMAPSS model is not served by the current dashboard API.

### Official FD001 test-set benchmark

`py backend/benchmark_fd001.py` scores the fixed models on NASA's official FD001 test set: 100 truncated engine trajectories, scored against `RUL_FD001.txt`.

- **Source:** the archive from the [NASA Prognostics Center of Excellence data repository](https://www.nasa.gov/intelligent-systems-division/discovery-and-systems-health/pcoe/pcoe-data-set-repository/) ([download](https://phm-datasets.s3.amazonaws.com/NASA/6.+Turbofan+Engine+Degradation+Simulation+Data+Set.zip), outer SHA-256 `c9c5dec1…ad3b2`). Place it, or the extracted files, in `backend/data/cmapss_official/`; raw data is ignored by Git. Its `train_FD001.txt` has the same SHA-256 as the Batch 1 training copy.
- **Protocol:** one prediction per test engine, made from its last 48 observed cycles. Five engines with 31–47 cycles use all their cycles and are also reported separately.
- **No test labels in fitting:** models, Ridge scaling and the RUL target cap are fitted or selected on the 100 training engines only. Test labels are read once, after fitting.
- **Metrics** use the uncapped official labels (true RUL 7–145 cycles).

Full report: [evaluation.json](backend/reports/FD001_official/evaluation.json), with [per-engine predictions](backend/reports/FD001_official/official_test_predictions.csv), [plots](backend/reports/FD001_official/official_test_predictions.png) and [validation bias by RUL](backend/reports/FD001_official/validation_bias_by_rul.png).

| Model (training engines only) | MAE | RMSE | R² | PHM08 score |
| --- | ---: | ---: | ---: | ---: |
| Saved Batch 1 GBR artifact (78 engines) | 21.47 | 28.51 | 0.529 | 11,741 |
| Ridge, same 78 engines | 22.41 | 27.78 | 0.553 | 4,253 |
| GBR, all 100 training engines | 20.84 | 28.07 | 0.544 | 19,496 |
| Ridge, all 100 training engines | 21.71 | 27.00 | 0.578 | 3,601 |
| Median baseline (78 engines) | 36.32 | 41.70 | -0.007 | 16,273 |
| *GBR, cap 125 (sensitivity only)* | *17.32* | *22.45* | *0.708* | *1,244* |
| *Ridge, cap 125 (sensitivity only)* | *19.24* | *23.81* | *0.672* | *1,420* |

**GBR vs Ridge:** a paired bootstrap over test engines (5,000 resamples) gives a 95% CI for GBR − Ridge of [−3.43, 1.49] cycles for MAE and [−2.07, 3.43] for RMSE. The two models are not distinguishable on this test set. GBR's much worse PHM08 score comes from a few large over-predictions; that score penalises late predictions most.

**High-RUL underestimation:** on validation engines, above 150 true cycles every feature has |Spearman| ≤ 0.14 with RUL. Early-life windows look healthy whatever the remaining life, so GBR predicts about 135 cycles on average there. Predictions are compressed: underestimated at high RUL and overestimated between 25 and 100 cycles. The official test set shows the same pattern: GBR's mean residual is −14 to −23 cycles below 75 true cycles and +21 cycles at 125–150.

A capped RUL target is the usual remedy. The pre-declared criterion (validation RMSE against uncapped labels) did not select any cap, because validation windows include RUL up to about 300 cycles that a cap cannot reach. The cap-125 rows were registered before the test labels were read and are reported only as a sensitivity check. Their better test scores are **not** used to change the model, since that would be selecting on the test set.

These are benchmark results on simulated turbofan data, in cycles. They do not establish accuracy on rice-mill machinery and cannot be compared with the hour-based synthetic dashboard model.

### Run the Backend

```powershell
npm run backend
```

FastAPI will be available at:

- `http://127.0.0.1:8000`
- `http://127.0.0.1:8000/docs`
- `http://127.0.0.1:8000/api/model`

### Run the Frontend

```powershell
npm run dev
```

The Vite app will usually run at:

- `http://localhost:5173`

### Optional Live Telemetry Stream

Run this in a separate terminal after Firebase is configured:

```powershell
npm run sensor:stream
```

The stream writes new telemetry packets to Firestore and refreshes predictions.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Vite frontend development server. |
| `npm run backend` | Starts the FastAPI backend on `127.0.0.1:8000`. |
| `npm run model:train` | Evaluates FD001 and saves a separate cycle-based candidate and report; requires CMAPSS data. |
| `npm run model:train:synthetic` | Explicitly trains the synthetic dashboard demo model and reports simulated-hour metrics. |
| `npm run firebase:seed` | Seeds Firestore with machine, telemetry, prediction, and model data. |
| `npm run sensor:stream` | Starts simulated live telemetry updates. |
| `npm run build` | Builds the frontend for production. |
| `npm run preview` | Previews the production frontend build. |
| `npm run lint` | Runs ESLint. |
| `npm test` | Runs the frontend Node tests (RUL units, maintenance API client, maintenance view helpers). |

## API Reference

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Backend health check. |
| `GET` | `/api/model` | Latest model status and training run. |
| `GET` | `/api/implementation` | Edge readiness, sensor kits, and benchmark information. |
| `GET` | `/api/machines` | List all registered machines. |
| `GET` | `/api/machines/{machine_id}` | Get one machine profile. |
| `GET` | `/api/machines/{machine_id}/health` | Get health summary for one machine. |
| `GET` | `/api/machines/{machine_id}/telemetry?minutes=60` | Get recent telemetry. |
| `POST` | `/api/machines/{machine_id}/telemetry` | Insert telemetry and refresh prediction. |
| `GET` | `/api/machines/{machine_id}/prediction` | Get latest prediction for one machine. |
| `POST` | `/api/predict/run?machineId={machine_id}` | Run prediction manually. |
| `GET` | `/api/dashboard/{asset_id}` | Get dashboard data for overall, line, or machine view. |
| `POST` | `/api/maintenance/{machine_id}/schedule` | Create a maintenance action (`scheduledFor` as `YYYY-MM-DD`; hour-based RUL only). |
| `GET` | `/api/maintenance/overview` | Machines with latest prediction, health, recommendation, plus all recorded actions. |
| `PATCH` | `/api/maintenance/actions/{action_id}/reschedule` | Move a planned action to a different date; records a `rescheduled` event. |
| `POST` | `/api/maintenance/actions/{action_id}/complete` | Complete a planned action with an optional `note`; records a `completed` event. |

Prediction responses use `rulValue`, `rulUnit` (`hours`, `cycles`, or `mixed` for an aggregate), and `rulBasis` (`synthetic_demo`, `cmapss_fd001`, `heuristic_demo`, or `legacy_hours`). `rulValue` is `null` when units are mixed. Model validation returns `mae`, `rmse`, `r2`, and `unit`; mismatched or legacy prediction basis hides validation numbers. There is no implicit cycle/hour conversion.

## Firestore Data Model

```text
Firestore
├── machines
│   └── {machineId}
│       ├── telemetry
│       │   └── {timestamp}
│       └── predictions
│           └── {timestamp}
├── maintenance_actions
│   └── {actionId}
└── model_runs
    └── {timestamp}
```

New Firestore prediction documents store `rul_value`, `rul_unit`, and `rul_basis`; maintenance actions store the same metadata at scheduling time. Model-run records store `metric_unit` and the model's RUL unit and basis. Older documents with the explicitly named `rul_hours` field are read as `legacy_hours`; they are not treated as cycle estimates. Invalid or conflicting stored units fail closed.

## Project Structure

```text
C:\SurpRice
├── backend
│   ├── app
│   │   ├── firebase_db.py
│   │   ├── implementation.py
│   │   ├── main.py
│   │   ├── ml.py
│   │   └── repository.py
│   ├── data
│   ├── models
│   │   └── rul_regressor.joblib
│   ├── requirements.txt
│   ├── seed.py
│   ├── sensor_stream.py
│   └── train_model.py
├── public
├── src
│   ├── assets
│   ├── components
│   │   ├── dashboard
│   │   ├── digitalTwin
│   │   ├── layout
│   │   ├── stage
│   │   └── ui
│   ├── context
│   ├── data
│   ├── hooks
│   ├── pages
│   ├── services
│   └── styles
├── package.json
└── README.md
```

## Case Study Coverage

| Requirement | Implementation |
| --- | --- |
| Temporal feature engineering | `backend/app/ml.py` builds rolling, slope, variance, anomaly, and machine-type features. |
| RUL regression modeling | `backend/train_model.py` evaluates fixed models with engine-disjoint partitions; FD001 metrics and limitations are reported above. |
| Anomaly change-point detection | `detect_degradation` (robust CUSUM) finds sustained vibration/temperature rises and ignores isolated spikes; see Change-Point Detection. |
| Noisy data handling | Missing fill, MAD clipping, rolling median smoothing, and noisy training windows are included. |
| Interpretability | Prediction responses include top factors and human-readable risk reasons. |
| Dashboard visualization | `src/components/dashboard/DashboardShell.jsx` renders health, telemetry, RUL, and model details. |
| Digital twin interface | `src/components/digitalTwin` and `src/components/stage` provide the factory visual layer. |
| Maintenance decision support | `/api/maintenance/{machine_id}/schedule` creates RUL-based maintenance actions. |
| SME scalability | Firestore collections and machine profiles support adding more machines and lines. |

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | Yes | Firebase project ID used by the backend. |
| `FIREBASE_CREDENTIALS` | Yes for real Firebase | Path to the Firebase service account JSON file. |
| `FIRESTORE_EMULATOR_HOST` | Optional | Firestore emulator host, for local emulator workflows. |
| `VITE_API_BASE` | Optional | Frontend API base URL. Defaults to `http://127.0.0.1:8000/api`. |

## References

- NASA CMAPSS Turbofan Engine Degradation Simulation Dataset
- UCI MetroPT-3 Dataset
- UCI AI4I 2020 Predictive Maintenance Dataset
- United Nations Sustainable Development Goal 9
