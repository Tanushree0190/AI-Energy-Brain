// Machine-learning API: reads the reports written by ai-model/src, runs forecasts, retrains, accepts your own data.
//   GET  /api/ml/status         which domains/models exist + training progress
//   GET  /api/ml/report         cross-validation + test metrics, optimisation findings
//   POST /api/ml/forecast       { domain, horizon, freq?, recent?[], end? }  -> forecast (saved to the database)
//   GET  /api/ml/forecasts      forecast history      DELETE /api/ml/forecasts/:id
//   POST /api/ml/dataset        { domain, csv }       save your own timestamp,kwh data into ai-model/data/raw/<domain>/
//   POST /api/ml/train          { quick? }            run the whole pipeline in the background
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { cfg } from "../config.js";
import { db } from "../db.js";
import { wrap, HttpError } from "./common.js";

const r = express.Router();
const DOMAINS = ["residential", "commercial", "industrial"];
const HORIZONS = { hourly: [1, 6, 12, 24], daily: [7, 30, 365] };
const reports = path.join(cfg.aiModelDir, "reports");
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(path.join(reports, f), "utf8")); } catch { return null; } };

let pyCache = null;
function pythonBin() {
  if (pyCache) return pyCache;
  const cands = cfg.pythonBin ? [cfg.pythonBin] : process.platform === "win32" ? ["python", "py"] : ["python3", "python"];
  for (const b of cands) { try { if (spawnSync(b, ["--version"], { windowsHide: true }).status === 0) return (pyCache = b); } catch { /* try next */ } }
  throw new HttpError(503, "Python was not found. Install Python 3 (and run: pip install -r ai-model/requirements.txt) or set PYTHON_BIN in backend/.env");
}
function runPy(args, ms = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(pythonBin(), args, { cwd: cfg.aiModelDir, windowsHide: true });
    let out = "", err = "";
    const t = setTimeout(() => { p.kill(); reject(new HttpError(504, "Python timed out")); }, ms);
    p.stdout.on("data", (x) => (out += x)); p.stderr.on("data", (x) => (err += x));
    p.on("error", (e) => { clearTimeout(t); reject(new HttpError(503, "Could not start Python: " + e.message)); });
    p.on("close", (code) => {
      clearTimeout(t);
      const last = out.trim().split("\n").pop() || "";
      let j = null; try { j = JSON.parse(last); } catch { /* not json */ }
      if (code !== 0) return reject(new HttpError(400, (j && j.error) || err.split("\n").filter(Boolean).pop() || "Model failed"));
      if (!j) return reject(new HttpError(500, "Bad output from the model"));
      resolve(j);
    });
  });
}

r.get("/ml/status", wrap(async (req, res) => {
  const metrics = readJson("metrics.json"), status = readJson("status.json");
  const domains = DOMAINS.map((d) => {
    const m = metrics?.domains?.[d];
    return { domain: d, trained: Boolean(m), label: m?.meta?.label || "not trained", isReal: Boolean(m?.meta?.is_real), rows: m?.meta?.rows || 0, days: m?.meta?.days || 0,
      tasks: m ? Object.keys(m.tasks) : [], skipped: m?.skipped || [] };
  });
  res.json({ trained: Boolean(metrics), generatedAt: metrics?.generated_at || null, domains, training: status, horizons: HORIZONS });
}));

r.get("/ml/report", wrap(async (req, res) => {
  const metrics = readJson("metrics.json");
  if (!metrics) throw new HttpError(404, "No trained models yet. Press “Retrain models” or run: python ai-model/src/run_pipeline.py");
  res.json({ metrics, optimization: readJson("optimization.json") });
}));

