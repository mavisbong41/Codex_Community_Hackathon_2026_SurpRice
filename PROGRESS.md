# SurpRice improvement progress

## Free-floor placement and real bearing data in production (5 Dec 2026)

### Machine placement (`d26d276`)

- Cause: placement accepted only three fixed bays with type restrictions and ±0.2 m offsets, so visibly free floor
  was rejected. A first fix using whole-mesh bounding boxes still over-blocked, because many meshes in the factory
  model are merged groups (up to 7.7 × 3.6 m boxes) covering the aisles.
- Now: obstacles are the floor footprints of every triangle above 8 cm in the model (370k triangles, ~150 ms once),
  for all three lines, grown by 20 cm clearance on a 0.25 m grid. The floor is the scene plane plus each line's model
  floor (x up to 16.9 m). Any machine type fits wherever its whole footprint is on the floor and clear.
- Production check (Vercel `d26d276`), all four types by real mouse: placed on open floor (husker x 5.25/z 5.25,
  milling 3.75/5.50, conveyor 4.75/5.50, palletizer 4.25/5.00); clicks on equipment did not move or place the machine;
  a click past the floor edge was refused (husker; the canvas sweep showed the off-floor state for the others); the
  route never changed. Valid centres per type: palletizer ~1.8k, conveyor ~2.4k, husker ~2.7k, milling ~3.1k.

### Real bearing data (`6c19a3e`, `8c64ee3`)

- Licence: the authors' repository makes XJTU-SY publicly available with a citation request; Zenodo record 24373802
  (creator Biao Wang, 19 Nov 2026) publishes it under CC BY 4.0, which permits redistribution with attribution. Only
  the uploader's name, not identity, could be checked. Raw recordings remain uncommitted.
- Attribution stored with the asset and shown on the page: providers, paper citation, CC BY 4.0 link, dataset source,
  and "per-recording features; raw waveforms are not stored".
- Reads: records are immutable and strictly ordered, so a per-process cache keyed by the asset's `last_sequence`
  replaces re-reading the whole history on each ingest (~10.6k reads for 145 recordings before) and each page view
  (~145 before). Duplicate imports: a second asset from an already imported source folder is rejected; re-sent
  sequences were already rejected, so an interrupted replay resumes safely.
- Import: XJTU-SY Bearing1_3 recordings 1–145 replayed into production asset `xjtu-bearing1-3` with the Render ingest
  key, entered at a hidden terminal prompt by the owner and held only in that process. All 145 accepted.
- Production result, identical to the emulator run: 145 consecutive records, provisional vibration warning since
  test-minute 134 (HI ≥ 4.0 for 3 recordings), persistence 1.0, HI 5.22, inspection recommended (`dueSoon`); lifetime
  baseline 0 test-minutes marked unreliable. The Real Bearing Data page shows the evidence, HI/RMS/kurtosis charts
  with the threshold and warning marker, the baseline, sensors, attribution and the guest-sandbox inspection form;
  no console errors. API detail and list answer in ~0.2 s.
- Not verified: Firestore read counts in the Firebase console (owner sign-in); the duplicate-registration refusal
  against production (covered by tests; needs the ingest key). No inspections or other shared records were created.

## Batch 6B-Fix — Production Reliability and Database Optimisation (complete; production verified 5 Dec 2026)

### Root cause (confirmed)

Production requests to `/api/ready`, `/api/machines`, dashboards, the maintenance overview and even single-document
reads hung for 20-120 s or longer. Evidence, 30 Nov 2026:

- Render metrics during the hangs: CPU 0.002-0.006 of the 0.15 limit, memory 170-210 MB of 512 MB. The process was
  idle, waiting on Firestore, not starved.
- The same reads made directly against project `surprice-af34c` with one bounded attempt and no SDK retry: the first
  few succeeded in 0.1-0.6 s, then every read returned `429 Quota exceeded` (`ResourceExhausted`) within 0.05 s.
- Which endpoint hung varied from call to call (for example `/demo/simulation`, a single-document read, hung once and
  answered in 0.8 s later), consistent with a project-wide quota, not a slow query.
- The deployed code used the Firestore SDK's default retry policy, which retries `RESOURCE_EXHAUSTED` with back-off
  for up to its full deadline. That turned an immediate quota error into a long silent hang.

Why the quota ran out: the Spark plan allows 50,000 document reads a day. Measured on a production-sized double
(`backend/tests/read_budget.py`), one maintenance overview cost 771 reads and one factory dashboard 888. The main
causes were 60 telemetry documents per machine to show the latest values, each prediction read twice, and health
rebuilt once per line. The workspace polled the overview every 60 s per open tab, about 46,000 reads an hour, so one
open tab could exhaust the day's quota in about an hour. Earlier verification and simulation sessions added to it.
The exact per-client split is visible only in Firebase Console → Firestore → Usage, which requires the owner's sign-in.

Not the cause: the Render free tier itself. Cold starts are real (27 s to first `/health` after sleep, 13 s to the
first database read) but separate. Warm requests that reached Firestore before the quota ran out answered in about
0.2 s.

### Fixes

| Commit | Change |
| --- | --- |
| `c4291d7` | Every Firestore read and write makes one bounded attempt (5 s reads, 10 s writes, SDK retry disabled). Quota, timeout, access and configuration failures map to 503 with a reason code (`database_quota_exceeded`, `database_unavailable`, `database_access_denied`, `database_not_configured`), also in `/api/ready`. Read endpoints share one snapshot of machines, latest predictions and latest readings, cached in-process for 30 s (`READ_CACHE_SECONDS`) and cleared by every write; sandbox-visible actions are never cached. GET requests no longer compute and store a prediction when none exists; they return an explicit "No prediction" record, and only authorised writes persist predictions. Includes a fix to a pre-existing uncommitted `RetryError` import that would have crashed startup. |
| `2cc5f97` | Stop tracking 7 committed `__pycache__` files (`.gitignore` already excludes them). |
| `7d109fd` | Frontend: 30 s timeout on every API call; the backend reason code is preserved; one shared notice explains cold start, quota, database and permission failures, with Retry and automatic back-off, and no substitute values. Shared data refreshes every 5 minutes instead of every minute, pauses in hidden tabs, and keeps the last good data marked as such. "No prediction" status replaces a misleading "Offline". |
| `e599252` | README, DEPLOYMENT and PROGRESS corrected (see Documentation). |

### Measured read cost (same production-sized double, before → after)

| Request | Before | After, cold | After, within 30 s cache |
| --- | --- | --- | --- |
| Maintenance overview | 771 | 39 | 3 |
| Factory dashboard | 888 | 96 | 60 |
| Line dashboard | 336 | 96 | 60 |
| Machine dashboard | 124 | 96 | 60 |
| Machine health | 62 | 36 | 0 |
| `/api/machines` | 12 | 12 | 0 |

With 5-minute polling, an open workspace tab now costs about 39 reads per 5 minutes (~470 an hour) instead of
~46,000 an hour. `backend/tests/test_read_budget.py` pins these budgets.

### Production latency (live, before → after deploy of `e599252`)

| Request | Before (hung, quota exhausted) | After (quota still exhausted) |
| --- | --- | --- |
| `/api/dashboard/overall`, `/api/dashboard/line3-palletize`, `/api/maintenance/overview` | timed out at 120 s | 503 `database_quota_exceeded` in 0.13-0.16 s |
| `/api/machines` | 0.29 s once, then timed out at 60 s | 503 in 0.20 s |
| `/api/ready` | 13 s (first) | 503 with `detail: database_quota_exceeded` in 0.19 s (first call on the new instance 10 s) |
| `/api/health`, `/api/session` | 200 (27 s on cold start) | 200 in 0.11-0.14 s |

### Verification

- Automated: backend 146 tests OK (5 emulator-only skipped), including new tests that GET endpoints never write
  even when no prediction is stored, that read budgets hold, that writes clear the cache, and that quota exhaustion
  returns a fast 503 with retries disabled. Frontend 40/40, ESLint clean, production build OK.
