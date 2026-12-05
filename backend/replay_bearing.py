"""Historical replay of recorded XJTU-SY bearing data through the ingestion API.

Usage:
    py backend/replay_bearing.py --bearing-dir backend/data/xjtu_sy/extracted/XJTU-SY_Bearing_Datasets/35Hz12kN/Bearing1_3 \
        --asset-id xjtu-bearing1-3 --condition 1 [--until 120] [--api http://127.0.0.1:8000/api]

Each recording file (1.csv, 2.csv, ...) is sent unchanged, in recording order, to
POST /api/bearing-assets/{id}/measurements/csv. The script never reads or sends the bearing's lifetime or
failure time; ``--until`` stops the replay part-way so the asset is assessed mid-life. This is historical
replay of laboratory recordings, not live monitoring.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

CONDITION_FOLDERS = {1: "35Hz12kN", 2: "37.5Hz11kN", 3: "40Hz10kN"}
# Stored with the asset and shown wherever its data appears. The dataset is published by its author under CC BY 4.0
# (Zenodo record 24373802); the authors' repository makes it publicly available and asks users to cite the paper.
DATASET_ATTRIBUTION = {
    "name": "XJTU-SY bearing datasets",
    "providers": "Xi'an Jiaotong University and Changxing Sumyoung Technology Co., Ltd.",
    "citation": ("B. Wang, Y. Lei, N. Li, N. Li, \"A Hybrid Prognostics Approach for Estimating Remaining Useful Life of "
                 "Rolling Element Bearings\", IEEE Transactions on Reliability 69(1):401-412, 2020, "
                 "DOI 10.1109/TR.2018.2882682"),
    "license": "CC BY 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "url": "https://zenodo.org/records/24373802",
    "authorsPage": "https://github.com/WangBiaoXJTU/xjtu-sy-bearing-datasets",
    "modifications": "Per-recording vibration features computed from the original CSV files; raw waveforms are not stored",
}


def request(method: str, url: str, body: bytes | None = None, content_type: str = "application/json") -> tuple[int, dict]:
    headers = {"Content-Type": content_type}
    if os.getenv("INGEST_API_KEY"):  # required by the API for ingestion unless AUTH_MODE=local-dev on the emulator
        headers["X-Ingest-Key"] = os.environ["INGEST_API_KEY"]
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def recordings(bearing_dir: Path) -> list[Path]:
    files = sorted(bearing_dir.glob("*.csv"), key=lambda p: int(p.stem))
    if [int(p.stem) for p in files] != list(range(1, len(files) + 1)):
        raise SystemExit(f"{bearing_dir}: recordings are not numbered 1..N")
    return files


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--bearing-dir", type=Path, required=True)
    parser.add_argument("--asset-id", required=True)
    parser.add_argument("--condition", type=int, required=True, choices=sorted(CONDITION_FOLDERS))
    parser.add_argument("--until", type=int, default=None, help="last recording index to send")
    parser.add_argument("--api", default="http://127.0.0.1:8000/api")
    args = parser.parse_args()

    if args.bearing_dir.parent.name != CONDITION_FOLDERS[args.condition]:
        raise SystemExit(f"{args.bearing_dir} is not in the {CONDITION_FOLDERS[args.condition]} folder for condition {args.condition}")
    files = recordings(args.bearing_dir)
    base = f"{args.api}/bearing-assets/{urllib.parse.quote(args.asset_id)}"
    status, asset = request("GET", base)
    if status == 404:
        payload = {"name": f"XJTU-SY {args.bearing_dir.name} (historical replay)", "condition": args.condition,
                   "sourceDataset": {**DATASET_ATTRIBUTION, "bearing": args.bearing_dir.name,
                                     "folder": f"{args.bearing_dir.parent.name}/{args.bearing_dir.name}"}}
        status, asset = request("POST", base, json.dumps(payload).encode())
        if status != 200:
            raise SystemExit(f"register failed: {status} {asset}")
    start = int(asset.get("records", 0)) + 1
    stop = min(args.until or len(files), len(files))
    for sequence in range(start, stop + 1):
        path = files[sequence - 1]
        query = urllib.parse.urlencode({"sequence": sequence, "samplingRateHz": 25600, "unit": "g", "sourceFile": path.name})
        status, body = request("POST", f"{base}/measurements/csv?{query}", path.read_bytes(), "text/csv")
        if status != 200:
            raise SystemExit(f"recording {sequence} rejected: {status} {body}")
        prediction = body["prediction"]
        if sequence % 10 == 0 or sequence == stop:
            print(f"recording {sequence}: status {prediction['status']}, RUL {prediction.get('rulValue')} "
                  f"{prediction.get('rulUnit')}, HI {prediction.get('healthIndicator')}", flush=True)
    print(f"Replayed recordings {start}..{stop} of {args.bearing_dir.name} into {args.asset_id}")


if __name__ == "__main__":
    sys.exit(main())