r.post("/ml/forecast", wrap(async (req, res) => {
  const { domain, recent, end } = req.body || {};
  const freq = req.body?.freq === "daily" ? "daily" : "hourly", horizon = Number(req.body?.horizon);
  if (!DOMAINS.includes(domain)) throw new HttpError(400, "domain must be one of " + DOMAINS.join(", "));
  if (!HORIZONS[freq].includes(horizon)) throw new HttpError(400, `horizon for ${freq} data must be one of ${HORIZONS[freq].join(", ")}`);
  const args = ["src/predict.py", "--domain", domain, "--horizon", String(horizon), "--freq", freq, "--json"];
  let tmp = null;
  if (recent !== undefined) {
    if (!Array.isArray(recent) || recent.length < 170 || recent.length > 5000 || recent.some((v) => typeof v !== "number" || !Number.isFinite(v) || v < 0)) throw new HttpError(400, "recent must be an array of 170–5000 non-negative hourly kWh numbers (oldest first)");
    if (end !== undefined && Number.isNaN(Date.parse(end))) throw new HttpError(400, "end must be a valid date-time");
    tmp = path.join(os.tmpdir(), `aeb-recent-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    fs.writeFileSync(tmp, JSON.stringify(recent));
    args.push("--recent-file", tmp); if (end) args.push("--end", end);
  }
  try {
    const f = await runPy(args);
    const saved = await db.insert("forecasts", { domain, freq, horizon, predictedKwh: f.predicted_kwh, baselineKwh: f.baseline_kwh, targetTime: f.target_time, model: f.model, dataLabel: f.data_label, isRealData: f.is_real_data, basedOn: f.based_on });
    res.json({ ...f, id: saved.id });
  } finally { if (tmp) fs.rm(tmp, () => {}); }
}));
r.get("/ml/forecasts", wrap(async (req, res) => res.json(await db.find("forecasts", {}, { sort: { createdAt: -1 }, limit: 50 }))));
r.delete("/ml/forecasts/:id", wrap(async (req, res) => { await db.remove("forecasts", req.params.id); res.json({ message: "Forecast deleted" }); }));

r.post("/ml/dataset", wrap(async (req, res) => {
  const { domain, csv } = req.body || {};
  if (!DOMAINS.includes(domain)) throw new HttpError(400, "domain must be one of " + DOMAINS.join(", "));
  if (typeof csv !== "string" || csv.length < 200) throw new HttpError(400, "Paste CSV text with a header row (timestamp,kwh) and at least 3 weeks of hourly rows.");
  if (csv.length > 4_000_000) throw new HttpError(413, "CSV too large (max ~4 MB). Use a smaller sample.");
  const lines = csv.trim().split(/\r?\n/), head = lines[0].toLowerCase();
  if (lines.length < 400 || !/(time|date|stamp)/.test(head) || !/(kwh|energy|usage|power|consum)/.test(head)) throw new HttpError(400, "CSV needs a header with a time column and an energy column (e.g. timestamp,kwh) and ≥ 400 rows.");
  const dir = path.join(cfg.aiModelDir, "data", "raw", domain);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "user_upload.csv"), csv.trim() + "\n");
  res.status(201).json({ message: `Saved ${lines.length - 1} rows to ai-model/data/raw/${domain}/user_upload.csv. Press “Retrain models” to use it.`, rows: lines.length - 1 });
}));

let child = null;
r.post("/ml/train", wrap(async (req, res) => {
  if (child) throw new HttpError(409, "Training is already running.");
  const args = ["src/run_pipeline.py", "--offline"]; if (req.body?.quick) args.push("--quick");
  const p = spawn(pythonBin(), args, { cwd: cfg.aiModelDir, windowsHide: true, stdio: "ignore" });
  child = p;
  p.on("error", () => { child = null; });
  p.on("close", () => { child = null; });
  fs.mkdirSync(reports, { recursive: true });
  fs.writeFileSync(path.join(reports, "status.json"), JSON.stringify({ state: "running", step: "starting", started_at: new Date().toISOString(), log: [] }));
  res.status(202).json({ message: "Training started. This takes 2–3 minutes." });
}));

export default r;