- Local browser (emulator-backed backend): with the API down, the workspace showed "Backend not responding yet" with
  Retry and automatic retry. After the backend started at 14:46:19 UTC, Monitoring recovered by 14:46:52 and the
  top bar by 14:47:16, without a reload.
- Production (Render `e599252` live, Vercel `e599252` READY): `/api/health` and `/api/session` correct; every
  database-backed endpoint returns the explicit quota 503 fast; the live site, signed in as an anonymous guest,
  shows "Database daily limit reached" on Welcome and in the workspace with Retry, no endless loading and no
  fabricated values; the 3D twin still renders.
- Data integrity: this batch created no maintenance records, ran no simulation and made no Firestore writes in
  production. The only production-side effect was one anonymous Firebase Auth sign-in for the browser check.
- Security: authentication and authorisation code unchanged; no secrets, key paths or attribution in commits.

### Closing production verification (5 Dec 2026, read-only)

Deployed revision on both hosts: `834399e` (Render live, Vercel production READY); `origin/main` = local `main`.
No writes, no simulation and no maintenance actions were made; one anonymous guest sign-in was used for the browser.

- Cold start: first `/api/health` after sleep 48 s, first `/api/ready` 12.7 s. Warm: every endpoint below 0.67-0.85 s.
- `/api/ready`: `ready`, database ok, RUL model ok.
- `/api/machines`: 12 machines across line1-line3.
- `/api/dashboard/overall`: status emergency, factory health 76, worst RUL 15 hours from Line 3 Palletizing Robot 03,
  model `SurpRice-RUL-GBR-v2`, 60 telemetry readings (latest 30 Nov 09:56 UTC, the last on-demand simulation).
- `/api/dashboard/line3-palletize`: Impaired, RUL 15 hours, 60 readings.
- `/api/maintenance/overview`: 12 machines, all with stored predictions; priorities critical and planned; the shared
  operator action on line1-conveyor persisted as completed with scheduled → rescheduled → completed history and its
  actor; no sandbox record visible publicly.
- `/api/bearing-assets`: `[]` (no recordings hosted, by design). `/api/demo/simulation`: 0 runs today, 8 left.
- Browser (production, guest): Welcome shows the guest sandbox role and 2 Critical / 10 Normal; Monitoring shows the
  3D twin, 60 readings, RUL 15 h and "API connected" with no error; Maintenance shows the persisted history with
  "by deploy-verifier" and the guest sandbox notice; Real bearing data shows the explained empty state; Simulators
  and Advisor show their simulation/scenario labels.
- Automated: backend 146 OK (5 emulator-only skipped), frontend 40/40, ESLint clean, build OK. `npm audit` could not
  be re-run (registry connection reset); it last reported 0 vulnerabilities on 30 Nov.
- Minor cosmetic issue found: for about a second while shared data first loads, the sidebar labels each line
  "Offline" instead of a neutral loading state.

### Remaining limits

- The free Firestore quota still caps total traffic: roughly 1,000-1,300 cold dashboard views, or many more cached
  ones, per day. Heavy public use would need a paid plan, which was not purchased.
- The read cache is per process; it is correct for the single Render instance, but several instances would each
  keep their own 30 s view.
- Cold starts after 15 minutes idle remain (about 30 s observed here); the UI now explains them.
- Real bearing data is still not hosted; the synthetic RUL model is not field-validated.


## Batch 6B — Public Cloud Deployment (complete; stabilised and verified in Batch 6B-Fix above)

### Checkpoint

- Deployment configuration and live deployment are complete: Vercel frontend
  `https://surprice-tau.vercel.app`, Render backend `https://surprice-api-cn17.onrender.com`, Firebase project
  `surprice-af34c`.
- Latest production check (30 Nov 2026): frontend, API liveness and readiness returned HTTP 200; database and model
  readiness passed. The reusable verifier passed 24/24 live checks for viewer, guest, operator and admin boundaries,
  unauthorized writes, guest isolation, persisted maintenance history, and sandbox schedule/reschedule/complete.
- Existing completed shared verification action by `deploy-verifier` was read back; no duplicate shared plan or demo
  simulation was created in this session. Five unique temporary identities and the guest sandbox record from this
  run were removed; follow-up inspection found zero remaining Batch 6B temporary identities or sandbox records.
- Automated verification: 141 Python tests passed (five emulator-only tests skipped), 37 frontend tests passed,
  ESLint and production build passed. The existing large 3D vendor chunk warning remains.
- Security review: only the verifier and documentation changed; no secret or personal file path is staged. The
  verifier uses unique temporary identities and checks sandbox ownership before deleting its own record.
- Latest verified commits: `36fae0d` (production CSS), `2b30e37` (safe live permission verifier),
  `8b1d1fa` (production results and limits), `a6d747c` (progress note). Correction: the earlier note that the push
  was pending GitHub authentication is outdated. At the start of Batch 6B-Fix, `origin/main` was already at `a6d747c`,
  so those commits had been pushed normally.
- Remaining limits: real bearing ingestion/inspection requires suitable redistribution permission and authorized
  ingestion credentials. Production has no bearing assets. Cold-start latency and full browser retry recovery were
  not measured in this warm-service session. The synthetic RUL model is not field-validated.
- Superseded: production was later found to exhaust the Firestore free read quota; see Batch 6B-Fix.

### Architecture and costs

- Frontend: Vercel Hobby (free, non-commercial). Backend: Render free web service (512 MB, 0.1 CPU, sleeps after
  15 min idle, ~1 min wake). Database and sign-in: Firebase Spark (Firestore 50k reads / 20k writes per day).
  No paid service is required; none was purchased.
- Measured backend memory: ~200 MB with all models loaded.

### Done

- Demo access model (`6e6b6d7`, `e7dda9e`): anonymous guests are a `guest` role. They can read everything, run
  on-demand simulation sessions, and try maintenance and inspections in a private sandbox: records visible only to
  their uid, expire after 24 h, never block or change the shared plan, untouchable by others (404) and unable to
  touch shared actions (403). Signed-in viewers stay read-only; operators and admins unchanged.
- Cloud demo telemetry (`6e6b6d7`): `POST /api/demo/simulation` generates synthetic readings server-side, continuing
  each machine's seeded behaviour (seed output verified identical), and runs the RUL model. Shared cooldown (300 s),
  daily cap (8 runs) and per-run cap (15 min), persisted in Firestore. No background process; ~2.2k reads and
  ~160 writes per 10-minute run. UI control on Monitoring.
- Deployment config (`db411ef`): `render.yaml` (free plan, Singapore, `uvicorn` on `$PORT`, `/api/health` liveness,
  service account as a Secret File, generated `INGEST_API_KEY`, dashboard-set `FIREBASE_PROJECT_ID`/`CORS_ORIGINS`);
  `vercel.json` (SPA fallback, immutable asset caching, security headers); `requirements-runtime.txt` (no matplotlib;
  verified in a clean environment: app imports, both model artifacts load).
- Production builds without `VITE_API_BASE` report the missing configuration instead of calling localhost.
- Docs (`88f615d`): `docs/DEPLOYMENT.md`.
- Real bearing data: not hosted (no redistribution licence stated). Import via `replay_bearing.py` with the
  ingestion key against the deployed API; empty state explains this.

### Verified locally (emulators)

- Backend tests 141 OK (5 emulator tests skipped by default); frontend tests 37/37; ESLint clean; build OK.
- Browser: guest sign-in → "Guest sandbox" role; simulation advanced the telemetry window by 10 minutes with model
  inference and enforced the shared cooldown; guest scheduled maintenance into the sandbox with notice and tag.

### Earlier setup checklist (completed before the 30 Nov production checkpoint)

1. Create the Firebase project, enable Email/Password and Anonymous sign-in, register a Web app, generate a service
   account key (keep it private).
2. Render: create the Blueprint service from `render.yaml`; upload the key as Secret File
   `firebase-service-account.json`; set `FIREBASE_PROJECT_ID` and `CORS_ORIGINS`.
3. Seed with `seed.py --if-empty`; create operator accounts and assign roles.
4. Then: Vercel project with `VITE_*` env, CORS/authorized domains, and production verification.


