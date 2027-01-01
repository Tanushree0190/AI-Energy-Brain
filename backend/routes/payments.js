import express from "express";
import crypto from "node:crypto";
import { cfg } from "../config.js";
import { db } from "../db.js";
import * as P from "../services/payments.js";
import { COUNTRIES, CURRENCIES, COUNTRY_CURRENCY, INDIA_STATES, discomsFor } from "../services/providers.js";
import { findPayPoints, reverseGeocode } from "../services/locations.js";
import { listDevices } from "../services/iot.js";
import { wrap, HttpError } from "./common.js";

const r = express.Router();
const pub = (p) => { const { gateway, ...x } = p; return { ...x, gateway: { name: gateway?.name, orderId: gateway?.orderId, keyId: gateway?.keyId } }; };


// ---- Admin (approve UPI payments submitted with a UTR). Protected by ADMIN_KEY; repeated bad keys are throttled.
const fails = new Map();
const adminGuard = (req, res, next) => {
  const ip = req.ip || req.socket?.remoteAddress || "?", f = fails.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - f.t > 10 * 60 * 1000) { f.n = 0; f.t = Date.now(); }
  if (f.n >= 5) return next(new HttpError(429, "Too many wrong admin keys. Try again in 10 minutes."));
  const key = cfg.payment.adminKey, got = String(req.get("x-admin-key") || "");
  if (!key) return next(new HttpError(403, "Admin is disabled. Set ADMIN_KEY in backend/.env and restart."));
  const a = Buffer.from(key), b = Buffer.from(got);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) { fails.delete(ip); return next(); }
  f.n++; fails.set(ip, f);
  next(new HttpError(401, "Wrong admin key."));
};
r.get("/admin/status", (req, res) => res.json({ enabled: Boolean(cfg.payment.adminKey) }));
r.get("/admin/payments", adminGuard, wrap(async (req, res) => {
  const all = (await db.find("payments", {}, { sort: { createdAt: -1 } })).map(pub);
  res.json(req.query.status ? all.filter((p) => p.status === req.query.status) : all);
}));

const NOTICE = {
  demo: "DEMO MODE: payments are simulated and no real money moves. Add Razorpay keys in backend/.env to accept real payments.",
  upi_direct: "UPI mode: pay the shown UPI ID in your UPI app, then submit the 12-digit UTR. The bill is marked paid only after the administrator verifies it.",
  razorpay: "Live payments via Razorpay.",
};
r.get("/payments/meta", (req, res) => res.json({
  mode: cfg.payment.mode, demo: cfg.payment.mode === "demo", countries: COUNTRIES, currencies: CURRENCIES, countryCurrency: COUNTRY_CURRENCY,
  states: Object.keys(INDIA_STATES), methods: cfg.payment.mode === "upi_direct" ? ["upi"] : P.METHODS, maxUpiInr: cfg.payment.maxUpiInr, upiPayeeConfigured: Boolean(cfg.payment.upiPayeeVpa),
  notice: NOTICE[cfg.payment.mode],
}));
r.get("/payments/discoms", (req, res) => res.json(discomsFor(req.query.country, req.query.state, req.query.city)));

r.post("/payments/orders", wrap(async (req, res) => res.status(201).json(pub(await P.createOrder(req.body || {})))));
r.get("/payments", wrap(async (req, res) => {
  const all = (await db.find("payments", {}, { sort: { createdAt: -1 } })).map(pub);
  const ok = all.filter((p) => p.status === "success");
  res.json({ payments: all, totalPaidInr: Math.round(ok.filter((p) => p.currency === "INR").reduce((s, p) => s + p.amount, 0) * 100) / 100, successCount: ok.length });
}));

r.post("/payments/webhook/razorpay", wrap(async (req, res) => {
  if (cfg.payment.mode !== "razorpay" || !cfg.payment.razorpayWebhookSecret) throw new HttpError(404, "Webhook not enabled");
  if (!P.verifyWebhookSignature(req.rawBody || "", req.get("x-razorpay-signature"))) throw new HttpError(400, "Bad signature");
  await P.handleWebhook(req.body);
  res.json({ ok: true });
}));

r.get("/payments/:orderId", wrap(async (req, res) => {
  const p = await db.findOne("payments", { orderId: req.params.orderId });
  if (!p) throw new HttpError(404, "Payment order not found");
  res.json(pub(p));
}));
r.get("/payments/:orderId/receipt", wrap(async (req, res) => {
  const p = await db.findOne("payments", { orderId: req.params.orderId });
  if (!p) throw new HttpError(404, "Payment order not found");
  res.json(P.receipt(p));
}));
r.post("/payments/:orderId/confirm-demo", wrap(async (req, res) => res.json(pub(await P.confirmDemo(req.params.orderId, req.body?.outcome === "failed" ? "failed" : "success")))));
r.post("/payments/:orderId/confirm-razorpay", wrap(async (req, res) => res.json(pub(await P.confirmRazorpay(req.params.orderId, req.body || {})))));
r.post("/payments/:orderId/utr", wrap(async (req, res) => res.json(pub(await P.submitUtr(req.params.orderId, req.body?.utr)))));
r.post("/payments/:orderId/verify", adminGuard, wrap(async (req, res) => res.json(pub(await P.adminVerify(req.params.orderId, req.body?.approve !== false)))));

r.get("/locations/pay-offline", wrap(async (req, res) => res.json(await findPayPoints(req.query))));
r.get("/locations/reverse", wrap(async (req, res) => res.json(await reverseGeocode(req.query.lat, req.query.lon))));
// Location of the most recently active IoT device that reported coordinates.
r.get("/locations/device", wrap(async (req, res) => {
  const d = (await listDevices()).find((x) => x.hasLocation);
  if (!d) throw new HttpError(404, "No IoT device has reported a location yet. Add lat and lon to your device's readings.");
  res.json({ deviceId: d.deviceId, lat: d.lat, lon: d.lon, ...(await reverseGeocode(d.lat, d.lon)) });
}));

export default r;
