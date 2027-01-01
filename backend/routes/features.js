import express from "express";
import { db } from "../db.js";
import * as A from "../services/analytics.js";
import { bill, cleanTariff, num, DEFAULT_TARIFF } from "../services/tariff.js";
import { wrap, HttpError, context, getSettings } from "./common.js";

const r = express.Router();
const r2 = (n) => Math.round(n * 100) / 100;

// ---- Settings
r.get("/settings", wrap(async (req, res) => res.json(await getSettings())));
r.put("/settings", wrap(async (req, res) => {
  const s = { rate: num(req.body.rate, 0, 0, 1000), area: num(req.body.area, 0, 0, 1e7) };
  if (!(s.rate > 0) || !(s.area > 0)) throw new HttpError(400, "Rate and floor area must be greater than zero.");
  await db.setConfig("settings", s);
  await db.setConfig("building", { ...(await db.getConfig("building", {})), area: s.area }); // Settings floor area drives the Building tab
  res.json(s);
}));
r.post("/settings/reset", wrap(async (req, res) => {
  await db.setConfig("settings", {}); await db.setConfig("tariff", {});
  for (const k of ["saving", "storage", "solar", "building"]) await db.setConfig(k, {});
  res.json({ message: "Defaults restored" });
}));

// ---- Charts
r.get("/charts/advanced", wrap(async (req, res) => {
  const { M } = await context();
  const F = { type: req.query.type === "kWh" ? "kWh" : "kW", days: ["wd", "we"].includes(req.query.days) ? req.query.days : "all", month: M.MK.includes(req.query.month) ? req.query.month : "all" };
  res.json(A.advancedCharts(M, F));
}));
r.get("/charts/monthly", wrap(async (req, res) => { const { M, rate } = await context(); res.json(A.monthly(M, rate)); }));

// ---- Electricity bills: tariff + meter readings
const billsPayload = async () => {
  const c = await context(), saved = c.readings.reduce((s, x) => s + x.energyKwh, 0);
  return { tariff: c.T, ...A.billsFeature(c.M, c.T, saved) };
};
r.get("/bills", wrap(async (req, res) => res.json(await billsPayload())));
r.put("/bills/tariff", wrap(async (req, res) => { await db.setConfig("tariff", cleanTariff(req.body)); res.json(await billsPayload()); }));

r.get("/bills/meter", wrap(async (req, res) => res.json(await db.find("bills", {}, { sort: { createdAt: -1 } }))));
r.post("/bills/meter", wrap(async (req, res) => {
  const b = req.body || {}, { T } = await context();
  const consumerNo = String(b.consumerNo || "").trim(), prev = Number(b.previousReading), cur = Number(b.currentReading);
  if (!/^[A-Za-z0-9\-\/]{4,24}$/.test(consumerNo)) throw new HttpError(400, "Enter a valid consumer number (4–24 letters, digits, - or /).");
  if (![prev, cur].every(Number.isFinite) || prev < 0) throw new HttpError(400, "Enter valid meter readings.");
  if (cur <= prev) throw new HttpError(400, "Current reading must be greater than the previous reading.");
  const date = b.readingDate ? new Date(b.readingDate + "T12:00:00") : new Date();
  if (Number.isNaN(+date)) throw new HttpError(400, "Reading date is not valid.");
  const units = r2(cur - prev), bl = bill(units, T), due = new Date(+date + 15 * 864e5);
  const doc = await db.insert("bills", {
    consumerNo, provider: String(b.provider || "").trim(), state: String(b.state || "").trim(),
    previousReading: prev, currentReading: cur, units, energyCharges: r2(bl.e), fixedCharge: r2(bl.fx), tax: r2(bl.t), total: r2(bl.tot),
    readingDate: date.toISOString().slice(0, 10), dueDate: due.toISOString().slice(0, 10), status: "unpaid", paidAt: null, paymentId: null,
  });
  res.status(201).json(doc);
}));
r.delete("/bills/meter/:id", wrap(async (req, res) => {
  const b = await db.get("bills", req.params.id);
  if (!b) throw new HttpError(404, "Bill not found");
  if (b.status === "paid") throw new HttpError(409, "A paid bill cannot be deleted.");
  await db.remove("bills", b.id); res.json({ deleted: true });
}));

// ---- Calculators with saved parameters
const DEF = {
  saving: { appliance: "All", reduce: 15, efficiency: 25 },
  storage: { cap: 200, power: 50, dod: 80, eff: 90, peakStart: 17, peakEnd: 22, costPerKwh: 20000 },
  solar: { size: 50, sun: 5.2, pr: 78, costPerKw: 55000 },
  building: { type: "Building", area: null },
};
const clean = {
  saving: (p) => ({ appliance: String(p.appliance || "All"), reduce: num(p.reduce, DEF.saving.reduce, 0, 100), efficiency: num(p.efficiency, DEF.saving.efficiency, 0, 100) }),
  storage: (p) => ({ cap: num(p.cap, 200, 1, 1e6), power: num(p.power, 50, 0.1, 1e6), dod: num(p.dod, 80, 1, 100), eff: num(p.eff, 90, 1, 100), peakStart: Math.round(num(p.peakStart, 17, 0, 23)), peakEnd: Math.round(num(p.peakEnd, 22, 1, 24)), costPerKwh: num(p.costPerKwh, 20000, 0, 1e7) }),
  solar: (p) => ({ size: num(p.size, 50, 0.1, 1e6), sun: num(p.sun, 5.2, 0.1, 12), pr: num(p.pr, 78, 1, 100), costPerKw: num(p.costPerKw, 55000, 0, 1e7) }),
  building: (p, area) => ({ type: p.type === "Industry" ? "Industry" : "Building", area: num(p.area, area, 1, 1e7) }),
};
const compute = {
  saving: (c, P) => A.saving(c.M, P, c.rate, c.userApps),
  storage: (c, P) => A.storage(c.M, P, c.rate),
  solar: (c, P) => A.solar(c.M, P, c.rate),
  building: (c, P) => A.building(c.M, P, c.userApps),
};
for (const key of Object.keys(compute)) {
  const run = async (body) => {
    const c = await context(), saved = await db.getConfig(key, {});
    const P = key === "building" ? clean.building({ ...saved, ...body }, c.settings.area) : clean[key]({ ...saved, ...body });
    if (body) await db.setConfig(key, P);
    return compute[key](c, P);
  };
  r.get(`/${key}`, wrap(async (req, res) => res.json(await run(null))));
  r.put(`/${key}`, wrap(async (req, res) => res.json(await run(req.body || {}))));
}
// ---- AI insights & report
r.get("/insights", wrap(async (req, res) => { const c = await context(); const { _mu, ...o } = A.insights(c.M, c.rate, c.userApps); res.json(o); }));
r.get("/report", wrap(async (req, res) => {
  const c = await context(), period = c.M.MK.includes(req.query.period) ? req.query.period : "all";
  res.json(A.report(c.M, c.readings, c.T, c.rate, period, c.D, c.userApps));
}));

export default r;