## Batch 6A — End-to-End Verification, Security and Production Readiness (complete)

### Scope

- No new datasets, no retraining, no new models. ML evaluation results and documented limitations are unchanged.
- Started from `ea1b9c2` (Batch 6UI). All pages, routes, forms, API endpoints and scripts were reviewed.

### Audit findings

| Area | Finding | Resolution |
| --- | --- | --- |
| Authentication | Login was a browser-only gate; every write endpoint was unauthenticated. | Firebase ID-token auth with roles (`a726998`, `a6d064e`). |
| CORS | Hardcoded localhost origins with `allow_credentials`. | `CORS_ORIGINS` env, exact origins only, no cookies (`8c1f883`). |
| Maintenance | Past dates accepted server-side; duplicate active plans allowed; no concurrency guard. | Past/far-future dates rejected, one planned action per asset (409), optimistic concurrency (`d728b69`). |
| Model | A missing model artifact silently switched to a heuristic RUL. Artifact reloaded on every prediction; absolute path exposed. | 503 instead of a fallback, writes refused before storing, artifact cached (`56b47f2`). |
| Startup | Missing Firebase config crashed the backend. | Starts and reports via `/api/ready`; 503/500 without internal details (`8c1f883`). |
| Seed | `seed.py` deleted collections in whatever project was configured. | Reset only on the emulator or with `--confirm-project`; `--if-empty` (`ae6650d`). |
| Twin | Warning beacon hardcoded to Line 3 palletizer; decorative "AI path" overlay; mock telemetry panel. | Beacons from backend status; overlay and mock modules removed (`8d0dce5`). |
| Assistant | Scripted "AI" chat: fixed root-cause text, hardcoded confidences, invented 7-day drift, "live AI monitoring". | Replaced with a rule-based briefing from the dashboard API (`e129e21`). |
| Anomaly drill | Hidden scripted scenario with fixed "AI root cause" and confidence values; emergency-stop and contact buttons only waited one second. | Removed (`7d5f909`). Real alerts come from backend evidence. |
| AI Quick Deploy | Claimed to reconfigure all 12 machines, with a timed fake progress bar and no backend. | Removed (`7d5f909`). |
| Dependencies | `npm audit`: 11 advisories (9 high), including react-router. | 0 advisories (`d6d118f`). |
| Performance | One 2 MB JavaScript bundle loaded on the sign-in page. | Lazy pages and twin; sign-in ~67 kB gzipped (`d44115f`). |

Reviewed and unchanged (already accurate): Monitoring, Maintenance, Real bearing data, healthy-reference
calibration, Simulators and Advisor (labelled assumptions/scenario since 6UI), search, alerts, chronological bearing
ingestion, CSV export (formula-safe since 6UI).

### Authentication and authorization

- Firebase Authentication in the browser (email/password and anonymous guest); ID token sent on every request.
- Backend verifies the token with the Admin SDK. Role from the `role` custom claim (`backend/manage_users.py`):
  viewer (default and always for anonymous guests), operator (maintenance, inspections, calibration), admin
  (plus ingestion and manual prediction runs). `X-Ingest-Key` (`INGEST_API_KEY`, ≥32 chars, constant-time compare)
  grants ingestion only. Reads are public.
- `AUTH_MODE=local-dev` (unauthenticated = admin) is refused unless `FIRESTORE_EMULATOR_HOST` is set.
- Actions, history events and calibrations store the actor (`uid`, `role`, `label`, `provider`); the UI shows
  "by <user>" in history.
- UI: role tag from `/api/session`; write forms disabled with an explanation for read-only users. Builds without
  Firebase settings offer only an explicit read-only preview.
- Per-actor write rate limits (60/min, ingestion 600/min), 4 MB body cap (413), measurement arrays ≤ 65,536,
  text length limits, security headers, deny-all `firestore.rules` for direct client access.
- Status: verified against the Firebase Auth emulator only. **Not verified against a real Firebase project; not
  claimed production-ready.**

### Verification

- Backend unit and HTTP tests: 137 run, OK (the 5 emulator tests are skipped in the default run).
- Emulator integration (`backend/tests/test_emulator_integration.py`, `SURPRICE_EMULATOR_TESTS=1`): 5/5 OK against
  the backend in `AUTH_MODE=firebase` with Firestore + Auth emulators and emulator-issued tokens: readiness, roles,
  401/403 for missing, forged, anonymous and viewer tokens, operator schedule → 409 duplicate → reschedule →
  complete → 422 repeat, telemetry ingestion with real model inference, chronological bearing ingestion.
- Synthetic workflow: telemetry (ingest key) → Firestore → features → GBR inference → degradation → dashboard →
  recommendation → operator action → history with actor.
- Real-data workflow: 145 XJTU-SY Bearing1_3 recordings replayed through the API with the ingestion key (401
  without it) → features → health indicator → provisional warning at test-minute 134 → inspection recommended →
  inspection rejected without operator confirmation (422) and for a guest (403) → recorded by the operator →
  persisted. Lifetime baseline returned with `reliability: unreliable` in accelerated-test minutes.
- Persistence: actions, history, actor and bearing records survived a backend restart. Browser refresh on a deep
  link keeps the route, the restored Firebase session and the data. Emulator-restart persistence was not verified
  (export failed on a short temp path); the emulator is in-memory test infrastructure.
- Browser: guest sees read-only tag and disabled forms; operator sign-in through the Auth emulator enables them;
  schedule from the UI records "by operator@surprice.test"; briefing shows real values; all pages load lazily.
- Frontend tests 37/37, ESLint clean, production build OK, `npm audit` 0.
- All writes went to emulator project `demo-surprice-6a`; no real Firebase project was touched.

### Deployment requirements identified (for Batch 6B)

- Backend: Python 3.11+ with `backend/requirements.txt` (scikit-learn pinned to 1.7.2 to load the artifacts;
  matplotlib is needed only by training/evaluation scripts). Start: `uvicorn backend.app.main:app --host 0.0.0.0
  --port $PORT`. Health check `/api/ready`. Env: `FIREBASE_PROJECT_ID`, service-account credentials as a secret file,
  `CORS_ORIGINS`, optional `INGEST_API_KEY`.
- Model artifacts are tracked in Git (`backend/models/`, under 1 MB total), so startup needs no download or
  training. `rul_regressor.joblib` is trained on the synthetic generator. The CMAPSS artifacts derive from NASA's
  public-domain data. `xjtu_bearing_c1_v1.joblib` and `xjtu_bearing_warning_v1.json` hold statistics derived from
  XJTU-SY, which has no stated redistribution licence: review before publishing them in a public deployment.
- Raw XJTU-SY data (4.44 GB) stays out of the deployment. The app works with no bearing asset imported; a deployed
  demo needs either permission to host a few recordings or operator-supplied recordings via `replay_bearing.py`.
- Frontend: static Vite build; `VITE_API_BASE` and `VITE_FIREBASE_*`; SPA fallback to `index.html` for deep links.
- Firebase: a dedicated project with Email/Password and Anonymous sign-in enabled, `firestore.rules` deployed,
  first seed with `seed.py --if-empty`, roles via `manage_users.py set-role --project-id <id>`.
- The rate limiter is per process; multiple backend instances would each apply their own limit.
- The Three.js chunk is still ~350 kB gzipped (loaded only with the twin).

### Next steps for Batch 6B

1. Create a dedicated Firebase project; enable Email/Password and Anonymous sign-in; deploy `firestore.rules`.
2. Decide whether the XJTU-derived bearing artifacts may be published; otherwise exclude them from the public build.
3. Add hosting config (backend service with `/api/ready` health check; static frontend with SPA rewrites).
4. Configure secrets in the host (service account, `INGEST_API_KEY`, `CORS_ORIGINS`) and frontend env.
5. Seed with `--if-empty`, assign operator/admin roles, and decide the guest model for public evaluators.
6. Re-run `test_emulator_integration.py` against the deployed URL (set `SURPRICE_API`) and browser-verify it.


## Batch 6UI — Professional Industrial UI/UX Redesign (complete)

### Scope

