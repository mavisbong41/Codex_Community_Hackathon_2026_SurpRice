# SurpRice Predictive Maintenance for SME Resilience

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
- Continue model training even without the NASA CMAPSS dataset by using a generated noisy SME rice-machinery degradation benchmark.

## Architecture Diagram

```mermaid
flowchart LR
  subgraph Local["Local Development and Model Pipeline"]
    Dev["Developer Machine"]
    Scripts["npm / Python Scripts"]
    Trainer["Model Trainer<br/>backend/train_model.py"]
    Seed["Firestore Seeder<br/>backend/seed.py"]
    Stream["Sensor Stream Simulator<br/>backend/sensor_stream.py"]
    Dataset["NASA CMAPSS FD001<br/>or Generated SME Benchmark"]
    Model["Persisted RUL Model<br/>backend/models/rul_regressor.joblib"]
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

The dashboard displays overall factory, production line, and individual machine health. It includes telemetry charts, RUL countdowns, health scores, anomaly indicators, model readiness, and prediction reasons.

### Predictive Maintenance Model

The backend trains and serves a persisted RUL regression model. It uses temporal features such as:

- Temperature, vibration, load, energy, and speed.
- Rolling averages and rolling variance.
- Sensor slopes and recent degradation trend.
- Anomaly count and machine-type profile.
- Robust noisy-data handling through missing-value fill, clipping, and smoothing.

### Change-Point Detection

SurpRice identifies when a machine leaves its healthy baseline behavior. This helps operators understand not only that a machine is risky, but also when the degradation pattern started.

### AI Advisor and Simulators

The frontend includes AI-oriented planning and advisory views for understanding predicted risk, comparing machine states, and exploring maintenance decisions.

### Maintenance Scheduling

The maintenance API creates planned actions using prediction results. Priority is derived from RUL:

- `critical` for high-risk short RUL windows.
- `dueSoon` for machines that need attention soon.
- `planned` for regular maintenance windows.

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
$env:FIREBASE_PROJECT_ID="surprice-predictive-maintenance"
```

### Train and Seed Data

```powershell
npm run model:train
npm run firebase:seed
```

The trainer uses `backend/data/CMAPSSData.zip` when available. If the dataset is missing, it automatically falls back to a generated noisy SME rice-machinery benchmark so the pipeline remains runnable.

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
| `npm run model:train` | Trains the RUL model and saves it to `backend/models`. |
| `npm run firebase:seed` | Seeds Firestore with machine, telemetry, prediction, and model data. |
| `npm run sensor:stream` | Starts simulated live telemetry updates. |
| `npm run build` | Builds the frontend for production. |
| `npm run preview` | Previews the production frontend build. |
| `npm run lint` | Runs ESLint. |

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
| `POST` | `/api/maintenance/{machine_id}/schedule` | Create a maintenance action. |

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
| RUL regression modeling | `backend/train_model.py` trains a `GradientBoostingRegressor` and persists it with joblib. |
| Anomaly change-point detection | `detect_change_point` identifies degradation transitions from telemetry history. |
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
