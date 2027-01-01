import express from "express";
import { db } from "../db.js";
import { cfg } from "../config.js";
import { dataset } from "../services/dataset.js";
import { predict, formulaKwh } from "../services/predict.js";
import { overview } from "../services/analytics.js";
import { num } from "../services/tariff.js";
import { ingestIot, listDevices } from "../services/iot.js";
import { wrap, HttpError, getSettings, resetDemo } from "./common.js";

const r = express.Router();
const r3 = (n) => Math.round(n * 1000) / 1000;
const out = (x) => ({ ...x, _id: x.id });

function parseUsage(b) {
  const w = Number(b.watts), h = Number(b.hoursPerDay), d = Number(b.days);
  const appliance = String(b.appliance || "").trim().slice(0, 60);
  if (!appliance || !Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(d) || w <= 0 || w > 1e6 || h <= 0 || h > 24 || d <= 0 || d > 3650)
    throw new HttpError(400, "Enter valid appliance, watts, hours (max 24), and days.");
  return { appliance, watts: w, hoursPerDay: h, days: d, energyKwh: r3(formulaKwh(w, h, d)) };
}
function parseDate(v) {
  if (!v) return new Date().toISOString();
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + "T12:00:00" : v);
  if (Number.isNaN(+d)) throw new HttpError(400, "Date is not valid.");
  return d.toISOString();
}

r.get("/readings", wrap(async (req, res) => res.json((await db.find("readings", {}, { sort: { createdAt: -1 } })).map(out))));

r.post("/calc/energy", wrap(async (req, res) => {
  const u = parseUsage({ appliance: "x", ...req.body });
  const { rate } = await getSettings();
  res.json({ energyKwh: u.energyKwh, perDayKwh: r3((u.watts * u.hoursPerDay) / 1000), cost: Math.round(u.energyKwh * rate * 100) / 100, rate });
}));

r.post("/readings/manual", wrap(async (req, res) => {
  const u = parseUsage(req.body);
  const reading = await db.insert("readings", { source: "manual", ...u, deviceId: "", voltage: 0, current: 0, power: 0, createdAt: parseDate(req.body.date) });
  const { rate } = await getSettings();
  res.status(201).json({ message: "Manual reading saved successfully", reading: out(reading), cost: Math.round(reading.energyKwh * rate * 100) / 100 });
}));

const iotAuth = (req) => { if (cfg.iotApiKey && req.get("x-api-key") !== cfg.iotApiKey) throw new HttpError(401, "Invalid IoT API key"); };
r.post("/readings/iot", wrap(async (req, res) => {
  iotAuth(req);
  const reading = await ingestIot(req.body || {});
  res.status(201).json({ message: "IoT reading saved successfully", reading: out(reading) });
}));
// A device that buffered readings while offline can upload up to 100 at once.
r.post("/readings/iot/batch", wrap(async (req, res) => {
  iotAuth(req);
  const { readings: list, ...common } = req.body || {};
  if (!Array.isArray(list) || !list.length || list.length > 100) throw new HttpError(400, "Send 1–100 readings in a `readings` array.");
  const sorted = [...list].sort((x, y) => new Date(x.timestamp || 0) - new Date(y.timestamp || 0));
  const saved = [];
  for (const item of sorted) saved.push(await ingestIot({ ...common, ...item }));
  res.status(201).json({ message: `${saved.length} IoT readings saved`, count: saved.length });
}));
r.get("/iot/devices", wrap(async (req, res) => res.json(await listDevices())));

// Button in the IoT Monitor tab: the server generates a plausible meter sample and stores it.
r.post("/readings/simulate-iot", wrap(async (req, res) => {
  const w = +(60 + Math.random() * 900).toFixed(1), v = +(225 + Math.random() * 10).toFixed(1);
  const reading = await ingestIot({ deviceId: "esp32-sim", watts: w, voltage: v, current: +(w / v).toFixed(3), power: w, energyKwh: r3(w / 1000 / 60) });
  res.status(201).json({ message: "Simulated reading added", reading: out(reading) });
}));

r.put("/readings/:id", wrap(async (req, res) => {
  const cur = await db.get("readings", req.params.id);
  if (!cur) throw new HttpError(404, "Reading not found");
  if (cur.source !== "manual") throw new HttpError(400, "Only manual readings can be edited.");
  const u = parseUsage({ ...cur, ...req.body });
  const patch = { ...u, demo: false }; if (req.body.date) patch.createdAt = parseDate(req.body.date);
  res.json(out(await db.update("readings", cur.id, patch)));
}));
r.delete("/readings/:id", wrap(async (req, res) => {
  if (!(await db.remove("readings", req.params.id))) throw new HttpError(404, "Reading not found");
  res.json({ deleted: true });
}));
r.delete("/readings", wrap(async (req, res) => res.json({ deleted: await db.removeWhere("readings", {}) })));
r.post("/readings/reset-demo", wrap(async (req, res) => { await resetDemo(); res.json({ message: "Demo data restored" }); }));

r.get("/overview", wrap(async (req, res) => {
  const { rate } = await getSettings();
  res.json({ rate, ...overview(await db.find("readings", {}), rate) });
}));
r.get("/summary", wrap(async (req, res) => {
  const { rate } = await getSettings(), o = overview(await db.find("readings", {}), rate);
  res.json({ totalKwh: o.totalKwh, manualKwh: o.manualKwh, iotKwh: o.iotKwh, estimatedCost: o.estimatedCost });
}));
r.get("/recommendations", wrap(async (req, res) => {
  const o = overview(await db.find("readings", {}), (await getSettings()).rate);
  res.json({ totalEnergyKwh: o.totalKwh, suggestions: o.tips, note: "Rule-based suggestions computed from your saved readings." });
}));

r.get("/dataset", wrap(async (req, res) => { const { D } = dataset(); const { last, ...rest } = D; res.json(rest); }));
r.get("/iot", wrap(async (req, res) => {
  const io = (await db.find("readings", { source: "iot" }, { sort: { createdAt: 1 } })).slice(-200);
  res.json({ series: io.map(out), latest: io[io.length - 1] ? out(io[io.length - 1]) : null });
}));

r.post("/predict", wrap(async (req, res) => {
  const w = Number(req.body.watts), h = Number(req.body.hoursPerDay), d = Number(req.body.days);
  if (![w, h, d].every(Number.isFinite) || w <= 0 || h <= 0 || h > 24 || d <= 0) throw new HttpError(400, "Enter valid watts, hoursPerDay and days.");
  const p = await predict(w, h, d), { rate } = await getSettings();
  res.json({ message: "AI prediction successful", ...p, cost: Math.round(p.predictedEnergyKwh * rate * 100) / 100, perDayKwh: r3((w * h) / 1000), perWeekKwh: r3((w * h * 7) / 1000) });
}));

export default r;