- Frontend only. No backend business logic, model, API contract or Firestore schema changes; no retraining.
- Every page was redesigned around one design system and one multi-panel workspace shell.
- Fabricated or decorative figures were removed or relabelled; every figure shows where it comes from.

### Design system (`528e3b3`)

- `src/styles/theme.js`: light industrial tokens. Teal brand accent; status colours (normal/warning/critical/unit review) used only for status; per-line identity colours; data-source colours (synthetic demo, NASA benchmark, real measured lab data, live, scripted scenario).
- IBM Plex Sans / Mono, 13 px base, tabular numerals for values.
- `src/components/ui/kit.jsx`: flat bordered panels, buttons, icon buttons, segmented controls, tags, `StatusTag`, `SourceTag`, stats, key-value lists, callouts, loading/empty states, tables, form fields. `icons.jsx`: inline SVG icon set (no dependency).
- Text colours meet WCAG AA (4.5:1) on panel and canvas backgrounds (`5585c30`).

### Workspace shell and layouts (`528e3b3`, `5585c30`)

- Top bar: search, API connection state, alerts derived only from backend evidence (critical/due-soon recommendations, detected degradation, bearing warnings), user, sign out.
- Sidebar: navigation, factory asset tree (factory → line → machine with status) and laboratory assets. Collapsible; preference persisted. Auto-collapses below 1000 px viewport without overwriting the preference.
- Layout modes per route (`src/services/workspaceLayout.js`, tested): twin + page + inspector, twin + page, page only, twin only. Dashboard defaults to three panels, simulators/advisor to two, maintenance and real bearing data to page only.
- Draggable dividers (pointer and keyboard: arrows, Shift for 10 %, double-click to reset), close/maximise/restore, expand page. Sizes and modes persist per route in `localStorage` (`surprice.workspace.v1`).
- Below 1000 px of workspace width the inspector is hidden (labelled in the bar) instead of squeezing three panes.
- The route `/:asset/:tab` is the single selection source: tree, twin clicks, twin line selector, search, breadcrumb, inspector and pages stay in sync.

### Digital twin

- Docked in its own panel; the canvas resizes with dividers and modes.
- Removed the decorative preset bar and the mock telemetry overlay; one overlay shows source, selected asset and status.
- Controls: line selector, focus selected, reset view, layout planner (simulation), rule-based assistant, maximise, hide. Header wraps on narrow panels.

### Pages

- Monitoring (`513a726`): asset header with source and reading window; KPI strip; four telemetry charts with degradation onset; RUL panel with basis, factors and model validation (labelled synthetic); degradation evidence table; healthy reference period; raw readings. Line and factory views disclose the representative machine. Removed a hardcoded efficiency KPI and readiness marketing cards.
- Inspector: machine RUL, health, degradation, maintenance summary, links, and a healthy-reference calibration form (first UI for `POST /healthy-reference`). Reports "unavailable" rather than "no reference" when the backend fails.
- Maintenance (`377cd32`): priority summary, filterable table with CSV export, docked plan detail (evidence, schedule, reschedule, complete, history), laboratory bearing inspections.
- Real bearing data (`2ef6884`): measured/historical-replay tags, provisional warning evidence with held-out results, inspection form with operator confirmation, HI/RMS/kurtosis charts, lifetime baseline marked "not a vibration prediction".
- Simulators (`ac7943d`): tabbed switcher; fixed inputs relabelled "Simulation baseline (assumed)".
- Advisor (`71fb765`): presented as a scripted planning scenario. Removed the invented "AI-recovered loss" KPI and the "probability" wording; summary values are derived from the scenario curves. "Approve & create work order" (which created nothing) is now "Mark reviewed", stated as not saved, with a link to real maintenance plans.
- Sign-in and welcome (`06e5960`): sign-in states it is a browser-side demo gate. Welcome shows live machine status, open alerts and laboratory assets from the backend, with an error state instead of the previous hardcoded fallback figures.

### Verification

- Browser at 1440×900, 1024×768 and 768×1024: all four layout modes, pointer and keyboard divider resizing with canvas resize, maximise/restore, pane close, persistence, tree/twin/route selection sync, schedule → reschedule → complete with history, bearing inspection (submit disabled until confirmed), healthy-reference calibration success and 422 path, alerts popover (Escape and outside click), backend-unavailable state, keyboard focus ring.
- Screenshots: `docs/screenshots/batch-6ui/`.
- Backend 112 tests OK; frontend 34 tests OK; ESLint clean; production build OK (existing large-chunk warning for Three.js).
- All UI verification wrote only to the local Firestore emulator (`demo-surprice-ui`).
- Security review: no secrets, credentials, raw data or personal details added; no `dangerouslySetInnerHTML`. The maintenance CSV export now neutralises spreadsheet formulas in free-text fields (pre-existing issue).

### Limitations

- The bundle is still one large chunk (Three.js); code-splitting was out of scope.
- Phone widths are not a target; the workspace is designed for desktop and tablet.
- Sign-in remains a front-end gate with no server authentication.
- The simulators, advisor and anomaly drill remain illustrative; they are labelled but not connected to plant data.


## Batch 5D — Real-data Degradation Detection and Evidence-based Maintenance (complete)

### Scope

- Reused the downloaded XJTU-SY data and the Batch 5C feature cache. No new downloads, no RUL retraining, no deep learning.
- The CMAPSS and bearing RUL reports are unchanged.

### Warning evaluation (`72f3a3a`)

- `backend/app/bearing_warning.py` and `backend/bearing_warning_eval.py`.
- Detectors, all causal, on HI = worst-axis RMS divided by the bearing's own first-10 median:
  - sustained threshold (T 1.5/2/3/4 × m 1/3/5);
  - rolling median over 5 recordings;
  - CUSUM on log HI (k 0.5/1 × h 5/10/20).
  - A test proves online prefix evaluation equals the single-pass result for every configuration.
- No independent onset labels exist. Warnings are scored against the experimental failure endpoint:
  - lead time;
  - missed (no alarm before the last recording);
  - premature proxy (first alarm in the first half of life);
  - persistence.
- Selection rule fixed beforehand. The Batch 5C "2×" observation is acknowledged as not independent.
- Leave-one-bearing-out, 15 held-out bearings ("HI ≥ 4 for 3 consecutive recordings" chosen in 14 of 15 folds):
  - warned before failure: 14;
  - missed: 1 (Bearing1_4, cage failure);
  - premature-proxy alerts: 3 (1_2, 2_2, 3_5);
  - median lead 52 test-minutes (8–175); median lead fraction 0.19; median persistence 1.0;
  - exact 95% CIs: missed rate 0.2–31.9%, premature rate 4.3–48.1%.
- Leave-one-condition-out, missed/premature:
  - condition 1: 1/1;
  - condition 2: 0/2 (HI ≥ 1.5 selected);
  - condition 3: 0/1.
- Application detector: `backend/models/xjtu_bearing_warning_v1.json`, selected on the 14 bearings other than Bearing1_3, status provisional.

### Integration (`8a81499`, `8450151`)

- API: `degradationEvidence` returns:
  - measured baseline RMS per axis (g) and the recordings it uses;
  - latest RMS and kurtosis, HI and its trend;
  - warning status, first-alarm minute and persistence;
  - the rule and its held-out evaluation, flagged provisional and not a validated limit.
- Recommendations come only from that evidence:
  - an active warning yields "inspection recommended";
  - otherwise continue monitoring;
  - insufficient data or no detector yields review.
  - The RUL-fraction rules no longer drive anything; Batch 5C constants remain only to reproduce the historical report.
- Manual inspections are allowed without a warning or a usable RUL. Each action stores its trigger (`vibration_warning` or `manual`), the evidence at scheduling and the operator-chosen date.
- The age model's output is labelled a statistical lifetime baseline (`estimateKind`, `reliability: unreliable`) and never sets a date.
- UI:
  - an evidence card with measured values, the warning status and the held-out summary;
  - the chart draws the detector threshold and marks the first alarm;
  - the RUL card is renamed "Statistical lifetime baseline (not a vibration prediction)";
  - inspection history shows the trigger and the HI at scheduling.

