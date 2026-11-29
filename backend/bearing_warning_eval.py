"""Held-out evaluation of vibration degradation warnings on measured XJTU-SY bearings.

Usage:
    py backend/bearing_warning_eval.py

Reuses the Batch 5C feature cache (backend/data/xjtu_sy/features.json); no raw data is re-read and no RUL
model is retrained.

What can and cannot be measured: XJTU-SY gives each bearing's **experimental failure endpoint** (the test
stopped when vibration amplitude exceeded 10x its normal maximum). It does **not** give independently
labelled degradation-onset times. Warnings are therefore scored against the endpoint:
- lead time: failure minute (last recording) minus the first alarm minute;
- missed warning: no alarm, or the first alarm only at the final recording (lead 0);
- premature alert (proxy): first alarm in the first half of the bearing's life. A real early defect could
  produce such an alert, so this is a proxy, not a confirmed false alarm;
- persistence: share of recordings from the first alarm to the end in which the alarm condition holds.

Selection rule (fixed before evaluation): minimise (missed + premature) over the selection bearings;
ties broken by the higher median lead fraction (lead / life), then by fewer premature alerts.

Protocols (complete bearings only, never windows):
- leave-one-bearing-out: select on the other 14 bearings, score the held-out bearing;
- leave-one-condition-out: select on the 10 bearings of two conditions, score the five of the third.
The 2x RMS observation in Batch 5C came from looking at all 15 bearings; its inclusion in the grid is
therefore not independent evidence, and only the held-out numbers below count as evaluation.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app import bearing_warning as bw  # noqa: E402

CACHE = ROOT / "backend" / "data" / "xjtu_sy" / "features.json"
REPORT = ROOT / "backend" / "reports" / "xjtu_sy" / "warning_evaluation.json"
CONFIG_PATH = ROOT / "backend" / "models" / "xjtu_bearing_warning_v1.json"
REPLAY_BEARING = "Bearing1_3"

GRID = (
    [{"kind": "threshold", "T": t, "m": m} for t in (1.5, 2.0, 3.0, 4.0) for m in (1, 3, 5)]
    + [{"kind": "rolling", "T": t, "w": 5} for t in (1.5, 2.0, 3.0, 4.0)]
    + [{"kind": "cusum", "k": k, "h": h} for k in (0.5, 1.0) for h in (5.0, 10.0, 20.0)]
)


def score_bearing(item: dict, config: dict) -> dict:
    state = bw.evaluate_state(item["records"], config)
    life = item["totalRecordings"]
    failure_minute = life - 1
    first = state["firstAlarmSequence"]
    if first is None:
        return {"warned": False, "missed": True, "premature": False, "leadMinutes": None, "leadFraction": None,
                "persistence": None, "firstAlarmMinute": None}
    minute = first - 1
    lead = failure_minute - minute
    return {"warned": True, "missed": lead <= 0, "premature": minute < life / 2, "leadMinutes": lead,
            "leadFraction": round(lead / life, 4), "persistence": state["persistence"], "firstAlarmMinute": minute}


def clopper_pearson(k: int, n: int) -> list[float]:
    """Exact two-sided 95% binomial interval for k events in n bearings."""
    from scipy.stats import beta

    low = 0.0 if k == 0 else float(beta.ppf(0.025, k, n - k + 1))
    high = 1.0 if k == n else float(beta.ppf(0.975, k + 1, n - k))
    return [round(low, 3), round(high, 3)]


def summarise(results: dict) -> dict:
    leads = [r["leadMinutes"] for r in results.values() if r["warned"] and not r["missed"]]
    fractions = [r["leadFraction"] for r in results.values() if r["warned"] and not r["missed"]]
    persistence = [r["persistence"] for r in results.values() if r["persistence"] is not None]
    return {
        "bearings": len(results),
        "missed": sum(r["missed"] for r in results.values()),
        "premature": sum(r["premature"] for r in results.values()),
        "warnedInSecondHalf": sum(r["warned"] and not r["missed"] and not r["premature"] for r in results.values()),
        "medianLeadMinutes": median(leads) if leads else None,
        "leadMinutesRange": [min(leads), max(leads)] if leads else None,
        "medianLeadFraction": round(median(fractions), 4) if fractions else None,
        "medianPersistence": round(median(persistence), 3) if persistence else None,
    }


def objective(summary: dict) -> tuple:
    return (summary["missed"] + summary["premature"], -(summary["medianLeadFraction"] or 0), summary["premature"])


def select(features: dict, names: list[str]) -> tuple[dict, dict]:
    table = []
    for config in GRID:
        summary = summarise({n: score_bearing(features[n], config) for n in names})
        table.append((objective(summary), config, summary))
    table.sort(key=lambda row: row[0])
    return table[0][1], table[0][2]


def main() -> None:
    features = json.loads(CACHE.read_text(encoding="utf-8"))
    names = sorted(features)
    conditions = {n: features[n]["condition"] for n in names}

    lobo = {}
    for held in names:
        config, train_summary = select(features, [n for n in names if n != held])
        lobo[held] = {"condition": conditions[held], "life": features[held]["totalRecordings"],
                      "selected": config, "selectedRule": bw.describe(config),
                      "selectionSummary": train_summary, **score_bearing(features[held], config)}
    loco = {}
    for condition in (1, 2, 3):
        test = [n for n in names if conditions[n] == condition]
        config, train_summary = select(features, [n for n in names if conditions[n] != condition])
        per = {n: score_bearing(features[n], config) for n in test}
        loco[str(condition)] = {"selected": config, "selectedRule": bw.describe(config),
                                "selectionSummary": train_summary, "heldOut": summarise(per), "perBearing": per}

    descriptive = []
    for config in GRID:
        summary = summarise({n: score_bearing(features[n], config) for n in names})
        descriptive.append({"config": config, "rule": bw.describe(config), **summary})

    app_config, app_summary = select(features, [n for n in names if n != REPLAY_BEARING])
    held = summarise(lobo)
    uncertainty = {
        "missedRate95CI": clopper_pearson(held["missed"], held["bearings"]),
        "prematureRate95CI": clopper_pearson(held["premature"], held["bearings"]),
        "note": "Exact (Clopper-Pearson) intervals over 15 held-out bearings; the small sample dominates uncertainty.",
    }
    report = {
        "method": __doc__.split("What can and cannot be measured:")[1].strip(),
        "heldOutUncertainty": uncertainty,
        "grid": GRID,
        "leaveOneBearingOut": {"perBearing": lobo, "heldOut": summarise(lobo)},
        "leaveOneConditionOut": loco,
        "allBearingsInSample": {"note": "Every configuration scored on all 15 bearings. In-sample and descriptive "
                                        "only; not evidence of performance.", "table": descriptive},
        "applicationDetector": {"config": app_config, "rule": bw.describe(app_config),
                                "selectedOn": [n for n in names if n != REPLAY_BEARING], "selectionSummary": app_summary},
    }
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    CONFIG_PATH.write_text(json.dumps({
        "version": "xjtu-sy-bearing-warning-v1", "config": app_config, "rule": bw.describe(app_config),
        "selectedOn": report["applicationDetector"]["selectedOn"], "excludedReplayBearing": REPLAY_BEARING,
        "heldOutEvaluation": {"leaveOneBearingOut": report["leaveOneBearingOut"]["heldOut"],
                              "leaveOneConditionOut": {c: v["heldOut"] for c, v in loco.items()}},
        "status": "provisional",
        "note": "Selected on 14 laboratory bearings; not a validated operating limit for any industrial machine.",
    }, indent=2) + "\n", encoding="utf-8")

    print("LOBO held-out:", json.dumps(report["leaveOneBearingOut"]["heldOut"]))
    for n, r in lobo.items():
        print(f"  {n:11s} life {r['life']:5d} | {r['selectedRule']:42s} | first alarm {r['firstAlarmMinute']} "
              f"lead {r['leadMinutes']} missed {r['missed']} premature {r['premature']} persistence {r['persistence']}")
    for c, v in loco.items():
        print(f"LOCO test condition {c}: {v['selectedRule']} -> {json.dumps(v['heldOut'])}")
    print("Application detector:", bw.describe(app_config), json.dumps(app_summary))


if __name__ == "__main__":
    main()
