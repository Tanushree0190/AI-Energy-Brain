"""Step 3b - train, cross-validate and test forecasting models for every domain and horizon.

For each task three models are compared with a naive baseline:
  ridge (linear), random_forest, gradient_boosting.
Model selection uses TimeSeriesSplit cross-validation (past -> future folds, never shuffled) on the training
part; the final score is measured once on a held-out, later test period. The best model is saved to models/.
"""
import argparse
import sys
import time
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import TimeSeriesSplit, cross_validate
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DOMAINS, MODELS, PROCESSED, REPORTS, now_iso, read_json, write_json  # noqa: E402
from prepare_data import available_tasks, series_for, split_task  # noqa: E402


def score(y, p):
    y, p = np.asarray(y, float), np.asarray(p, float)
    denom = (np.abs(y) + np.abs(p)) / 2
    return {"mae": float(mean_absolute_error(y, p)), "rmse": float(np.sqrt(mean_squared_error(y, p))), "r2": float(r2_score(y, p)),
            "smape_pct": float(np.mean(np.where(denom == 0, 0, np.abs(y - p) / np.where(denom == 0, 1, denom))) * 100)}


def model_zoo(quick):
    trees = 40 if quick else 100
    return {
        "ridge": make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
        "random_forest": RandomForestRegressor(n_estimators=trees, max_depth=12, min_samples_leaf=5, n_jobs=-1, random_state=42),
        "gradient_boosting": HistGradientBoostingRegressor(max_iter=150 if not quick else 80, learning_rate=0.08, random_state=42),
    }


def run_task(domain, freq, h, quick):
    y = series_for(domain, freq)
    Xtr, ytr, Xte, yte, base = split_task(y, freq, h)
    ok = base.notna().values
    if len(Xtr) < 100 or len(Xte) < 24:
        return None
    cv = TimeSeriesSplit(n_splits=3 if quick else 5, gap=h)
    results, fitted = {}, {}
    for name, model in model_zoo(quick).items():
        t0 = time.time()
        cvres = cross_validate(model, Xtr, ytr, cv=cv, scoring={"mae": "neg_mean_absolute_error", "rmse": "neg_root_mean_squared_error", "r2": "r2"})
        model.fit(Xtr, ytr)
        pred = model.predict(Xte)
        results[name] = {"cv_mae_mean": float(-cvres["test_mae"].mean()), "cv_mae_std": float(cvres["test_mae"].std()),
                         "cv_rmse_mean": float(-cvres["test_rmse"].mean()), "cv_r2_mean": float(cvres["test_r2"].mean()),
                         "test": score(yte, pred), "fit_seconds": round(time.time() - t0, 1)}
        fitted[name] = (model, pred)
    best = min(results, key=lambda k: results[k]["cv_mae_mean"])        # chosen on CV only, never on the test set
    model, pred = fitted[best]
    baseline = score(yte[ok], base.values[ok])
    gain = (1 - results[best]["test"]["mae"] / baseline["mae"]) * 100 if baseline["mae"] else 0.0
    step = "h" if freq == "hourly" else "D"
    keep = 168 if freq == "hourly" else 90
    tgt_ts = (Xte.index + (h if freq == "hourly" else h) * (np.timedelta64(1, step)))[-keep:]
    imp = None
    if hasattr(model, "feature_importances_"):
        imp = dict(sorted(zip(Xtr.columns, map(float, model.feature_importances_)), key=lambda kv: -kv[1])[:6])
    MODELS.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "features": list(Xtr.columns), "domain": domain, "freq": freq, "horizon": h, "name": best, "trained_at": now_iso()},
                MODELS / f"{domain}_{freq}_h{h}.joblib", compress=3)
    return {"freq": freq, "horizon": h, "n_train": int(len(Xtr)), "n_test": int(len(Xte)), "best": best, "models": results, "baseline": baseline,
            "improvement_vs_baseline_pct": round(float(gain), 1), "feature_importance": imp,
            "test_curve": {"ts": [str(t) for t in tgt_ts], "actual": [round(float(v), 4) for v in yte.values[-keep:]],
                           "predicted": [round(float(v), 4) for v in pred[-keep:]],
                           "baseline": [None if np.isnan(v) else round(float(v), 4) for v in base.values[-keep:]]}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--domains", nargs="*", default=DOMAINS)
    ap.add_argument("--quick", action="store_true", help="fewer trees / CV folds (faster)")
    a = ap.parse_args()
    report = {"generated_at": now_iso(), "quick": a.quick, "split": "chronological 80% train / 20% test (gap = horizon)", "cv": "TimeSeriesSplit",
              "domains": (read_json(REPORTS / "metrics.json", {}) or {}).get("domains", {})}   # keep domains not retrained now
    for d in a.domains:
        meta = read_json(PROCESSED / f"{d}_meta.json")
        if not meta:
            print(f"[{d}] no processed data - run clean_data.py first")
            continue
        tasks, skipped, n_days = available_tasks(d)
        entry = {"meta": {k: meta[k] for k in ("label", "is_real", "source_file", "rows", "start", "end", "days")}, "tasks": {},
                 "skipped": [{"freq": f, "horizon": h, "reason": f"needs more history (have {n_days} complete days)"} for f, h in skipped]}
        for freq, h in tasks:
            t0 = time.time()
            r = run_task(d, freq, h, a.quick)
            if r:
                entry["tasks"][f"{freq}_h{h}"] = r
                print(f"[{d}] {freq} +{h}: best={r['best']}  test MAE={r['models'][r['best']]['test']['mae']:.4f}  R2={r['models'][r['best']]['test']['r2']:.3f}  "
                      f"vs baseline {r['improvement_vs_baseline_pct']:+.1f}%  ({time.time() - t0:.0f}s)")
        report["domains"][d] = entry
    write_json(REPORTS / "metrics.json", report)
    print("saved reports/metrics.json")


if __name__ == "__main__":
    main()