### Verification

- 112 backend tests (101 before), 22 frontend tests. ESLint is clean, and the Vite build passes with the existing chunk warning.
- Firestore emulator (`demo-surprice-batch5d`), replaying Bearing1_3 over HTTP:
  - Recording 120: no warning (HI 3.03), no recommendation, manual inspection allowed.
  - Recording 145: provisional warning since **test-minute 134**, identical to the offline held-out result; persistence 1.0; HI 5.22; inspection recommended.
  - Browser: the evidence card and chart (threshold and warning labels present) render. A recommended inspection was recorded with an operator date and confirmation, then completed.
  - Firestore: completed action with `trigger: vibration_warning`, an evidence snapshot (first alarm minute 134, HI 5.2197, detector version) and history `scheduled → completed`.
  - Rice-machine Batch 3 lifecycle 14/14; maintenance page (12 machines), dashboard degradation and 3D twin unchanged.

### Limitations

- 15 laboratory bearings: wide uncertainty.
- No independent onset labels, so "premature" is a proxy and some early alerts may be real early defects.
- Lead times are short relative to long lives (condition 3 about 4% of life).
- A cage failure was missed.
- Thresholds are relative to each bearing's own first 10 minutes, so a bearing degraded from the start would not be flagged.
- Nothing here is a validated operating limit or applies to rice-factory machinery.

### Next step

Stop here; Batch 6A has not been started. Candidates: obtain bearings with independently labelled onsets, or a second run-to-failure dataset, to validate the detector; add kurtosis or envelope-spectrum evidence for cage and inner-race faults.

## Batch 5C — Real Equipment Data Integration and Actionable Predictive Maintenance (complete)

### 1. Real equipment dataset (XJTU-SY)

- Source: the authors' MediaFire folder (`m3sij67rizpb4`, linked from biaowang.tech and the GitHub README). The Dropbox mirror returned "shared link disabled".
- Six RAR5 volumes, 4.44 GB, all matching MediaFire's published SHA-256:
  - part01 `c5006573…b968`
  - part02 `4dfa6286…b61f`
  - part03 `6929f531…bd3a`
  - part04 `2245825a…597d`
  - part05 `e1b0a41a…71bd`
  - part06 `df185482…c684`
- Extracted with Windows `tar` (libarchive 3.8.9). The concatenated stream could not cross from part 5 to part 6, so part 6 was extracted separately.
  - Result: 9,216 recordings, 15 bearings, counts equal to Table 3.
  - One recording is unusable: `Bearing3_4/1105.csv` straddles that boundary (about 3,616 valid rows, then NUL bytes). It is explicitly excluded and re-checked on every run; nothing is substituted.
- Verified from the authors' dataset paper (Lei et al., J. Mech. Eng. 55(16), 2019, DOI 10.3901/JME.2019.16.001):
  - 25.6 kHz, 32,768 samples (1.28 s) once per minute, values in g, PCB 352C33 accelerometers with a DT9837 unit.
  - Stop criterion: max amplitude > 10× the normal-operation maximum.
  - Three conditions; lifetimes 42–2,538 min.
- Terms: "publicly available" for validating prognostics algorithms, citation requested (Wang et al., IEEE Trans. Reliability 2020, DOI 10.1109/TR.2018.2882682). No redistribution licence is stated, so raw data stays in gitignored `backend/data/xjtu_sy/`.

### 2. Real-data RUL model (`789b187`, `4d99b81`, `d1771f6`)

- `backend/app/bearing.py` and `backend/bearing_train.py`:
  - Per-axis features: RMS, std, peak, kurtosis, skewness, crest, spectral centroid, four band-energy fractions.
  - History features: RMS / own first-10 baseline, rolling mean and max, log-RMS slope, elapsed minutes.
  - Labels: remaining accelerated-test minutes.
  - Candidates: age baseline, median RUL, Ridge ×2, GBR ×2.
  - Evaluation: nested leave-one-bearing-out within each condition, plus cross-condition tests.
- Held-out results (`backend/reports/xjtu_sy/evaluation.json`):

| Condition | Points | MAE | RMSE | R² |
|---|---|---|---|---|
| 1 | 571 | 36.0 | 43.1 | −0.12 |
| 2 | 1,521 | 205.4 | 246.6 | −1.97 |
| 3 | 6,988 | 746.1 | 908.8 | −0.59 |

- Inner selection: median RUL for 9 bearings, GBR 3, age baseline 2, Ridge 1. Learned vibration regressors did not reliably beat baselines.
- Cross-condition R²: −52.1, −1.37, −2.17.
- Application model `xjtu-sy-bearing-c1-v1` (trained on Bearing1_1, 1_2, 1_4, 1_5):
  - Selected the age baseline (inner CV RMSE 27.2 vs about 60 for GBR), so its RUL does not use vibration. The API reports `estimateBasis: "age"` (`d137e9c`).
  - Held-out Bearing1_3: MAE 30.4, R² 0.46.
- Vibration HI ≥ 2 first reached 11–427 minutes before failure on 14/15 bearings (Bearing1_4: only at failure; crossed in the first half of life on 1_2, 2_2, 3_5). This is descriptive only.
- Fixes during the batch:
  - `AgeBaseline` was pickled as `__main__.AgeBaseline` and could not load in the API; moved to `backend.app.bearing`, with a test.
  - The prediction summary claimed a vibration-based estimate; it now states the actual basis.

### 3–5. Ingestion, replay, application and maintenance (`e60337e`, `c581fc0`, `d137e9c`)

- `/api/bearing-assets` endpoints accept JSON or raw XJTU-SY CSV recordings.
  - Strictly chronological; unit, sampling rate, sample count, malformed CSV and non-finite values are rejected with 422; no conversion or resampling.
  - Features, source file and SHA-256 are stored in Firestore; raw waveforms, lifetime and failure time are never stored.
- `backend/replay_bearing.py` sends recorded files unchanged and in order.
- Real Bearing Data tab:
  - Shows "Real measured laboratory data — historical replay" (not live), bearing and rig, model version, selected method and training bearings.
  - Shows the accelerated-test-minute unit, operating condition, calibration status (laboratory rig only, not factory-calibrated), measured channels, and temperature/load/speed/energy as unavailable.
  - Shows the HI chart, the provisional recommendation, and inspection scheduling, rescheduling and completion.
- Inspections need an operator-chosen date and `operatorConfirmed`. They are stored with `date_source: operator_chosen`; reschedule and complete reuse the existing endpoints.
- `insufficient_data`, `unsupported` and `model_unavailable` statuses block scheduling.

### 6. Verification

- Automated: 101 backend tests (81 before; adds bearing features, validation, inference, training labels, and API/Firestore workflow with generated fixture signals) and 21 frontend Node tests (17 before, plus 4 bearing-view tests). ESLint is clean, and the Vite build passes with the existing large-chunk warning.
- Firestore emulator (`demo-surprice-batch5c`), end to end:
  - Recorded Bearing1_3 files 1–130 replayed over HTTP in 11 s. The HI rose from 1.0 to 3.37, and the estimate reached 0. The app never sees it, but the true remaining life was 28 min.
  - HTTP rejections: wrong unit, out-of-order sequence, wrong sampling rate, truncated file.
  - Browser: inspection recorded with an operator date (button disabled until confirmed), then rescheduled and completed.
  - Firestore read back with a fresh client: 130 records, 130 predictions, raw-file SHA-256 matching the CSV on disk, completed action with history `scheduled → rescheduled → completed`.
  - Rice-machine Batch 3 lifecycle: 14/14. The maintenance page (12 machines), dashboard degradation and 3D twin still render.

### Limitations

- RUL regression on XJTU-SY with this feature set is not reliable: negative pooled R² in every condition, no cross-condition transfer, and an application model that is age-based.
- Only condition 1 is served.
- Accelerated laboratory minutes are not rice-factory operating time.
- Decision thresholds (HI 2/4; 10%/25% of median life) are provisional and unvalidated.
- One recording excluded.
- No live sensor is connected; `live_sensor` is defined but unused.
- Live Firebase was not used.

### Next step

