// AI prediction: runs the trained Random Forest (ai-model/predict_api.py).
// If Python or the model is unavailable it falls back to the physics formula, and says so.
import { spawn } from "child_process";
import { cfg } from "../config.js";

export const formulaKwh = (w, h, d) => (w * h * d) / 1000;

function run(bin, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd: cfg.aiModelDir, windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { p.kill(); reject(new Error("Python timed out")); }, 20000);
    p.stdout.on("data", (x) => (out += x));
    p.stderr.on("data", (x) => (err += x));
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(err.split("\n").filter(Boolean).pop() || "model failed"));
      try { resolve(JSON.parse(out.trim().split("\n").pop())); } catch { reject(new Error("bad model output")); }
    });
  });
}

export async function predict(w, h, d) {
  const formula = formulaKwh(w, h, d);
  const bins = cfg.pythonBin ? [cfg.pythonBin] : process.platform === "win32" ? ["python", "py"] : ["python3", "python"];
  let lastErr = null;
  for (const b of bins) {
    try {
      const r = await run(b, ["predict_api.py", String(w), String(h), String(d)]);
      return { predictedEnergyKwh: r.predictedEnergyKwh, formulaKwh: Math.round(formula * 1000) / 1000, model: "random-forest" };
    } catch (e) { lastErr = e; }
  }
  return { predictedEnergyKwh: Math.round(formula * 1000) / 1000, formulaKwh: Math.round(formula * 1000) / 1000, model: "formula", warning: "Python model unavailable (" + (lastErr?.message || "unknown") + "). Showing watts × hours × days ÷ 1000." };
}
