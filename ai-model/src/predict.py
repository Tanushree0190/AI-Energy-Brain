"""Step 6 - use the trained models to forecast. Called by the Node backend (--json) and usable on its own.

  python src/predict.py --list
  python src/predict.py --domain industrial --horizon 24 --json
  python src/predict.py --domain residential --horizon 6 --json --recent-file my_last_200_hours.json --end "2026-12-03 15:00"

Without --recent the latest window of the processed dataset is used. With --recent you supply the newest
hourly kWh readings (oldest first, at least 170 values) and --end = timestamp of the newest value.
"""
import argparse
import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MODELS, PROCESSED, REPORTS, read_json  # noqa: E402
from prepare_data import STEP, baseline_shift, feature_frame, series_for  # noqa: E402


def list_models():
    return sorted(p.stem for p in MODELS.glob("*.joblib"))


def load(domain, freq, h):
    p = MODELS / f"{domain}_{freq}_h{h}.joblib"
    if not p.exists():
        raise FileNotFoundError(f"No trained model for {domain} {freq} +{h}. Run: python src/run_pipeline.py")
    return joblib.load(p)


def forecast(domain, h, freq="hourly", recent=None, end=None):
    bundle = load(domain, freq, h)
    if recent is not None:
        if len(recent) < 170:
            raise ValueError("Provide at least 170 recent hourly kWh values (oldest first).")
        end_ts = pd.Timestamp(end) if end else pd.Timestamp.now().floor("h")
        y = pd.Series(np.asarray(recent, float), index=pd.date_range(end=end_ts, periods=len(recent), freq="h"))
        src = "your supplied readings"
    else:
        y = series_for(domain, freq)
        src = f"latest window of the {domain} dataset"
    X = feature_frame(y, freq, h)
    row = X.iloc[[-1]][bundle["features"]]
    if row.isna().any(axis=None):
        raise ValueError("The latest window has gaps, so the model cannot build its features.")
    pred = float(bundle["model"].predict(row)[0])
    now = y.index[-1]
    shift = baseline_shift(freq, h)
    base = y.shift(shift).iloc[-1]
    return {"domain": domain, "freq": freq, "horizon": h, "unit": "kWh per hour" if freq == "hourly" else "kWh per day", "based_on": src, "from": str(now),
            "target_time": str(now + h * STEP[freq]), "predicted_kwh": round(max(pred, 0.0), 4), "baseline_kwh": None if pd.isna(base) else round(float(base), 4),
            "model": bundle["name"], "trained_at": bundle["trained_at"]}


def forecast_bundle(domain, h, freq="hourly", recent=None, end=None):
    out = forecast(domain, h, freq, recent, end)
    meta = read_json(PROCESSED / f"{domain}_meta.json", {})
    out["data_label"] = meta.get("label", "unknown")
    out["is_real_data"] = bool(meta.get("is_real"))
    rep = read_json(REPORTS / "metrics.json", {})
    task = rep.get("domains", {}).get(domain, {}).get("tasks", {}).get(f"{freq}_h{h}")
    if task:
        t = task["models"][task["best"]]
        out["expected_error"] = {"test_mae": round(t["test"]["mae"], 4), "test_r2": round(t["test"]["r2"], 3), "cv_mae": round(t["cv_mae_mean"], 4)}
    y = series_for(domain, freq) if recent is None else None
    if y is not None:
        tail = y.dropna().iloc[-48:] if freq == "hourly" else y.dropna().iloc[-30:]
        out["recent"] = [{"ts": str(i), "kwh": round(float(v), 4)} for i, v in tail.items()]
    curve = []
    if freq == "hourly":
        for hh in (1, 6, 12, 24):
            try:
                f = forecast(domain, hh, "hourly", recent, end)
                curve.append({"horizon": hh, "target_time": f["target_time"], "kwh": f["predicted_kwh"]})
            except Exception:                                               # noqa: BLE001
                pass
    out["curve"] = curve
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--domain")
    ap.add_argument("--horizon", type=int, default=1)
    ap.add_argument("--freq", default="hourly", choices=["hourly", "daily"])
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--recent-file")
    ap.add_argument("--end")
    a = ap.parse_args()
    if a.list:
        print(json.dumps(list_models()))
        return
    try:
        recent = json.loads(Path(a.recent_file).read_text()) if a.recent_file else None
        res = forecast_bundle(a.domain, a.horizon, a.freq, recent, a.end)
        print(json.dumps(res) if a.json else json.dumps(res, indent=2))
    except Exception as e:                                                  # noqa: BLE001
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
