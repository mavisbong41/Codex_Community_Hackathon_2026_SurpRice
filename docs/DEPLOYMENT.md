# Deploying SurpRice

## Verified production deployment — 30 November 2026

- Frontend: [https://surprice-tau.vercel.app](https://surprice-tau.vercel.app) (Vercel Hobby).
- Backend: [https://surprice-api-cn17.onrender.com](https://surprice-api-cn17.onrender.com) (Render Free, Singapore).
- Firebase project: `surprice-af34c` (Authentication and Firestore on Spark).
- The frontend and `/api/health` returned HTTP 200. `/api/ready` returned HTTP 200 with database and RUL model
  available, and Firebase authentication mode. The dashboard returned an hour-based prediction from
  `SurpRice-RUL-GBR-v2`. A production CORS preflight returned HTTP 200 and allowed exactly
  `https://surprice-tau.vercel.app`.
- The live verifier passed 24/24 checks. Viewer writes returned 403; unauthenticated and forged-token writes
  returned 401; operator ingestion and administrator-only prediction were denied with 403. An administrator token
  reached the prediction handler, where an unknown machine returned 404. An existing operator maintenance record
  retained its scheduled, rescheduled and completed history in Firestore, with `operator` recorded on all three
  events. A guest scheduled, rescheduled and
  completed an action in a private sandbox; other guests, anonymous readers and the operator could not see or change
  it. A guest could not change the shared operator record.
- The verification created no new shared maintenance action and ran no new simulation; the API reported seven
  simulation runs remaining that day. Five unique temporary Auth users and the one guest sandbox record created by
  this verification were removed. A follow-up scan found zero remaining Batch 6B temporary users or sandbox records.
  The earlier completed shared `deploy-verifier` action remains as an audit record.
- Automated checks: 141 Python tests passed (five emulator-only tests skipped), 37 frontend tests passed, ESLint
  passed, and the production build passed. Vite reported its existing large 3D vendor chunk warning.

To repeat the permission checks, configure `GOOGLE_APPLICATION_CREDENTIALS` with a service-account file outside
the repository, `FIREBASE_PROJECT_ID=surprice-af34c`, and `SURPRICE_WEB_API_KEY` with the public Firebase Web API
key, then run `py backend/verify_deployment.py --api https://surprice-api-cn17.onrender.com/api`. The script uses
unique temporary identities and cleans up only records it confirms it created. It expects the earlier completed
`deploy-verifier` action as evidence and does not create another shared action.

Production limits: this was a warm-service check. A true idle cold-start latency was not measured; Render Free may
sleep after inactivity. The UI exposes connection and error states and a Retry control, while API failures return
specific HTTP errors; an automated network-failure/retry test exists, but the full browser recovery flow was not
retested in this production session. Real bearing ingestion and inspection remain pending: no production bearing
assets were present and no ingestion key was configured locally. No raw recordings were uploaded. (Superseded on
5 Dec 2026: see section 5.)

Target architecture (all free tiers; nothing here requires a paid plan):

| Part | Host | Config in repo |
| --- | --- | --- |
| React/Vite frontend | Vercel (Hobby) | `vercel.json`, `.env.example` |
| FastAPI backend | Render (free web service) | `render.yaml`, `backend/requirements-runtime.txt`, `backend/.env.example` |
| Database and sign-in | Firebase (Spark): Firestore + Authentication | `firebase.json`, `firestore.rules` |

## Free-tier limits that shape the demo

| Service | Limit | Consequence |
| --- | --- | --- |
| Render free web service | 512 MB RAM, 0.1 CPU, sleeps after 15 min without traffic, ~1 min to wake, 750 instance-hours/month, may restart any time, ephemeral disk | The first request after idle is slow (the UI shows "Connecting…"). All state lives in Firestore, so restarts lose nothing. Measured backend memory: ~200 MB. |
| Firestore (Spark) | 50k reads, 20k writes, 20k deletes per day (reset at midnight Pacific); 1 GiB stored | Reads are the binding limit. Measured cost after Batch 6B-Fix: maintenance overview 39 reads (3 within the 30 s cache), factory or machine dashboard 96 (60 cached); before it, 771 and 888. The workspace refreshes shared data every 5 minutes and not at all in hidden tabs. On-demand simulation is capped (default 8 runs/day × ~2.2k reads). When the quota is used up the API answers 503 `database_quota_exceeded` immediately and the UI says so. |
| Firebase Authentication | Email/password and anonymous sign-in on Spark | Guests sign in anonymously; operators use accounts you create. |
| Vercel Hobby | Non-commercial use; ~100 GB bandwidth/month | The 21 MB 3D model is cached for a week per browser. |

Check the providers' current pages before relying on these numbers: [Render free](https://render.com/docs/free),
[Firebase pricing](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans),
[Firestore quotas](https://firebase.google.com/docs/firestore/quotas), [Vercel Hobby](https://vercel.com/docs/plans/hobby).

## 1. Firebase project (once)

1. Create a **new, dedicated** Firebase project for the demo (do not reuse a project with other data).
2. Firestore: create the default database (Standard edition), production mode, region near your users
   (for example `asia-southeast1`).
3. Rules: deploy the deny-all client rules, since only the backend touches Firestore:
   `npx firebase-tools deploy --only firestore:rules --project <project-id>`. Or paste `firestore.rules` into the
   console.
4. Authentication → Sign-in method: enable **Email/Password** and **Anonymous**. Under Settings → Authorized domains,
   add your Vercel domain (for example `surprice.vercel.app`).
5. Project settings → General → Your apps: register a **Web app**. Its `apiKey`, `authDomain`, `projectId` and
   `appId` are public identifiers and go into the Vercel environment.
6. Project settings → Service accounts → Generate new private key. **This JSON is a secret.** Do not commit it or
   paste it anywhere except Render's Secret Files.
7. Optional: Firestore → TTL policies → collection `maintenance_actions`, field `expires_at`, to delete expired guest
   sandbox records automatically. The API already hides them after 24 hours either way.

## 2. Backend on Render

1. New → Blueprint → select this GitHub repository. Render reads `render.yaml` and proposes `surprice-api`.
2. When prompted, set:
   - `FIREBASE_PROJECT_ID`: your project id.
   - `CORS_ORIGINS`: the exact frontend origin(s), comma-separated, for example `https://surprice.vercel.app`.
     Wildcards are rejected.
3. Service → Environment → Secret Files → add `firebase-service-account.json` with the JSON from step 1.6. It is
   mounted at `/etc/secrets/firebase-service-account.json`, which `GOOGLE_APPLICATION_CREDENTIALS` points to.
4. `INGEST_API_KEY` is generated by Render. Read it from the dashboard when you need to run a replay; never commit it.
5. Deploy. Check `https://<service>.onrender.com/api/health` (liveness) and `/api/ready` (database + model).
   `/api/ready` returns 503 with the failing check until Firestore is configured.

The build installs `backend/requirements-runtime.txt` only. Model artifacts are tracked in `backend/models/`
(< 1 MB), so startup downloads nothing and trains nothing.

## 3. Initialise the demo data (once, non-destructive)

From your machine, with the same service-account file (kept outside the repository):

```powershell
$env:FIREBASE_PROJECT_ID="<project-id>"
$env:GOOGLE_APPLICATION_CREDENTIALS="C:\secure\firebase-service-account.json"
py backend/seed.py --if-empty
```

`--if-empty` writes the synthetic factory only when no machines exist and never deletes anything. A reset of a real
project requires `--confirm-project <project-id>`.

Create operator accounts in Firebase Console → Authentication → Add user, then grant the role:

```powershell
py backend/manage_users.py set-role --email operator@example.com --role operator --project-id <project-id>
```

Roles: `viewer` (default, read-only), `operator` (maintenance, inspections, calibration), `admin` (plus ingestion).
Anonymous guests are always `guest`: they can read everything, run capped simulations, and try maintenance in a
private sandbox that expires after 24 hours.

## 4. Frontend on Vercel

1. Import the GitHub repository as a Vercel project (framework: Vite; `vercel.json` sets build, output and the SPA
   fallback).
2. Environment variables (Production):
   - `VITE_API_BASE` = `https://<service>.onrender.com/api`
   - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`
3. Deploy, then add the production domain to `CORS_ORIGINS` on Render and to Firebase Authorized domains.

Vite embeds `VITE_*` values in the bundle. They must never contain secrets. A production build without
`VITE_API_BASE` shows a configuration error instead of calling localhost.

## 5. Real measured bearing data (XJTU-SY)

- The raw dataset (~4.44 GB) is not in the repository or the deployment, and is never downloaded at startup.
- Terms: the authors' repository (github.com/WangBiaoXJTU/xjtu-sy-bearing-datasets) makes the data publicly available
  and asks users to cite Wang et al., IEEE Trans. Reliability 2020 (DOI 10.1109/TR.2018.2882682). The author's Zenodo
  record 24373802 publishes it under CC BY 4.0, which allows redistribution with attribution. `replay_bearing.py`
  stores the providers, citation, licence and source links with each asset, and the Real Bearing Data page shows them.
- The public app also works with no bearing asset; the page then explains how to import one.
- Registering a second asset from an already imported source folder is rejected, and re-sent recordings are rejected
  (sequence must be the next one), so an interrupted replay can simply be re-run: it resumes after the last stored
  recording.
- To show real data, obtain the dataset yourself from the authors' page, then replay recordings through the API:

  ```powershell
  # Paste the key at a hidden prompt; it lives only in this PowerShell process and is removed afterwards.
  $s = Read-Host "INGEST_API_KEY" -AsSecureString
  $env:INGEST_API_KEY = [Net.NetworkCredential]::new('', $s).Password
  py backend/replay_bearing.py --api https://<service>.onrender.com/api `
     --bearing-dir <path>\XJTU-SY_Bearing_Datasets\35Hz12kN\Bearing1_3 --asset-id xjtu-bearing1-3 --condition 1 --until 145
  Remove-Item Env:INGEST_API_KEY
  ```

  Recordings are ingested strictly in order (no future data), only per-recording features and the file's SHA-256
  are stored (no raw waveforms), and every view labels the data "Real measured laboratory data — historical replay".
- Derived artifacts in `backend/models/` (`xjtu_bearing_c1_v1.joblib`: lifetime statistics; `xjtu_bearing_warning_v1.json`:
  detector configuration and held-out summary) contain aggregate numbers only, no recordings. They are already in the
  public repository. If you decide they should not be published, delete them: the API then reports the lifetime
  baseline and warning detector as unavailable instead of inventing values.

## Redeploy and roll back

- Both hosts redeploy on every push to `main`. Render: Manual Deploy → Deploy latest commit. Vercel: Redeploy.
- Roll back: Render → Events → select an earlier deploy → Rollback. Vercel → Deployments → earlier deployment →
  Promote to Production. Firestore data is not affected by either.
- Changing `VITE_*` values requires a new Vercel build.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| UI shows "Backend offline", first load slow | Render service waking from sleep (~1 min); retry. |
| `/api/ready` → `database: not configured` | Secret file missing, or `GOOGLE_APPLICATION_CREDENTIALS` path wrong. |
| `/api/ready` → `database: unreachable` | Wrong `FIREBASE_PROJECT_ID`, or Firestore not created. |
| Browser console: CORS error | Frontend origin missing from `CORS_ORIGINS` (exact scheme + host, no trailing slash). |
| Sign-in: "This sign-in method is not enabled" | Enable Email/Password or Anonymous in Firebase Authentication. |
| Sign-in popup error about domain | Add the Vercel domain to Firebase Authorized domains. |
| Writes return 401 | Token missing/expired; sign in again. 403: role lacks permission. |
| Simulation returns 429 | Shared cooldown or daily cap reached (resets 00:00 UTC). |
| Operator shown as "Read-only" after role change | Sign out and in again so the token carries the new claim. |
