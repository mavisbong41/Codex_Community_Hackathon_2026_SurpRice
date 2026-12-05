<div align="center">

<h1>🌾 SurpRice</h1>

<p><strong>AI predictive maintenance that warns SME rice mills before a machine breaks down, so repairs are planned instead of forced.</strong></p>

<p><strong>Team:</strong> Bong Zi Shan</p>

<p><a href="https://surprice-tau.vercel.app">🌐 Dashboard</a> · <a href="https://surprice-api-cn17.onrender.com">⚙️ Backend API</a> · <a href="https://surprice-api-cn17.onrender.com/docs">📘 API Docs</a> · <a href="https://htmlpreview.github.io/?https://github.com/mavisbong41/SurpRice/blob/main/presentation/surprice-presentation.html">🖥️ HTML Presentation</a></p>

<p><strong>Demo access:</strong> on the sign-in page, choose <code>Continue as guest</code>. No account needed; guest actions stay in a private sandbox.</p>

</div>

<br>

> SurpRice hears the mill before it stops: AI flags the drift, and the operator makes the call.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Live Deployment](#live-deployment)
- [Architecture Diagram](#architecture-diagram)
- [Tech Stack](#tech-stack)
- [Core Features](#core-features)
- [Getting Started](#getting-started)
- [Available Scripts](#available-scripts)
- [API Reference](#api-reference)
- [Firestore Data Model](#firestore-data-model)
- [Project Structure](#project-structure)
- [Case Study Coverage](#case-study-coverage)
- [Deployment](#deployment)
- [Security and Authentication](#security-and-authentication)
- [Health checks](#health-checks)
- [Environment Variables](#environment-variables)
- [References](#references)

## Project Overview

SurpRice is a full-stack predictive maintenance prototype for ASEAN SME rice factories. It combines live machine telemetry, Remaining Useful Life (RUL) prediction, anomaly change-point detection, maintenance scheduling, and a visual factory dashboard to help small and medium manufacturers reduce unplanned downtime.

SurpRice monitors rice production machinery such as huskers, milling units, conveyors, and palletizing equipment. Sensor readings are stored in Firebase Firestore, processed by a FastAPI backend, and converted into actionable health insights for the React dashboard.

The project is aligned with **SDG 9 Target 9.4** by supporting more resilient, efficient, and data-informed industrial operations for SMEs.

The system can:

- Predict machine Remaining Useful Life using a trained scikit-learn regression model.
- Detect machine degradation change-points from recent telemetry windows.
- Explain why risk is rising through top contributing features and plain-language reasons.
- Visualize live factory health through dashboard cards, charts, alerts, and a 3D digital twin.
- Schedule maintenance actions based on RUL and machine risk level.
- Simulate live IoT telemetry streams for demo and testing.
- Evaluate NASA CMAPSS FD001 when its data is supplied; generate the synthetic SME demo model only on explicit request.

## Live Deployment

Batch 6B. The Dashboard, Backend API and API Docs links are at the top of this page.

- Frontend: React on Vercel Hobby.
- API: FastAPI on Render Free (Singapore).
- Database and authentication: Firebase project `surprice-af34c` on Spark.

Current status and its evidence are kept in [PROGRESS.md](PROGRESS.md) (Batch 6B-Fix). In short: the deployment
works against the real Firebase project, but the free Firestore plan allows 50,000 document reads a day, and the
original read paths exhausted it within about an hour of one open workspace tab. Batch 6B-Fix cut the read cost of
the main views by roughly 8-20x and made quota exhaustion fail fast with an explanation instead of hanging.

Historical record: on 30 November 2026 the live permission verifier (`backend/verify_deployment.py`) passed its
checks across viewer, guest, operator and administrator roles; see [deployment notes](docs/DEPLOYMENT.md).

What the data is: factory machines run on **synthetic** telemetry from a generator (seeded once, then advanced on
demand); RUL comes from a model trained on synthetic data and is not field-validated. NASA CMAPSS and XJTU-SY are
public research datasets used offline for evaluation; no real bearing recordings are hosted in production. Nothing
in the live app is a measurement from physical plant equipment.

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

### Operator Workspace

The interface is a light industrial workspace built around one selection: the route `/:asset/:tab`. The sidebar asset tree (factory → line → machine), the 3D twin, search, breadcrumb, inspector and page all follow it.

- **Layouts:** twin + page + inspector, twin + page, page only, and twin only, with draggable (or keyboard-resizable) dividers, maximise/restore and close. Each page has its own default, and sizes persist per page in the browser.
- **Inspector:** RUL with its basis, health, degradation evidence, maintenance summary, and a form to recalibrate a machine's healthy reference.
- **Alerts:** derived only from backend evidence (critical or due-soon recommendations, detected degradation, bearing warnings).
- **Provenance tags:** every figure is tagged as synthetic demo data, NASA simulated benchmark, real measured lab data, or scripted scenario.
- Narrow windows hide the inspector and collapse the sidebar instead of squeezing panels. Phone widths are not a target.

Screenshots: [`docs/screenshots/batch-6ui/`](docs/screenshots/batch-6ui/).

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

#### Healthy references (`robust_cusum_v2`)

A window-start baseline cannot see degradation that began before the window: a step change that happened earlier looks perfectly stable. Since Batch 5B the detector works in one of two modes:

- **With a machine-specific healthy reference** (calibrated via `POST /api/machines/{id}/healthy-reference` from a period an operator confirms was healthy), every reading is compared with that reference, from the first one.
- **Without a reference**, a quiet window is reported as **Unverified**, or **Uncertain** if readings were already rising at its start (trend measured against detrended residual spread). It is never reported as Healthy.

Calibration refuses short windows, rising windows and windows that already contain a sustained shift. Spike suppression is unchanged.

`py backend/evaluate_changepoint_v2.py` writes [evaluation_v2.json](backend/reports/changepoint/evaluation_v2.json). Rules were fixed and checked on tuning seeds 0–59; the table shows held-out seeds 2000–2199 (200 runs per scenario, vibration + temperature):

| Scenario | Without reference | With healthy reference |
|---|---|---|
| Normal / isolated spikes | Unverified; 1 FP in 400 runs | Healthy; 0 FP |
| Gradual / sudden / gradual with missing readings | detected; 2 FP in 600 runs; delay 12 / 10 / 16 min median | detected; 0 FP; 12 / 10 / 16 min |
| Ramp that began before the window | detected, but 42 min after the window starts (200/200 late) | 10 min median |
| Step that happened before the window | 200/200 missed, but reported Unverified, never Healthy | 200/200 detected, 10 min |
| Throughput change, no degradation | 0 FP | 0 FP |

Load and energy were tested as extra evidence under a rule fixed beforehand: adopt only if they shorten delay without adding false positives. They shortened median delay by 3–5 minutes but caused false alarms in **every** throughput-change run (200/200 held-out), so they are not used. In this simulation degradation moves load and energy by construction; that coupling has not been measured on real machines.

The demo seed calibrates each machine from its first 40 seeded minutes, which are healthy by construction. On real equipment the calibration period must be confirmed by an operator.

### AI Advisor and Simulators

The simulators are parametric what-if tools: their outputs follow from assumed inputs, and the fixed baseline values are labelled as assumptions. The advisor is a scripted planning scenario with fixed demand and capacity curves; its suggestions are illustrative, marking one as reviewed is not saved, and real work orders are created only through Maintenance.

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

### CMAPSS v2: corrected features and inference-like validation

`py backend/cmapss_v2.py select` then `py backend/cmapss_v2.py robustness` (reports in [backend/reports/FD001_v2](backend/reports/FD001_v2/selection.json); model `backend/models/cmapss_fd001_v2.joblib`, cycles, not served). The design was fixed before any result:

- **Feature correction:** `machine_type_code` was `engine_id % 4` in the CMAPSS pipeline and is removed from all v2 features. The synthetic rice-machinery model keeps its real machine-type code. Missing sensors now propagate as missing values, imputed by a fitted imputer.
- **Untouched holdout:** 20 of the 100 training engines (seeded) are set aside before any selection and scored once.
- **Inference-like validation:** 5-fold GroupKFold on the other 80 engines. Each validation engine is cut at 5 seeded random cycles, and the model sees only the cycles up to each cut (at most 48).
- **Selection:** mean fold RMSE against uncapped labels over 48 configurations: factory-only vs factory + raw-sensor tail means and slopes × 2 Ridge and 2 GBR settings × 6 RUL caps. No official test labels are used.

Selected: factory + raw features, `GradientBoostingRegressor(depth=3, n=200)`, no cap, CV RMSE 25.75 ± 2.68. The best factory-only configuration scored 35.18 and the best Ridge 32.11. Capped targets did worse at every cap tried, because truncated validation covers the full RUL range (0–327 cycles).

| Evaluation | Points | MAE | RMSE | R² |
|---|---|---|---|---|
| Untouched holdout, selected v2 (20 engines × 5 cuts) | 100 | 21.32 | 32.70 | 0.780 |
| Untouched holdout, Batch 1-style factory GBR, no engine feature (comparison only) | 100 | 28.90 | 41.08 | 0.653 |
| *Official FD001 test, **exploratory** (labels already seen in Batch 5A)* | 100 | 18.46 | 26.83 | 0.583 |

**Robustness:** out-of-fold, 80 engines × 5 cuts = 400 points per setting, seed 23; perturbations are applied to raw sensors before feature extraction. Clean RMSE 25.89.

| Perturbation | RMSE | R² |
|---|---|---|
| 10% / 30% of cycles missing every sensor | 26.67 / 27.48 | 0.793 / 0.780 |
| One sensor ±6 std spike in 2% / 10% of cycles | 27.09 / 28.03 | 0.787 / 0.771 |
| Gaussian noise 0.5 / 1.0 × per-sensor std | 32.43 / 38.52 | 0.694 / 0.568 |
| Only the last 30 / 20 / 10 cycles observed | 30.95 / 38.10 / 57.95 | 0.721 / 0.578 / 0.023 |
| Calibration offset +1 std on every sensor | 32.65 | 0.690 |
| Linear drift reaching +2 std at the window end | 60.78 | −0.075 |

**Different degradation patterns and operating conditions:** official test sets never used before, labels used only for scoring.

| Test set | Engines | RMSE | R² | Mean residual |
|---|---|---|---|---|
| FD003: same condition, two fault modes | 100 | 80.69 | −2.80 | −52.3 |
| FD002: six operating conditions | 259 | 120.29 | −4.00 | −99.0 |
| FD004: six conditions, two fault modes | 248 | 116.33 | −3.55 | −96.9 |

The model does **not** generalise to an unseen fault mode or to unseen operating regimes; it overpredicts remaining life badly. Sustained drift and very short histories also break it. It is reasonably robust to missing cycles and isolated spikes. Engine-disjoint validation is the only "unseen machine instance" evidence available. The PHM08 score is reported in the JSON but grows exponentially with late errors at high RUL, so it is not meaningful under uniform truncation.

### External predictive-maintenance datasets

Assessed from the official UCI pages; neither was downloaded, because neither supports a compatible validation:

- [AI4I 2020](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset) (DOI 10.24432/C5HS5C, CC BY 4.0): 10,000 **synthetic** independent rows (air/process temperature, speed, torque, tool wear) with a binary failure label and five failure modes. No machine trajectories, timestamps or RUL label. It is a failure-classification task, so it cannot validate RUL regression or time-based change-point detection.
- [MetroPT-3](https://archive.ics.uci.edu/dataset/791/metropt+3+dataset) (DOI 10.24432/C5VW3R, CC BY 4.0): real metro-train air-compressor data, 1,516,948 readings (February–August 2020; the page states both 1 Hz and 0.1 Hz). It has 15 analogue/digital signals: pressures, motor current, oil temperature, no vibration. It is officially **unlabelled**, with four air-leak failure reports. Four failures from one compressor give no statistically meaningful RUL labels, and the signals do not match this pipeline's feature contract. It could support a later anomaly or change-point study that onboards its own signals, which would be detection validation, not RUL validation.

No compatible public RUL dataset for rice-mill machinery was found, so this release reports only the CMAPSS and simulation results above.

### Real measured bearing data (XJTU-SY)

Since Batch 5C, the app can monitor **real measured laboratory data**: run-to-failure vibration from the XJTU-SY rolling element bearing accelerated life tests. It is shown in the **Real Bearing Data** tab as a laboratory test-rig bearing, never as a rice-factory machine.

**Provenance (verified from the authors' own publications):**
- 15 LDK UER204 bearings in 3 operating conditions: 2100 rpm / 12 kN, 2250 rpm / 11 kN, 2400 rpm / 10 kN; 5 bearings each.
- Two PCB 352C33 accelerometers (horizontal, vertical) with a DT9837 acquisition unit.
- 25.6 kHz sampling; 32,768 samples (1.28 s) recorded **once per minute**; values in **g**.
- A test stops when the maximum amplitude on either axis exceeds 10× the maximum during normal operation.
- Lifetimes range from 42 to 2,538 minutes (Table 3 of Lei et al., *J. Mech. Eng.* 55(16), 2019, DOI 10.3901/JME.2019.16.001).
- Terms: the authors state the data are "publicly available" for validating prognostics algorithms and ask users to cite B. Wang, Y. Lei, N. Li, N. Li, *IEEE Trans. Reliability* 69(1):401–412, 2020, DOI 10.1109/TR.2018.2882682. The author has since published the dataset under **CC BY 4.0** (Zenodo record 24373802, Dec 2026), which allows redistribution with attribution. Raw data is still **not committed** (4.44 GB); only derived metrics and plots are, and imported assets store per-recording features with the attribution shown on the Real Bearing Data page.

**Acquisition (reproducible):**
1. From the authors' MediaFire folder (linked from https://biaowang.tech/xjtu-sy-bearing-datasets/ and the GitHub README), download `Data/XJTU-SY_Bearing_Datasets.part01.rar` … `part06.rar` (4.44 GB) into `backend/data/xjtu_sy/raw/`. Their SHA-256 hashes, as published by MediaFire, are in PROGRESS.md. The Dropbox mirror returned "shared link disabled" in November 2026.
2. Extract with any RAR5 tool that supports multi-volume archives into `backend/data/xjtu_sy/extracted/`. With only Windows' built-in `tar` (libarchive), concatenate the volumes and extract, then extract `part06.rar` on its own: libarchive could not cross the part05/part06 boundary. That leaves `Bearing3_4/1105.csv` unreadable; it is explicitly excluded and reported (see below).
3. Run `py backend/bearing_train.py`. It checks recording counts against Table 3 and requires exactly 32,768 finite samples per recording.

**Model and evaluation:** `backend/bearing_train.py` writes [evaluation.json](backend/reports/xjtu_sy/evaluation.json), [held-out RUL plots](backend/reports/xjtu_sy/held_out_bearings.png) and [health-indicator plots](backend/reports/xjtu_sy/health_indicator.png).
- **Features per recording:** RMS, std, peak, kurtosis, skewness, crest factor, spectral centroid and four band-energy fractions per axis.
- **History features:** RMS relative to the bearing's own first 10 recordings, rolling mean and maximum, log-RMS slope, and elapsed minutes. Only past recordings are used.
- **Labels:** remaining **accelerated-test minutes**, i.e. total recordings minus the recording's sequence number.
- **Candidates:** an age baseline (median training life minus elapsed time), a median-RUL baseline, two Ridge models and two GBR models.
- **Evaluation:** nested leave-one-bearing-out within each condition (selection only on the other four bearings), plus cross-condition tests (train on two conditions, test on the third).

**Data used:** all 15 bearings, 9,216 recordings, with **one recording excluded**. `Bearing3_4/1105.csv` straddles RAR volumes 5 and 6, and libarchive could not reassemble it (about 3,616 valid rows, then NUL bytes). It is listed in `UNREADABLE`, re-checked on every run, skipped without interpolation, and reported. Labels use each recording's own sequence number, so the gap does not shift them.

**Held-out results (accelerated-test minutes):** nested leave-one-bearing-out, every bearing scored from its 10th recording on.

| Condition | Bearings | Points | MAE | RMSE | R² | Mean MAE / life |
|---|---|---|---|---|---|---|
| 1 (2100 rpm, 12 kN) | 5 | 571 | 36.0 | 43.1 | −0.12 | 0.58 |
| 2 (2250 rpm, 11 kN) | 5 | 1,521 | 205.4 | 246.6 | −1.97 | 1.40 |
| 3 (2400 rpm, 10 kN) | 5 | 6,988 | 746.1 | 908.8 | −0.59 | 2.38 |

Inner selection picked "Median RUL" for 9 of 15 held-out bearings, the age baseline for 2, GBR for 3 and Ridge for 1. The learned vibration regressors did **not** reliably beat the simple baselines. With four training bearings per condition, and lifetimes varying 5–20× within a condition (condition 3: 114 to 2,538 minutes), these data do not support a useful RUL regression with this feature set. Per-bearing results and every candidate's held-out scores are in the JSON.

**Cross-condition** (train on two conditions, test on the third): R² −52.1 (test condition 1), −1.37 (condition 2) and −2.17 (condition 3). There is no cross-condition generalisation.

**Application model** `xjtu-sy-bearing-c1-v1` (condition 1 only; trained on Bearing1_1, 1_2, 1_4 and 1_5; Bearing1_3 never used):
- Inner leave-one-bearing-out selected the **age baseline**: CV RMSE 27.2, versus 40.6 for median RUL and about 60 for GBR. Its estimate is median training life (122.5 min) minus elapsed minutes and **does not use vibration**. The API and UI say so (`estimateBasis: "age"`).
- On Bearing1_3, held out: MAE 30.4, RMSE 31.7, R² 0.46.
- Other conditions return `unsupported`.

**Vibration health indicator (HI = RMS / own first-10 baseline):** the most useful real-data signal. HI ≥ 2 is first reached 11–427 test-minutes before failure on 14 of 15 bearings. On Bearing1_4 it is reached only at the failure recording. On three bearings (1_2, 2_2, 3_5) it is crossed in the first half of life. These are descriptive observations on 15 laboratory bearings, not a validated alarm policy.

Accelerated laboratory lifetimes (minutes at 10–12 kN) are **not** equivalent to rice-factory operating life, and no conversion is applied.

**Ingestion and replay:**
- `POST /api/bearing-assets/{id}/measurements/csv?sequence=&samplingRateHz=25600&unit=g` accepts one recording in the XJTU-SY CSV layout: a header row, then `horizontal,vertical` columns in g. `POST /api/bearing-assets/{id}/measurements` accepts the same as JSON.
- Recordings must arrive in order (`sequence` = last + 1). The wrong unit, sampling rate, sample count, malformed CSV or non-finite values are rejected with 422; nothing is converted or resampled.
- Each recording's features, source file and SHA-256 are stored in Firestore (`bearing_assets/{id}/records`); raw waveforms are not. Inference runs on recordings up to the current one only, and the asset never stores its lifetime or failure time.
- Replay with `py backend/replay_bearing.py --bearing-dir backend/data/xjtu_sy/extracted/XJTU-SY_Bearing_Datasets/35Hz12kN/Bearing1_3 --asset-id xjtu-bearing1-3 --condition 1 --until 130`. Every response labels the source "Real measured laboratory data — historical replay", not live monitoring. The ingestion endpoints require `INGEST_API_KEY` in the environment (sent as `X-Ingest-Key`), or `AUTH_MODE=local-dev` on the emulator.

**Degradation warnings (Batch 5D):** `py backend/bearing_warning_eval.py` writes [warning_evaluation.json](backend/reports/xjtu_sy/warning_evaluation.json). It reuses the cached features; no RUL model is retrained.

- **Detectors.** All causal, using only recordings up to the current one, on HI = worst-axis RMS divided by the median of the bearing's own first 10 recordings:
  - a sustained threshold: HI ≥ T for m consecutive recordings, with T ∈ {1.5, 2, 3, 4} and m ∈ {1, 3, 5};
  - a rolling median over 5 recordings ≥ T;
  - CUSUM on log HI (k ∈ {0.5, 1}, h ∈ {5, 10, 20}).

  Alarms latch until acknowledged.
- **What can be measured.** XJTU-SY gives each bearing's **experimental failure endpoint**, but **no independently labelled degradation-onset time**. Warnings are therefore scored against the endpoint:
  - lead time = failure minute minus the first alarm minute;
  - missed = no alarm before the last recording;
  - premature (a **proxy**, not a confirmed false alarm) = first alarm in the first half of life;
  - persistence = the share of recordings since the first alarm in which the condition held.
- **Selection rule, fixed beforehand.** Minimise missed + premature on the selection bearings; ties go to the larger median lead fraction. The "2× RMS" observation in Batch 5C came from looking at all 15 bearings, so only held-out results count.
- **Held-out results, leave-one-bearing-out** (select on 14, score the 15th). "HI ≥ 4 for 3 consecutive recordings" was chosen in 14 of 15 folds:

| Held-out outcome | Value |
|---|---|
| Warned before failure | 14 of 15 bearings |
| Missed | 1: Bearing1_4 (cage failure; HI never sustained ≥ 4) |
| Premature-proxy alerts | 3: Bearing1_2, 2_2 and 3_5 |
| Median lead | 52 test-minutes (range 8–175) |
| Median lead as a share of life | 0.19 (about 0.04 in condition 3, e.g. 18 of 2,496 minutes on 3_2) |
| Median persistence | 1.0 |
| Missed-rate 95% CI (exact) | 0.2%–31.9% |
| Premature-rate 95% CI (exact) | 4.3%–48.1% |

- **Leave-one-condition-out** (select on two conditions, test on the third). Missed / premature: condition 1, 1 / 1; condition 2, 0 / 2 (selection there chose HI ≥ 1.5); condition 3, 0 / 1.
- **Verdict.** The detector gives advance warning on most laboratory bearings, but with only 15 bearings the uncertainty is wide. Lead times are short relative to long lives. One failure mode (a cage failure) was missed, and some alerts fire early. It supports **inspection recommendations**, not dates, deadlines or validated limits.

**Maintenance workflow:**
- Recommendations come **only from the vibration evidence** (`degradationEvidence` in the API):
  - an active provisional warning yields "inspection recommended";
  - otherwise the advice is to continue monitoring;
  - insufficient data or a missing detector yields "review".

  The lifetime-baseline estimate never sets priority or a date. The application detector (`backend/models/xjtu_bearing_warning_v1.json`) was selected on the 14 bearings other than the replayed Bearing1_3.
- The page shows:
  - the measured healthy-baseline RMS and the latest RMS per axis in g, HI and its trend;
  - the warning status, first-alarm minute and persistence;
  - the rule, marked provisional and not a validated operating limit, with its held-out results;
  - a chart marking the threshold and the first alarm.
- An inspection needs `POST /api/bearing-assets/{id}/inspections` with an operator-chosen date and `operatorConfirmed: true`. It is allowed with or without a warning (a **manual** inspection), even when no reliable RUL exists. Each action stores its trigger (`vibration_warning` or `manual`), the evidence at scheduling and `date_source: operator_chosen`. It can be rescheduled and completed through the existing endpoints, with history persisted.
- The age model's output is presented as a **statistical lifetime baseline** (`estimateKind: statistical_lifetime_baseline`, `reliability: unreliable`), not as a vibration-based prediction.
- Temperature, load, speed and energy are not measured in this dataset and are shown as unavailable.

### Run the Backend

```powershell
npm run backend
```

The backend refuses writes without authentication (see **Security and Authentication**). For local work, either
run the Firebase Auth emulator and sign in with an emulator user, or set `AUTH_MODE=local-dev`, which is accepted
only together with `FIRESTORE_EMULATOR_HOST`.

### Local emulator stack (Firestore + Auth)

```powershell
npx firebase-tools emulators:start --only firestore,auth --project demo-surprice-local
```

Then, in another shell with `FIRESTORE_EMULATOR_HOST=127.0.0.1:8085`, `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`
and `FIREBASE_PROJECT_ID=demo-surprice-local`:

```powershell
py backend/seed.py
py backend/manage_users.py create --email operator@surprice.test --role operator
```

`create` reads the password from `SURPRICE_NEW_USER_PASSWORD` or prompts for it. Start the frontend with the
`VITE_FIREBASE_*` values from `.env.example` and `VITE_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`.

The end-to-end suite runs against that stack (it is skipped otherwise):

```powershell
$env:SURPRICE_EMULATOR_TESTS="1"; py -m unittest backend.tests.test_emulator_integration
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

### Optional Simulated Telemetry Stream

Run this in a separate terminal after Firebase is configured:

```powershell
npm run sensor:stream
```

The stream writes synthetic telemetry packets directly to Firestore (with the backend's own credentials, not through the API) and refreshes predictions. The readings are simulated, not measurements from physical equipment.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Vite frontend development server. |
| `npm run backend` | Starts the FastAPI backend on `127.0.0.1:8000`. |
| `npm run model:train` | Evaluates FD001 and saves a separate cycle-based candidate and report; requires CMAPSS data. |
| `npm run model:train:synthetic` | Explicitly trains the synthetic dashboard demo model and reports simulated-hour metrics. |
| `npm run firebase:seed` | Seeds Firestore with machine, telemetry, prediction, and model data. |
| `npm run sensor:stream` | Writes simulated (synthetic) telemetry updates to Firestore. |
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
| `GET` | `/api/bearing-assets` | Real measured bearing assets with source, sensors, model, condition, calibration, latest estimate and recommendation. |
| `GET` | `/api/bearing-assets/{asset_id}` | One bearing asset, including its per-recording feature history and inspection actions. |
| `POST` | `/api/bearing-assets/{asset_id}` | Register a bearing asset (`condition` 1–3, `dataSource`). |
| `POST` | `/api/bearing-assets/{asset_id}/measurements` | Ingest the next recording as JSON (`sequence`, `samplingRateHz` 25600, `unit` `g`, 32,768-sample `horizontal`/`vertical`). |
| `POST` | `/api/bearing-assets/{asset_id}/measurements/csv` | Ingest the next recording as a raw XJTU-SY CSV body (`?sequence=&samplingRateHz=&unit=`). |
| `POST` | `/api/bearing-assets/{asset_id}/inspections` | Record an operator-chosen inspection date (`operatorConfirmed: true` required); then reschedule and complete via the maintenance action endpoints. |
| `POST` | `/api/machines/{machine_id}/healthy-reference` | Calibrate the machine's healthy reference from `{start, end}` ISO timestamps of an operator-confirmed healthy period; 422 if the window is too short, rising or shifting. |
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
│   │   ├── digitalTwin
│   │   ├── layout
│   │   ├── workspace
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
| Dashboard visualization | `src/pages/Monitoring.jsx` renders health, telemetry, RUL and degradation evidence inside the workspace shell (`src/components/layout/MainLayout.jsx`). |
| Digital twin interface | `src/components/digitalTwin` and `src/components/stage` provide the factory visual layer. |
| Maintenance decision support | `/api/maintenance/{machine_id}/schedule` creates RUL-based maintenance actions. |
| SME scalability | Firestore collections and machine profiles support adding more machines and lines. |

## Deployment

Free-tier deployment (Vercel frontend, Render API, Firebase Firestore and Authentication) is described step by step in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), including limits, secrets handling, safe data initialisation, the guest
sandbox, on-demand simulation, real-data import and rollback.

## Security and Authentication

- **Identity:** Firebase Authentication. The browser signs in (email/password, or anonymous guest) and sends the
  Firebase ID token as `Authorization: Bearer`. The backend verifies it with the Admin SDK on every write.
- **Roles** (Firebase custom claim `role`, set with `backend/manage_users.py`):

  | Role | Can do |
  | --- | --- |
  | viewer (signed-in account without a role) | read everything |
  | guest (always for anonymous sign-in) | read everything; run capped demo simulations; try maintenance and inspections in a private sandbox |
  | operator | schedule, reschedule and complete maintenance; record inspections; calibrate healthy references |
  | admin | operator rights plus telemetry and bearing ingestion and manual prediction runs |
  | ingestion key (`X-Ingest-Key`) | telemetry and bearing ingestion only |

- Reads are public. Every write is checked server-side; the UI only mirrors the role the backend reports
  (`GET /api/session`).
- Maintenance visibility: shared maintenance plans are visible to everyone. A guest's sandbox actions are visible
  only to that guest (by Firebase uid), expire after 24 hours, never block or change the shared plan, return 404 to
  anyone else, and guests cannot change shared plans (403).
- GET requests never write to Firestore. A machine without a stored prediction is shown as "No prediction"; only
  authorised writes (telemetry ingestion, simulation, scheduling) compute and store predictions.
- Maintenance actions, history events and calibrations record who performed them.
- Writes are rate-limited per actor, request bodies are capped, CORS allows only the origins in `CORS_ORIGINS`,
  and errors never return stack traces or configuration details.
- `firestore.rules` denies all direct client access; only the backend (Admin SDK) touches Firestore.
- Service-account credentials stay on the backend and outside the repository. `VITE_FIREBASE_*` values are public
  web-app identifiers, not secrets.
- `backend/seed.py` resets data only on the emulator, or on a real project when `--confirm-project <id>` names it;
  `--if-empty` seeds a new database without deleting anything.

Authentication is configured against the real Firebase project `surprice-af34c` (email/password and anonymous
sign-in) and was verified live on 30 November 2026; the emulator suite covers the same rules for local development.

## Health checks

- `GET /api/health`: liveness (the process is serving).
- `GET /api/ready`: readiness. 200 when Firestore is reachable and the RUL model is installed; otherwise 503 with
  the failing check (`database_quota_exceeded`, `database_unavailable`, `database_access_denied`,
  `database_not_configured`). The backend starts without a database and reports it here instead of crashing.
- Every Firestore call makes one bounded attempt (5 s reads, 10 s writes) with SDK retries disabled, so an exhausted
  quota returns 503 in well under a second instead of hanging. Read endpoints share a 30 s in-process snapshot
  (`READ_CACHE_SECONDS`) that every write clears.

## Environment Variables

Placeholders for every variable are in `backend/.env.example` (backend) and `.env.example` (frontend).

| Variable | Required | Description |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | Yes | Firebase project ID used by the backend. |
| `FIREBASE_CREDENTIALS` | Yes for real Firebase | Path to the service-account JSON, kept outside the repository. |
| `FIRESTORE_EMULATOR_HOST` | Optional | Firestore emulator host, for local emulator workflows. |
| `FIREBASE_AUTH_EMULATOR_HOST` | Optional | Auth emulator host; the backend then accepts emulator-issued tokens. |
| `AUTH_MODE` | Optional | `firebase` (default) or `local-dev` (emulator only: unauthenticated requests act as admin). |
| `INGEST_API_KEY` | Optional | At least 32 characters; enables `X-Ingest-Key` for replay and telemetry feeders. |
| `CORS_ORIGINS` | Production | Comma-separated exact frontend origins. Wildcards are rejected. |
| `MAX_REQUEST_BYTES`, `WRITE_RATE_PER_MINUTE`, `INGEST_RATE_PER_MINUTE` | Optional | Request size and write-rate limits. |
| `VITE_API_BASE` | Production | Frontend API base URL. Defaults to `http://127.0.0.1:8000/api`. |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | For sign-in | Firebase web-app identifiers. Without them the frontend offers only a read-only preview. |
| `VITE_FIREBASE_AUTH_EMULATOR_HOST` | Optional | Use the Auth emulator from the frontend. |

## References

- NASA CMAPSS Turbofan Engine Degradation Simulation Dataset
- UCI MetroPT-3 Dataset
- UCI AI4I 2020 Predictive Maintenance Dataset
- United Nations Sustainable Development Goal 9
