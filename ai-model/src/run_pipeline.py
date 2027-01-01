"""Run the whole pipeline: download -> clean -> train (+cross-validate +test) -> evaluate.
Progress is written to reports/status.json so the web app can show it.

  python src/run_pipeline.py                   real downloads if possible, synthetic stand-in for anything missing
  python src/run_pipeline.py --offline         skip downloads (use files already in data/raw)
  python src/run_pipeline.py --quick           faster, lighter models
"""
import argparse
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import REPORTS, now_iso, write_json  # noqa: E402

HERE = Path(__file__).resolve().parent


def step(name, args, status):
    status.update({"state": "running", "step": name, "updated_at": now_iso()})
    write_json(REPORTS / "status.json", status)
    t0 = time.time()
    p = subprocess.run([sys.executable, str(HERE / args[0]), *args[1:]], capture_output=True, text=True)
    status.setdefault("log", []).append({"step": name, "seconds": round(time.time() - t0, 1), "ok": p.returncode == 0, "output": (p.stdout + p.stderr)[-1500:]})
    if p.returncode != 0:
        status.update({"state": "error", "error": f"{name} failed", "updated_at": now_iso()})
        write_json(REPORTS / "status.json", status)
        print(p.stdout, p.stderr)
        sys.exit(1)
    print(p.stdout)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--no-synthetic", action="store_true", help="do not create stand-ins for domains without real data")
    a = ap.parse_args()
    status = {"state": "running", "started_at": now_iso(), "step": "starting", "log": []}
    dl = ["download_data.py"] + (["--offline"] if a.offline else []) + ([] if a.no_synthetic else ["--synthetic"])
    step("download", dl, status)
    step("clean", ["clean_data.py"], status)
    step("train", ["train.py"] + (["--quick"] if a.quick else []), status)
    step("evaluate", ["evaluate.py"], status)
    status.update({"state": "done", "step": "finished", "finished_at": now_iso(), "updated_at": now_iso()})
    write_json(REPORTS / "status.json", status)
    print("pipeline finished")


if __name__ == "__main__":
    main()
