"""Step 2 - clean and standardise every raw dataset into one hourly kWh series per domain.

Output: data/processed/<domain>_hourly.csv   columns: timestamp, kwh
        data/processed/<domain>_meta.json    source file, REAL/SYNTHETIC flag and a log of cleaning actions
Cleaning actions: parse timestamps, drop duplicates, remove negatives / impossible values, convert units
to kWh per hour, fill short gaps (<= 6 h) by interpolation, drop longer gaps, cap extreme outliers.
"""
import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import RAW, PROCESSED, DOMAINS, write_json, now_iso  # noqa: E402


# ---------- loaders: each returns a DataFrame with `timestamp` and `kwh` at its native interval ----------
def load_uci_household(path):
    df = pd.read_csv(path, sep=";", na_values=["?"], low_memory=False)
    ts = pd.to_datetime(df["Date"] + " " + df["Time"], format="%d/%m/%Y %H:%M:%S", errors="coerce")
    kw = pd.to_numeric(df["Global_active_power"], errors="coerce")          # kW, 1-minute average
    return pd.DataFrame({"timestamp": ts, "kw": kw}), "kw_mean"


def load_uci_steel(path):
    df = pd.read_csv(path)
    ts = pd.to_datetime(df["date"], format="%d/%m/%Y %H:%M", errors="coerce")
    return pd.DataFrame({"timestamp": ts, "kwh": pd.to_numeric(df["Usage_kWh"], errors="coerce")}), "kwh_sum"   # 15-min kWh


def load_bdg2(path):
    df = pd.read_csv(path)
    tcol = df.columns[0]
    num = df.drop(columns=[tcol]).apply(pd.to_numeric, errors="coerce")
    usable = num.loc[:, (num.notna().sum() > 0.8 * len(num)) & (num.std() > 0)]
    best = usable.notna().sum().idxmax()                                      # building with the most complete data
    return pd.DataFrame({"timestamp": pd.to_datetime(df[tcol], errors="coerce"), "kwh": num[best]}), "kwh_hourly:" + str(best)


def load_generic(path):
    """Any CSV with a timestamp column and one numeric energy/power column."""
    df = pd.read_csv(path, sep=None, engine="python")
    tcol = next((c for c in df.columns if any(k in c.lower() for k in ("time", "date", "stamp"))), df.columns[0])
    ts = pd.to_datetime(df[tcol], errors="coerce")
    cands = [c for c in df.columns if c != tcol and pd.api.types.is_numeric_dtype(df[c])]
    pref = [c for c in cands if any(k in c.lower() for k in ("kwh", "energy", "usage", "power", "consum"))] or cands
    if not pref:
        raise ValueError(f"{path.name}: no numeric energy column found")
    col = pref[0]
    unit = "kw_mean" if "kwh" not in col.lower() and "power" in col.lower() else "kwh_sum"
    out = pd.DataFrame({"timestamp": ts, ("kw" if unit == "kw_mean" else "kwh"): pd.to_numeric(df[col], errors="coerce")})
    return out, unit


def pick_file(domain):
    folder = RAW / domain
    files = sorted(p for p in folder.rglob("*") if p.suffix.lower() in (".csv", ".txt"))
    real = [p for p in files if not p.name.startswith("SYNTHETIC")]
    syn = [p for p in files if p.name.startswith("SYNTHETIC")]
    return (real[0], True) if real else ((syn[0], False) if syn else (None, False))


def to_hourly(df, unit):
    df = df.dropna(subset=["timestamp"]).drop_duplicates("timestamp").sort_values("timestamp").set_index("timestamp")
    if unit == "kw_mean":                                                   # power samples -> average kW over the hour = kWh in that hour
        s = df["kw"].resample("h").agg(["mean", "count"])
        return s["mean"].where(s["count"] >= 20)                            # need >=20 of 60 minute-samples
    s = df["kwh"].resample("h").agg(["sum", "count"])
    per = pd.Series(df.index).diff().median()
    expected = max(1, int(round(pd.Timedelta("1h") / per))) if pd.notna(per) and per < pd.Timedelta("1h") else 1
    return s["sum"].where(s["count"] >= max(1, int(expected * 0.75)))       # hour must be >=75% covered


def clean(domain):
    path, is_real = pick_file(domain)
    if path is None:
        return None
    log = []
    name = path.name.lower()
    if "household_power" in name:
        raw, unit = load_uci_household(path)
    elif "steel" in name:
        raw, unit = load_uci_steel(path)
    elif "electricity_cleaned" in name:
        raw, unit = load_bdg2(path)
    elif name.startswith("synthetic"):
        d = pd.read_csv(path, parse_dates=["timestamp"])
        raw, unit = d, "kwh_sum"
    else:
        raw, unit = load_generic(path)
    log.append(f"loaded {len(raw)} raw rows from {path.name} ({unit})")
    bad_ts = int(raw["timestamp"].isna().sum()); dups = int(raw["timestamp"].duplicated().sum())
    log.append(f"dropped {bad_ts} rows with unreadable timestamps and {dups} duplicate timestamps")
    s = to_hourly(raw, unit)
    log.append(f"resampled to {len(s)} hourly points")
    neg = int((s < 0).sum()); s = s.where(s >= 0)
    log.append(f"removed {neg} negative values")
    miss_before = int(s.isna().sum())
    s = s.interpolate(limit=6, limit_area="inside")                         # fill gaps of up to 6 hours
    filled = miss_before - int(s.isna().sum())
    log.append(f"interpolated {filled} missing hours (gaps <= 6 h); {int(s.isna().sum())} hours left missing and dropped")
    s = s.dropna()
    cap = float(s.quantile(0.999) * 1.5) if len(s) else 0.0
    n_cap = int((s > cap).sum()); s = s.clip(upper=cap)
    log.append(f"capped {n_cap} extreme outliers above {cap:.3f} kWh")
    out = s.rename("kwh").reset_index().rename(columns={"index": "timestamp"})
    out.columns = ["timestamp", "kwh"]
    PROCESSED.mkdir(parents=True, exist_ok=True)
    out.to_csv(PROCESSED / f"{domain}_hourly.csv", index=False)
    meta = {"domain": domain, "source_file": path.name, "is_real": bool(is_real), "label": "REAL DATA" if is_real else "SYNTHETIC STAND-IN (not real data)",
            "rows": int(len(out)), "start": str(out["timestamp"].min()), "end": str(out["timestamp"].max()), "days": round(len(out) / 24, 1),
            "mean_kwh_per_hour": round(float(out["kwh"].mean()), 4), "cleaning_log": log, "cleaned_at": now_iso()}
    write_json(PROCESSED / f"{domain}_meta.json", meta)
    return meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--domains", nargs="*", default=DOMAINS)
    a = ap.parse_args()
    for d in a.domains:
        m = clean(d)
        print(f"[{d}] " + ("no raw file - run download_data.py first" if m is None else f"{m['label']}: {m['rows']} hourly rows ({m['start']} -> {m['end']})"))
        if m:
            for line in m["cleaning_log"]:
                print("   -", line)


if __name__ == "__main__":
    main()
