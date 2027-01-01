"""Step 3c/4 - independent evaluation + optimisation analysis.

1. Re-loads every SAVED model, re-scores it on the held-out test period and checks it reproduces train.py's numbers.
2. Looks for avoidable consumption (off-hours / standby load, demand peaks) and estimates possible savings.
Writes reports/report.md and reports/optimization.json
"""
import argparse
import sys
from pathlib import Path

import joblib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DOMAINS, MODELS, REPORTS, now_iso, read_json, write_json  # noqa: E402
from prepare_data import load_series, series_for, split_task  # noqa: E402
from train import score  # noqa: E402


def verify(rep):
    rows = []
    for d, ent in rep["domains"].items():
        for key, t in ent["tasks"].items():
            b = joblib.load(MODELS / f"{d}_{t['freq']}_h{t['horizon']}.joblib")
            y = series_for(d, t["freq"])
            _, _, Xte, yte, _ = split_task(y, t["freq"], t["horizon"])
            s = score(yte, b["model"].predict(Xte[b["features"]]))
            saved = t["models"][t["best"]]["test"]
            rows.append({"domain": d, "task": key, "model": b["name"], "mae": s["mae"], "r2": s["r2"], "matches_train_report": bool(abs(s["mae"] - saved["mae"]) < 1e-6)})
    return rows


def optimise(domain, rate):
    y = load_series(domain).dropna()
    hr = y.index.hour
    base = float(y.quantile(0.10))
    off = y[(hr < 6) | (hr >= 22)]
    excess_per_hour = float(np.clip(off - base, 0, None).mean())
    off_hours_year = 8 * 365
    p95 = float(y.quantile(0.95))
    peak_hours = y[y > p95]
    return {"mean_kwh_per_hour": round(float(y.mean()), 3), "baseload_kwh": round(base, 3), "off_hours_mean_kwh": round(float(off.mean()), 3),
            "off_hours_excess_kwh_per_year": round(excess_per_hour * off_hours_year, 1), "savings_if_halved_kwh_per_year": round(excess_per_hour * off_hours_year * 0.5, 1),
            "savings_if_halved_cost_per_year": round(excess_per_hour * off_hours_year * 0.5 * rate, 1), "p95_kwh": round(p95, 3),
            "peak_hours_per_year": int(len(peak_hours) / len(y) * 8760), "peak_shave_10pct_kwh_per_year": round(float((peak_hours * 0.10).sum() / len(y) * 8760), 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rate", type=float, default=7.0, help="price per kWh used for the savings estimate")
    a = ap.parse_args()
    rep = read_json(REPORTS / "metrics.json")
    if not rep:
        sys.exit("No reports/metrics.json - run train.py first")
    ver = verify(rep)
    opt = {d: optimise(d, a.rate) for d in rep["domains"]}
    write_json(REPORTS / "optimization.json", {"generated_at": now_iso(), "rate": a.rate, "domains": opt})
    L = ["# AI Energy Brain - model report", f"Generated {now_iso()}", "",
         "Validation: chronological 80/20 split (gap = horizon); model chosen with TimeSeriesSplit cross-validation; final scores are on the unseen later 20%.", ""]
    for d, ent in rep["domains"].items():
        L += [f"## {d} - {ent['meta']['label']}", f"{ent['meta']['rows']} hourly rows, {ent['meta']['start']} to {ent['meta']['end']} ({ent['meta']['source_file']})", "",
              "| task | best model | CV MAE | test MAE | test RMSE | test R2 | baseline MAE | gain vs baseline |", "|---|---|---|---|---|---|---|---|"]
        for k, t in ent["tasks"].items():
            m = t["models"][t["best"]]
            L.append(f"| {k} | {t['best']} | {m['cv_mae_mean']:.4f} | {m['test']['mae']:.4f} | {m['test']['rmse']:.4f} | {m['test']['r2']:.3f} | {t['baseline']['mae']:.4f} | {t['improvement_vs_baseline_pct']:+.1f}% |")
        for s in ent["skipped"]:
            L.append(f"| {s['freq']}_h{s['horizon']} | skipped | | | | | | {s['reason']} |")
        L.append("")
        o = opt[d]
        L += [f"Optimisation: base load {o['baseload_kwh']} kWh/h; off-hours (22:00-06:00) excess ~{o['off_hours_excess_kwh_per_year']} kWh/year; halving it saves ~{o['savings_if_halved_kwh_per_year']} kWh/year.", ""]
    L += ["## Saved-model check", "| domain | task | model | MAE | R2 | reproduces train report |", "|---|---|---|---|---|---|"]
    L += [f"| {r['domain']} | {r['task']} | {r['model']} | {r['mae']:.4f} | {r['r2']:.3f} | {'yes' if r['matches_train_report'] else 'NO'} |" for r in ver]
    (REPORTS / "report.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    bad = [r for r in ver if not r["matches_train_report"]]
    print(f"verified {len(ver)} saved models" + (f"; {len(bad)} MISMATCH" if bad else " - all reproduce the training report"))
    print("wrote reports/report.md and reports/optimization.json")


if __name__ == "__main__":
    main()