Stop here; Batch 6A has not been started. Candidates:
- A health-indicator onset/alert model evaluated as detection (lead time, false alarms) rather than RUL regression.
- More bearings or condition-normalised features.
- Connecting a real vibration sensor through the `live_sensor` source.

## Batch 5B — Model Robustness, Validation Quality, and Machine Generalization (complete)

### 1. Feature and validation correction (`e1a084e`, `8a47dc9`)

- `machine_type_code` was `engine_id % 4` in the CMAPSS pipeline. It is removed from all CMAPSS v2 features (`backend/cmapss_v2.py`); the synthetic rice-machinery model keeps its real type code. Missing sensors now propagate as missing values to a fitted imputer.
- Validation design, fixed before any result:
  - 20 of the 100 training engines are held out (seed 23) and scored once.
  - The other 80 go through 5-fold GroupKFold. Each validation engine is cut at 5 seeded cycles (at least 30 observed), and the model sees only cycles up to each cut (at most 48).
  - 48 configurations: {factory, factory + raw-sensor tail mean and slope} × {Ridge α 1 / 10, GBR depth 3 n200 / depth 2 n400} × caps {none, 100, 115, 125, 135, 150}.
  - Criterion: mean fold RMSE against uncapped labels. No official test labels are used.
- Selected: factory + raw, GBR(depth 3, n 200), no cap. CV RMSE 25.75 ± 2.68. Best factory-only: 35.18; best Ridge: 32.11. Every cap did worse.
- Untouched holdout (100 points, true RUL 0–327): MAE 21.32, RMSE 32.70, R² 0.780. The Batch 1-style factory GBR scores 28.90 / 41.08 / 0.653.
- Official FD001 test, **exploratory only** (labels already seen in Batch 5A): MAE 18.46, RMSE 26.83, R² 0.583. The Batch 5A benchmark and its report are unchanged as the historical reference.
- Artifact: `backend/models/cmapss_fd001_v2.joblib` (cycles, not served).

### 2. Robustness

All results are out-of-fold on the 80 selection engines: 400 points per setting, seed 23, with perturbations applied to raw sensors before feature extraction. RMSE (clean 25.89):

| Perturbation | RMSE |
|---|---|
| Missing cycles 10% / 30% | 26.67 / 27.48 |
| Spikes 2% / 10% | 27.09 / 28.03 |
| Noise 0.5 / 1 std | 32.43 / 38.52 |
| Last 30 / 20 / 10 cycles only | 30.95 / 38.10 / 57.95 |
| Offset +1 std | 32.65 |
| Drift to +2 std | 60.78 |

Untouched transfer sets:

| Set | RMSE | R² | Mean residual |
|---|---|---|---|
| FD003, unseen fault mode | 80.69 | −2.80 | −52 |
| FD002, six operating conditions | 120.29 | −4.00 | −99 |
| FD004 | 116.33 | −3.55 | −97 |

The model does **not** generalise to new fault modes or operating regimes.

### 3. Change-point detection (`44f63b4`, `7874dea`, `92e19f8`, `4872cd1`)

- `robust_cusum_v2` adds machine-specific healthy references from `calibrate_healthy_reference()`. Calibration rejects short windows, rising windows (trend measured against detrended residual spread) and windows with a sustained shift.
- Without a reference, a quiet window is **Unverified** (or **Uncertain** if it was already rising) and never Healthy. Spike suppression is unchanged.
- `POST /api/machines/{id}/healthy-reference` stores the reference on the machine document. Predictions use it, machine health reports its source, and the UI shows which baseline was used. The demo seed calibrates from its first 40 minutes, which are healthy by construction.
- `backend/evaluate_changepoint_v2.py`: rules fixed and checked on tuning seeds 0–59; held-out seeds 2000–2199, 200 runs per scenario.
  - With a reference: 0 FP and 0 FN in all 8 scenarios. Pre-window ramp and pre-window step detected in 10 min (median).
  - Without a reference: a pre-window step is missed in 200/200 runs, but reported Unverified, never Healthy. A pre-window ramp is detected at 42 min. 3 FP in 1,600 runs.
- Load and energy: the rule fixed beforehand rejected them. They cut median delay by 3–5 min but raised 200/200 false alarms on throughput changes. The simulation couples them to degradation by construction.

### 4. Machine configurability (`7874dea`)

- `backend/config/machine_profiles.json` plus a validating loader (`backend/app/profiles.py`). It replaces hardcoded type codes, base RUL hours, speed units, demo telemetry profiles, lines and demo machines.
- Unregistered machine types fail closed. The CMAPSS and synthetic training datasets are byte-identical after the change (SHA-256 checked).
- `backend/README.md` documents sensor requirements, how to register instances and types, calibration, and retraining requirements.

### 5. External datasets

From the official UCI pages:
- AI4I 2020: synthetic, 10,000 independent rows, failure classification, no trajectories or RUL.
- MetroPT-3: real compressor data, officially unlabelled, 4 air-leak failure reports, no vibration channel.

Neither supports RUL-regression validation, and neither was downloaded or used. Documented in the README.

### 6. Regression testing

- 81 backend tests (56 before), including the in-memory Firestore workflow and reference API. 17 frontend Node tests. ESLint clean. Vite build passes with the existing large-chunk warning.
- Firestore emulator (`demo-surprice-batch5b`):
  - Seed plus reference calibration: healthy machines Healthy versus their reference; Line 2 Conveyor true onset 17:13, estimated 17:18, detected 17:26; Line 3 Palletizer Impaired.
  - Healthy-reference endpoint over HTTP: 200 for a healthy window; 422 for a degrading window and a short window; 404 for an unknown machine.
  - Batch 3 maintenance lifecycle: 14/14 over HTTP.
  - Browser: dashboard and maintenance views show the baseline source; the 3D twin still renders.
- Commits gated on test exit codes; no Co-Authored-By trailers.

### Limitations and next step

- All RUL evidence is simulated turbofan data in cycles. The hour-based dashboard model is synthetic. Nothing here establishes rice-machinery accuracy.
- Short histories, sustained drift, new fault modes and multi-regime operation break the CMAPSS model. Operating-condition normalisation was not attempted.
- Healthy references depend on an operator confirming a healthy period; the demo seed's period is healthy by construction. Without a reference, pre-window degradation that has plateaued cannot be detected, only flagged as Unverified.
- Change-point thresholds and the load/energy decision come from simulation, not field data.
- Next step: stop here; Batch 6A is not started. Candidates: collect real rice-mill telemetry with maintenance labels; regime-normalised CMAPSS features evaluated on FD002/FD004 only through a new validation design; an operator workflow for recalibrating references after maintenance.

## Batch 5A — Independent RUL Benchmark Validation (complete)

- Data: NASA PCoE "Turbofan Engine Degradation Simulation Data Set" archive from `phm-datasets.s3.amazonaws.com`, the download linked from NASA's PCoE repository page. data.nasa.gov was unreachable.
  - Outer zip SHA-256 `c9c5dec12a945a82e8bb4446589d7fb3cc057b5e5d81fa1a12e25ee9912ad3b2`; both outer and inner zip pass CRC checks.
  - `test_FD001.txt` SHA-256 `3cda7109ce17bafb5443f2ac926cfcf88154b941b8c4cf95eb55d1ddd6f52851` (100 engines, 13,096 rows, 31–303 observed cycles).
  - `RUL_FD001.txt` SHA-256 `a19c8ec94931949d0485bdc35118206e9c81c4547b422efb9cf86f4ceddbceca` (100 labels, 7–145 cycles).
  - The official `train_FD001.txt` matches the Batch 1 mirror copy (SHA-256 `963b5e22…`), so the Batch 1 training data is confirmed authentic.
  - Raw data stays in gitignored `backend/data/cmapss_official/`.
- Completed (`e7ae8f1`): `backend/benchmark_fd001.py`. CMAPSS parsing, window features and candidate estimators were factored into shared helpers; the Batch 1 training dataset is byte-identical afterwards (same SHA-256 over features, labels and engine IDs).
  - Protocol: one prediction per test engine from its last 48 cycles; engines with fewer cycles are flagged.
  - Models and caps are selected only on the training engines; test labels are read once, after fitting. A unit test checks that fitting runs before test loading.
