"""Step 1 - collect small samples of REAL public datasets into data/raw/<domain>/.

Usage:   python src/download_data.py                 (download what can be downloaded)
         python src/download_data.py --synthetic     (also create clearly-labelled SYNTHETIC stand-ins
                                                      for any domain that still has no real file)
Datasets (licenses are those of the original publishers - check before redistributing):
  residential : UCI Individual Household Electric Power Consumption (France, 1-minute)  -> first N rows kept
  industrial  : UCI Steel Industry Energy Consumption (South Korea, 15-minute, 35,040 rows, 2018)
  commercial  : Building Data Genome 2 (BDG2) hourly electricity -> first N rows kept
  Not auto-downloadable (need a browser/login): CEEW India smart meters, I-BLEND India, Ausgrid solar homes.
  Download them manually and drop the CSV into the matching data/raw/<domain>/ folder; the cleaner reads
  any CSV that has a timestamp column and one numeric energy/power column.
"""
import argparse
import io
import math
import sys
import urllib.request
import zipfile

import numpy as np
import pandas as pd

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))
from common import RAW, DOMAINS  # noqa: E402

UA = {"User-Agent": "AI-Energy-Brain-college-project/1.0"}
SOURCES = [
    ("residential", "UCI household power (France)", "https://archive.ics.uci.edu/static/public/235/individual+household+electric+power+consumption.zip", "zip", 200_000),
    ("industrial", "UCI steel industry (South Korea)", "https://archive.ics.uci.edu/static/public/851/steel+industry+energy+consumption.zip", "zip", None),
    ("commercial", "BDG2 electricity (international buildings)", "https://raw.githubusercontent.com/buds-lab/building-data-genome-project-2/master/data/meters/cleaned/electricity_cleaned.csv", "csv", 9000),
]
MANUAL = [
    ("residential", "CEEW India smart meters (CC0)", "download from the CEEW Harvard Dataverse page, save one CSV into data/raw/residential/"),
    ("commercial", "I-BLEND India (1-minute)", "download from the I-BLEND publication page, save one CSV into data/raw/commercial/"),
    ("industrial", "Ausgrid solar homes (Australia)", "download from the Ausgrid website, save one CSV into data/raw/industrial/ (used later for solar work)"),
]


def fetch(url, timeout=60):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout)


def download_one(domain, name, url, kind, max_rows):
    out = RAW / domain
    out.mkdir(parents=True, exist_ok=True)
    print(f"[{domain}] {name}\n   {url}")
    try:
        if kind == "zip":
            blob = fetch(url, 120).read()
            with zipfile.ZipFile(io.BytesIO(blob)) as z:
                for member in z.namelist():
                    if member.lower().endswith((".csv", ".txt")) and not member.endswith("/"):
                        target = out / member.split("/")[-1]
                        with z.open(member) as src, open(target, "wb") as dst:
                            if max_rows:                                   # keep only the first N lines (small sample)
                                for i, line in enumerate(src):
                                    if i > max_rows:
                                        break
                                    dst.write(line)
                            else:
                                dst.write(src.read())
                        print("   saved", target.relative_to(RAW.parent.parent))
        else:
            target = out / url.split("/")[-1]
            with fetch(url, 120) as src, open(target, "wb") as dst:
                for i, line in enumerate(src):
                    if i > (max_rows or 10**9):
                        break
                    dst.write(line)
            print("   saved", target.relative_to(RAW.parent.parent))
        return True
    except Exception as e:                                                  # noqa: BLE001
        print(f"   FAILED ({e}). Download it manually and put the file in data/raw/{domain}/")
        return False


# ---------- clearly-labelled synthetic stand-ins (only used when no real file exists) ----------
def synthetic(domain, days, base, amp, seed):
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2024-01-01", periods=days * 24, freq="h")
    h, dow, doy = idx.hour.values, idx.dayofweek.values, idx.dayofyear.values
    if domain == "residential":
        daily = 0.35 * np.exp(-((h - 7.5) ** 2) / 4) + 0.9 * np.exp(-((h - 20) ** 2) / 6)
    elif domain == "commercial":
        daily = 1.0 * ((h >= 8) & (h <= 18)) + 0.15
    else:
        daily = 0.7 + 0.3 * np.sin((h - 6) / 24 * 2 * math.pi) + 0.2 * ((h >= 6) & (h <= 22))
    week = np.where(dow >= 5, 0.7 if domain != "residential" else 1.15, 1.0)
    season = 1 + 0.15 * np.sin(doy / 365 * 2 * math.pi)
    kwh = base * (0.25 + daily) * week * season * (1 + rng.normal(0, 0.06, len(idx))) + amp * rng.random(len(idx))
    return pd.DataFrame({"timestamp": idx, "kwh": np.round(np.clip(kwh, 0, None), 4)})


def make_synthetic():
    spec = {"residential": (120, 1.2, 0.1, 1), "commercial": (180, 40.0, 2.0, 2), "industrial": (365, 55.0, 4.0, 3)}
    for d in DOMAINS:
        folder = RAW / d
        folder.mkdir(parents=True, exist_ok=True)
        has_real = any(f.suffix.lower() in (".csv", ".txt") and not f.name.startswith("SYNTHETIC") for f in folder.glob("*"))
        if has_real:
            continue
        days, base, amp, seed = spec[d]
        synthetic(d, days, base, amp, seed).to_csv(folder / f"SYNTHETIC_standin_{d}.csv", index=False)
        print(f"[{d}] no real file found -> wrote SYNTHETIC_standin_{d}.csv  (NOT real data; replace with a real dataset)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--synthetic", action="store_true", help="create labelled synthetic stand-ins for domains without a real file")
    ap.add_argument("--offline", action="store_true", help="skip downloads")
    a = ap.parse_args()
    if not a.offline:
        for s in SOURCES:
            download_one(*s)
    print("\nManual downloads (cannot be automated):")
    for d, n, how in MANUAL:
        print(f" - [{d}] {n}: {how}")
    if a.synthetic:
        print()
        make_synthetic()


if __name__ == "__main__":
    main()
