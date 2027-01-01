"""Shared paths, constants and small helpers for the AI Energy Brain ML pipeline."""
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # .../ai-model
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
MODELS = ROOT / "models"
REPORTS = ROOT / "reports"
DOMAINS = ["residential", "commercial", "industrial"]

# Forecast horizons. Hourly data: 1/6/12/24 hours. Daily data: 7 and 30 days.
# 365 days needs at least ~3 years of history, so it is skipped automatically for small samples.
HORIZONS = {"hourly": [1, 6, 12, 24], "daily": [7, 30, 365]}
MIN_DAILY_ROWS = {7: 120, 30: 150, 365: 1100}   # minimum number of days required for a daily horizon


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def write_json(path, obj):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(obj, indent=2, default=str), encoding="utf-8")


def read_json(path, default=None):
    p = Path(path)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default