- Investigation, training and validation data only (`a67472b`): high-RUL underestimation is a healthy-plateau effect. Above 150 true cycles every feature has |Spearman| ≤ 0.14 with RUL, and GBR predicts about 135 cycles on average.
  - The pre-declared criterion (validation RMSE against uncapped labels) selected no cap for GBR or Ridge.
  - A cap-125 sensitivity variant was registered before any test label was read.
- Fixes: `a67472b` referenced an undefined constant. `9ac7aa3` defined it but was committed with one failing test, because my command chain did not check the test exit code. `a486ba9` fixed that test. Commits are now gated on the real test exit code.
- Results (`73eadcd`, `backend/reports/FD001_official/`), all on 100 official test engines, in cycles:
  - Saved Batch 1 GBR artifact (78 engines; matches its refit exactly): MAE 21.47, RMSE 28.51, R² 0.529, PHM08 score 11,741.
  - Ridge, same 78 engines: MAE 22.41, RMSE 27.78, R² 0.553, score 4,253.
  - Trained on all 100 engines: GBR MAE 20.84 / RMSE 28.07 / R² 0.544; Ridge 21.71 / 27.00 / 0.578.
  - Median baseline: MAE 36.32, RMSE 41.70, R² −0.007.
  - Paired bootstrap, GBR − Ridge: MAE 95% CI [−3.43, 1.49], RMSE [−2.07, 3.43]. Not distinguishable.
  - The test bias pattern matches validation: GBR mean residual −14 to −23 cycles below 75 true cycles, +21 at 125–150.
  - Five engines shorter than the 48-cycle window: GBR (all engines) MAE 9.39 on those, 21.44 on the other 95.
  - Sensitivity only, not adopted: cap 125 gives GBR MAE 17.32 / RMSE 22.45 / R² 0.708, Ridge 19.24 / 23.81 / 0.672.
- Model changes: none. Validation did not justify a cap, so neither the saved CMAPSS artifact nor the Batch 1 pipeline was changed. The dashboard still serves the hour-based synthetic model; the CMAPSS model stays cycle-based and separate.
- Tests: `py -m unittest discover -s backend/tests`: 56 passed (45 before + 11 benchmark tests). Frontend unchanged since Batch 4 (`npm test` 16 passing).
- Limitations:
  - CMAPSS is simulated turbofan data mapped to four illustrative factory-style channels; the results say nothing about rice-mill accuracy.
  - `machine_type_code` is derived from `engine_id % 4`, which is meaningless for turbofans. It weakly correlates with RUL above 150 cycles (|ρ| 0.13) and should be removed from the CMAPSS feature set.
  - Validation windows cover RUL up to about 300 cycles, while test truncation points do not. A validation protocol that truncates validation engines the way the test set is truncated would be a better selection criterion, but it now has to be designed without reference to these test results.
  - Only FD001 was evaluated (single operating condition, single fault mode).
- Next step: stop here. Batch 5B is not started. Candidates: protocol-matched validation using truncated validation engines, removing `machine_type_code` from CMAPSS features, using more of the 21 sensors, then re-selecting a cap on validation only and re-running this benchmark once.

## Batch 4 — Robust Degradation Change-point Detection (complete)

- Inspected: the old `detect_change_point` returned the first single reading above a moving baseline (+0.9 mm/s or +8 °C), or any `anomaly` flag. One spike was enough for an alert. It missed step changes below the fixed jumps, and its baseline was the median of the first third of whatever window it received.
- Completed (`83e95c9`): `backend/app/changepoint.py` (`robust_cusum_v1`).
  - Fixed robust baseline from the first 30 valid readings, using median and 1.4826 × MAD with floors of 0.03 mm/s and 0.5 °C.
  - Hampel spike filter, residuals clipped to ±3, and a one-sided CUSUM per signal for vibration and temperature (k = 1.25, h = 12).
  - Missing or NaN readings add no evidence. Fewer than 40 valid readings, or more than half missing, gives `insufficient_data`.
  - Grading: Healthy (no alarm), Watch (one signal alarmed), Impaired (both signals alarmed, or a recent shift of at least 6σ).
  - `backend/evaluate_changepoint.py` simulates telemetry with known onsets and writes `backend/reports/changepoint/evaluation.json`.
- Completed (`2db9348`): predictions run detection on up to 180 minutes of telemetry; RUL features keep the 90-minute window.
  - Predictions carry a `degradation` object, stored on Firestore prediction documents, and `changePoint` is its onset.
  - Batch 2 safeguards kept: for hour-based RUL, degradation can only make the state worse; cycle-based predictions stay `Uncalibrated`, with no health score and no scheduling (review only, with the degradation summary).
  - Older prediction records decode with `degradation: null`, and mixed-unit aggregates carry none.
  - Maintenance: an Impaired degradation raises a `planned` hour-based item to `dueSoon`.
- Completed (`2730070`): the dashboard RUL card, the maintenance table and the machine detail view show the degradation level, summary, onset and detection time. Text is explicit for stable, insufficient-data and older records.
- Validation, held-out seeds 1000–1199 (200 runs per scenario; thresholds chosen only on seeds 0–59):
  - Normal operation: 0 false positives. Isolated spikes: 0 false positives (legacy: 200/200). Missing readings without degradation: 0 false positives.
  - Gradual: 0 false positives and 0 false negatives; delay median 12 / p90 16 / max 20 min (legacy: 23 false negatives, 146 late over 30 min, median 45 min).
  - Sudden: 0 false positives and 0 false negatives; delay 10 / 10 / 10 min (legacy: 200/200 missed).
  - Gradual with 20% missing readings and a 10-minute gap: 0 false positives and 0 false negatives; delay 16 / 25 / 31 min; 1 late detection over 30 min (legacy: 22 false negatives, 156 late).
  - Gradual with spikes: 0 false positives and 0 false negatives; delay 12 / 16 / 20 min (legacy: 175 false positives).
  - Every degrading run ended Impaired; all 600 runs without degradation ended Healthy.
  - Healthy → Watch → Impaired progression is checked by a unit test that re-evaluates growing prefixes of a degrading series.
- Emulator check (firebase-tools 14.27.0, Firestore emulator 1.19.8, project `demo-surprice-batch4`, after `seed.main()`):
  - Line 2 Conveyor: true onset 16:29, estimated 16:34, detected 16:42 (13 min after onset; slow ramp). Priority raised from planned to due soon.
  - Line 3 Palletizer: true onset 16:07, estimated 16:07, detected 16:16. Priority critical.
  - Stable machines: Healthy, with no change-point.
  - The Batch 3 HTTP lifecycle script passed 14/14 on the Batch 4 backend. An older cycle record without degradation decoded as null and stayed review-only.
  - Browser (guest) showed degradation on the dashboard and maintenance views.
- Tests: `py -m unittest discover -s backend/tests`: 45 passed (27 before + 11 detector + 7 integration). `npm test`: 16 passed. `npm run lint` passed. `npm run build` passed with the existing large-chunk warning (about 1.94 MB JS).
- Limitations:
  - Validation uses simulated data from the demo generator family, not field telemetry; the thresholds are not calibrated on real machines.
  - The baseline is relative to the start of the 180-minute window. A machine that was already degraded for the whole window looks stable. A persisted per-machine healthy baseline would fix this.
  - Only upward vibration and temperature drift count as degradation; load, energy and speed are not used.
  - Degradation is recomputed per prediction; there is no alert history or acknowledgement workflow.
  - Live Firebase was not used.
- Git note: commits from `83e95c9` onward carry no `Co-Authored-By` trailer, as requested. The earlier pushed Batch 3 commits (`0c7c73c`, `5d4cd1e`, `7293796`, `b92f245`) still have it; removing it would need a history rewrite and force-push, which has not been done.
- Next step: stop here. Batch 5 has not been started and needs separate authorisation. Candidates: a persisted per-machine baseline with an alert/acknowledgement history, validation on recorded field telemetry, and using load or energy as supporting signals.

