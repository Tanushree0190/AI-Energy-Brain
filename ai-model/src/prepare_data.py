"""Step 3a - turn the cleaned hourly series into supervised learning tables (features X, target y).

For a forecast horizon h the model sees data up to time t and predicts consumption at t+h.
Features: calendar of the TARGET time (hour, weekday, month), recent lags, rolling means.
The same function is used for training and for live prediction, so they can never disagree.
"""
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import PROCESSED, HORIZONS, MIN_DAILY_ROWS  # noqa: E402

STEP = {"hourly": pd.Timedelta(hours=1), "daily": pd.Timedelta(days=1)}


def load_series(domain):
    df = pd.read_csv(PROCESSED / f"{domain}_hourly.csv", parse_dates=["timestamp"])
    return df.set_index("timestamp")["kwh"].asfreq("h")                      # regular hourly index, gaps = NaN


def to_daily(hourly):
    d = hourly.resample("D").agg(["sum", "count"])
    return d["sum"].where(d["count"] == 24)                                  # keep only complete days


def series_for(domain, freq):
    h = load_series(domain)
    return h if freq == "hourly" else to_daily(h)


def feature_frame(y, freq, h):
    """Feature table indexed by 'now'. Row t uses only values up to t. Target time = t + h."""
    tgt = y.index + h * STEP[freq]
    X = pd.DataFrame(index=y.index)
    if freq == "hourly":
        X["t_hour_sin"] = np.sin(2 * math.pi * tgt.hour / 24)
        X["t_hour_cos"] = np.cos(2 * math.pi * tgt.hour / 24)
        X["t_dow"] = tgt.dayofweek
        X["t_weekend"] = (tgt.dayofweek >= 5).astype(int)
        X["t_month"] = tgt.month
        for lag in (0, 1, 2, 3, 6, 12, 24, 48, 168):
            X[f"lag_{lag}"] = y.shift(lag)
        X["roll_24"] = y.rolling(24).mean()
        X["roll_168"] = y.rolling(168).mean()
    else:
        X["t_dow"] = tgt.dayofweek
        X["t_month"] = tgt.month
        for lag in (0, 1, 2, 7, 14, 28):
            X[f"lag_{lag}"] = y.shift(lag)
        X["roll_7"] = y.rolling(7).mean()
        X["roll_28"] = y.rolling(28).mean()
    return X


def make_xy(y, freq, h):
    d = feature_frame(y, freq, h)
    d["target"] = y.shift(-h)
    d = d.dropna()
    return d.drop(columns="target"), d["target"]


def baseline_shift(freq, h):
    """Seasonal-naive baseline: predict 'same time one day (hourly) / one week (daily) earlier'."""
    if freq == "hourly":
        return 24 - h if h <= 24 else 0
    k = math.ceil(h / 7)
    return 7 * k - h


def split_task(y, freq, h, test_frac=0.2):
    """Chronological 80/20 split with a gap of h steps so no training target overlaps the test period."""
    X, t = make_xy(y, freq, h)
    cut = int(len(X) * (1 - test_frac))
    base = y.shift(baseline_shift(freq, h)).reindex(X.index)
    return X.iloc[:cut], t.iloc[:cut], X.iloc[cut + h:], t.iloc[cut + h:], base.iloc[cut + h:]


def available_tasks(domain):
    """List the (freq, horizon) tasks that this domain's amount of data can support."""
    hourly = load_series(domain)
    tasks = [("hourly", h) for h in HORIZONS["hourly"] if hourly.notna().sum() > 24 * 21]   # >= 3 weeks
    daily = to_daily(hourly).dropna()
    tasks += [("daily", h) for h in HORIZONS["daily"] if len(daily) >= MIN_DAILY_ROWS[h]]
    skipped = [("daily", h) for h in HORIZONS["daily"] if len(daily) < MIN_DAILY_ROWS[h]]
    return tasks, skipped, len(daily)
