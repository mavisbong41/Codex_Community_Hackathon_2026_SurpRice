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

## Machine profiles

Machine types, production lines and the demo machine instances live in [`config/machine_profiles.json`](config/machine_profiles.json). They are validated at load by `app/profiles.py`: unique `modelTypeCode`, positive `baseRulHours`, complete demo telemetry, and every demo machine on a registered type and line. Set `SURPRICE_MACHINE_PROFILES` to use another file. A machine whose `type` is not registered **fails closed**: predictions raise an error instead of being scored as another type.

### Sensor requirements

Every machine must send one reading per minute to `POST /api/machines/{id}/telemetry`, using these fields:

| Field | Unit | Used for |
|---|---|---|
| `temp` | °C | RUL features, degradation detection |
| `vibration` | mm/s RMS | RUL features, degradation detection |
| `load` | % of rated load | RUL features only |
| `energy` | kWh per interval | RUL features only |
| `speed` | type-specific `speedUnit` | display only |

Missing readings are allowed. Detection needs at least 40 valid readings in its 180-minute history, or 10 when the machine has a healthy reference. Load and energy were evaluated as degradation evidence and rejected: they move with throughput and raised false alarms in every simulated throughput-change run (`reports/changepoint/evaluation_v2.json`).

### Register another machine of an existing type

1. Create `machines/{id}` in Firestore with `line_id`, `type` (a registered type), `name` and `rated_speed`, or add it to `demoMachines` for the demo seed.
2. Start sending telemetry.
3. Once at least 30 minutes of readings from a period the operator confirms was healthy exist (for example, after commissioning or a completed overhaul), calibrate the machine:

   `POST /api/machines/{id}/healthy-reference` with `{"start": "<ISO ts>", "end": "<ISO ts>"}`

   The backend rejects windows that are too short, already rising, or contain a sustained shift (HTTP 422). Until a reference exists, the degradation status is **Unverified**, never Healthy. Recalibrate after major repairs or sensor replacement.

### Register a new machine type

Adding a type to `types` (with `label`, `modelTypeCode`, `baseRulHours`, `speedUnit`, `demoTelemetry`) is not enough to score it. The hour-based dashboard model uses `modelTypeCode` as a feature and was trained only on codes 0–3, so a new type needs:

1. Run-to-failure or maintenance-labelled telemetry for that type (the demo model is synthetic; see the root README).
2. Retraining with `py backend/train_model.py --dataset synthetic` or a real-data equivalent that includes the new code, and re-evaluation.
3. Its own operating thresholds. `baseRulHours` and the Healthy/Watch/Impaired thresholds of 96 and 180 hours are demo assumptions, not calibrated values.

RUL unit safeguards are unchanged. The CMAPSS models (`cmapss_fd001_regressor.joblib`, `cmapss_fd001_v2.joblib`) predict **cycles** of a simulated turbofan. They are never served for rice machinery and are never converted to operating hours.