## Batch 3 — Prediction-Driven Maintenance Scheduling (complete)

- Completed (backend, `3d54836`): `GET /api/maintenance/overview` combines each machine's latest persisted prediction, health assessment and unit-aware recommendation with all recorded `maintenance_actions`. `PATCH .../actions/{id}/reschedule` and `POST .../actions/{id}/complete` update planned actions; every schedule, reschedule and completion appends a timestamped `history` event in Firestore. Actions store the RUL value, unit and basis captured at scheduling time. Cycle-based RUL is rejected with 422 before any write; same-date reschedules, invalid dates and repeat completions are rejected.
- Completed (frontend, `0c7c73c`): the Maintenance page no longer uses hardcoded machines or the simulated "AI reschedule" button. It reads the overview API, sorts machines by urgency, and lets operators confirm, reschedule and complete plans for hour-based predictions, with an optional completion note. Each machine shows its persisted history. Cycle-based machines show a manual-review notice with no date picker. Loading, error-with-retry, unreachable-backend, empty and validation-error states are handled. Form state and success messages are scoped to the machine being viewed. The budget and "downtime loss avoided" cards state that no cost data is recorded and that savings are unverified business assumptions. CSV export includes RUL unit and basis.
- Fixed (`5d4cd1e`): emulator mode now uses anonymous credentials. Previously `FIRESTORE_EMULATOR_HOST` still required Google Application Default Credentials, so the documented emulator workflow could not start.
- Fixed (`7293796`): the maintenance table read a health `state` the API does not return, so every machine showed "Unavailable". It now shows the prediction state with the assessment score (N/A for uncalibrated cycle predictions). The cycle-based detail view is titled "Manual review required".
- Docs: README and backend README describe the maintenance endpoints, page behaviour, `npm test`, and a `demo-` project emulator recipe, including the destructive seed and a Windows JDK loopback workaround.
- Tests:
  - `py -m unittest discover -s backend/tests`: 27 passed (26 existing tests plus one for emulator initialisation).
  - `npm test`: 13 Node tests passed (RUL units, maintenance API client including validation, unreachable and abort errors, maintenance view helpers).
  - `npm run lint` passed. `npm run build` passed with the existing large-chunk warning (about 1.93 MB JS).
- Emulator verification: Firestore emulator 1.19.8 (firebase-tools 14.27.0, project `demo-surprice-batch3`) was seeded with `seed.main()`, with one cycle-based (`cmapss_fd001`) prediction added for `line3-palletize`. The FastAPI server was then exercised over HTTP:
  - 14/14 API checks passed: overview, unit/basis on every prediction, cycle machine review-only, cycle schedule 422, schedule, same-date and invalid-date rejection, reschedule, complete, double-completion rejection, unknown action 404, the Firestore document read back with a fresh client (status, date, `scheduled → rescheduled → completed` history, `hours`/`synthetic_demo`), and the overview returning that history.
  - In the browser (guest login), the same lifecycle was completed on Line 2 Conveyor through the UI. The cycle machine showed no date picker. Stopping the backend showed the unreachable error, and Retry recovered after restart. The 3D digital twin and dashboard still rendered.
- Limitations:
  - Live Firebase was not used: no project credentials are available, and the seed resets collections. Production persistence is verified only through the emulator.
  - There are no React component tests (no DOM test runner is installed); page logic is tested through extracted pure helpers, plus the manual browser run above.
  - The overview loads every action and runs one prediction and health lookup per machine, which is fine for 12 machines but is not paginated.
  - Recommendations still come from the synthetic hour model. Hour thresholds (96/180 h) are demo assumptions, not SME-calibrated. Financial figures are not tracked.
  - Actions record no operator identity, since there is no real authentication; guest login is in-memory.
  - The maintenance date picker blocks past dates in the browser only; the API accepts any valid calendar date.
- Next steps for Batch 4 (not started): agree the Batch 4 scope first. Candidates carried over from Batches 1–3:
  1. A validated cycle-to-hour operating-rate model, so cycle predictions can be scheduled.
  2. Real authentication, with the operator recorded on each maintenance event.
  3. Server-side rejection of past dates, and pagination of the overview.
  4. Component tests with a DOM test runner.
  5. A run against a dedicated non-production Firebase project.

## Batch 2 — RUL Unit Standardization (complete)

- Completed: model inference now returns `rulValue`, `rulUnit`, and `rulBasis`; cycle estimates are not clamped or classified with hour thresholds. Unsupported artifact units fail closed.
- Completed: Firestore prediction and maintenance records now carry RUL unit and basis; APIs return them. Mixed-unit aggregates do not compare numeric RUL. Cycle-based maintenance scheduling returns 422 before writing.
- Completed: dashboard, welcome view, and static digital twin now label cycle/hour values and model basis without conversion; uncalibrated health and confidence show N/A. A pre-existing readiness-render crash was fixed so the dashboard can render these values.
- Completed: README files document the API/Firestore unit contract, legacy hours, mixed-unit behavior, and scheduling limit.
- Remaining in Batch 2: none.
- Latest verified commits: `4c4f1b0` (model units), `69e8a1c` (Firestore/API guard), `2b11d73` (unit-labeled UI), `49bfb69` (mixed-unit UI guard), `82503da` (documentation).
- Tests: 22 Python tests and 3 Node tests passed; ESLint and Vite production build passed. Build emitted a pre-existing large-chunk warning.
- Blockers: no live Firebase credentials were available for an end-to-end database run. The maintenance page remains static demo data; the API rejects cycle-based time scheduling. CMAPSS cycle estimates have no validated conversion to hours or SME calibration.
- Exact next step in a separately authorized batch: connect the static maintenance page to the unit-aware API and real maintenance records, while keeping cycle-based time scheduling blocked. Do not start another batch automatically.

## Batch 1 completed

- Inspected the existing feature pipeline and training script.
- Retained engine IDs for CMAPSS windows and split train/test by engine, with a fixed seed.
- Made synthetic training an explicit `--dataset synthetic` choice; CMAPSS is the default.
- Limited saved feature means to the training partition.
- Evaluated fixed GradientBoostingRegressor, Ridge, and median baselines on engine-disjoint FD001 partitions.
- Saved the separate CMAPSS candidate model, machine-readable results, held-out predictions, and two plots.
- Refreshed the synthetic dashboard model through an explicit dataset command; seeding now records its actual source and fails before writes if no dashboard model exists.
- Updated root and backend READMEs with commands, measured results, units, provenance, and limitations.

## Remaining in Batch 1

- None. Batch 1 is complete.

## Latest verified commit

- `3373a90` (`fix(ml): split CMAPSS windows by engine and require explicit synthetic data`).
- `641c89f` (`feat(ml): evaluate CMAPSS models on engine-disjoint partitions`).
- `7e45d37` (`docs(ml): document evaluated data and explicit demo training`).

## Tests

- `.venv/Scripts/python.exe -m unittest discover -s backend/tests -v`: 7 passed on Python 3.13.
- `backend/train_model.py --dataset cmapss`: 5,347 windows / 100 engines; 62 train, 16 validation, 22 test engines. GBR test MAE 22.7794 cycles, RMSE 30.7527 cycles, R² 0.6801.
- `backend/train_model.py --dataset synthetic`: explicit demo run passed; the resulting metrics are synthetic-only (MAE 11.5 simulated hours, RMSE 15.9 simulated hours, R² 0.96).

## Blockers and next step

- NASA's direct archive endpoint stalled. The FD001 training text was obtained from a public mirror and matched byte-for-byte with a second mirror (SHA-256 `963b5e22825b34d8b21c69e1aeb4af3e647050eb672ee8834ba4b5d91d2de0f8`). Raw data is ignored by Git.
- The official FD001 test trajectories have not been evaluated. FD001 is simulated turbofan data, not rice-factory telemetry; its RUL unit is cycles. The separate CMAPSS artifact is not loaded by the dashboard.
- Next step in a separate authorized session: decide how to represent cycle-based CMAPSS predictions versus hour-based SME dashboard predictions before any model is deployed to the dashboard. Do not start Batch 2 automatically.
