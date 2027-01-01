// Electricity bill payments. Two modes:
//   demo      – no keys configured. The whole flow works but NO real money moves.
//   razorpay  – real gateway (UPI, cards, net banking, wallets). Needs your merchant keys.
// A UPI deep link / QR is also produced so a UPI app can be opened directly.
import crypto from "crypto";
import { cfg } from "../config.js";
import { db } from "../db.js";
import { COUNTRY_CURRENCY, CURRENCIES, isIndia } from "./providers.js";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);
const rnd = (n) => crypto.randomBytes(n).toString("hex").toUpperCase();
const money = (v) => Math.round(Number(v) * 100) / 100;

export const VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/;
export const METHODS = ["upi", "card", "netbanking", "wallet"];

export function buildUpiLink({ vpa, name, amount, note, ref }) {
  const q = [["pa", vpa], ["pn", name], ["am", amount.toFixed(2)], ["cu", "INR"], ["tn", note], ["tr", ref]]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return "upi://pay?" + q;
}

export async function qrDataUrl(text) {
  try {
    const QR = (await import("qrcode")).default;
    return await QR.toDataURL(text, { margin: 1, width: 240 });
  } catch { return null; } // package not installed -> UI shows the link only
}

export function validateOrder(i) {
  const country = String(i.country || "India").trim();
  const method = String(i.method || "upi").toLowerCase();
  if (!METHODS.includes(method)) throw bad("Payment method must be one of: " + METHODS.join(", "));
  const currency = String(i.currency || COUNTRY_CURRENCY[country] || "INR").toUpperCase();
  if (!CURRENCIES.includes(currency)) throw bad("Unsupported currency " + currency);
  const consumerNo = String(i.consumerNo || "").trim();
  if (!/^[A-Za-z0-9\-\/]{4,24}$/.test(consumerNo)) throw bad("Enter a valid consumer / account number (4–24 letters, digits, - or /).");
  const provider = String(i.provider || "").trim();
  if (provider.length < 2) throw bad("Choose or enter the electricity provider.");
  const amount = money(i.amount);
  if (!Number.isFinite(amount) || amount < 1) throw bad("Enter an amount of at least 1.");
  if (amount > 10000000) throw bad("Amount is too large.");
  if (method === "upi") {
    if (currency !== "INR") throw bad("UPI works in INR only. Use card for other currencies.");
    if (amount > cfg.payment.maxUpiInr) throw bad(`UPI limit per payment is ₹${cfg.payment.maxUpiInr.toLocaleString("en-IN")}.`);
    if (i.upiId && !VPA_RE.test(String(i.upiId).trim())) throw bad("UPI ID looks invalid. Example: name@bank");
  }
  if (cfg.payment.mode === "upi_direct" && (method !== "upi" || !isIndia(country))) throw bad("This server accepts UPI payments in India only. Card and international payments need a payment gateway (Razorpay keys).");
  if (!isIndia(country) && method !== "card") throw bad("Outside India, pay by card.");
  const email = String(i.payerEmail || "").trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad("Email address looks invalid.");
  return {
    country, currency, method, consumerNo, provider, amount,
    state: String(i.state || "").trim(), city: String(i.city || "").trim(),
    upiId: i.upiId ? String(i.upiId).trim() : "", payerName: String(i.payerName || "").trim().slice(0, 80),
    payerEmail: email, payerPhone: String(i.payerPhone || "").replace(/[^\d+]/g, "").slice(0, 15),
  };
}

async function razorpayOrder(order) {
  const auth = Buffer.from(`${cfg.payment.razorpayKeyId}:${cfg.payment.razorpayKeySecret}`).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: "Basic " + auth, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: Math.round(order.amount * 100), currency: order.currency, receipt: order.orderId, notes: { consumerNo: order.consumerNo, provider: order.provider } }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, "Payment gateway error: " + (j?.error?.description || res.status));
  return j;
}

export async function createOrder(input) {
  let data, bill = null;
  if (input.billId) {
    bill = await db.get("bills", String(input.billId));
    if (!bill) throw new HttpError(404, "Bill not found");
    if (bill.status === "paid") throw new HttpError(409, "This bill is already paid.");
    data = validateOrder({ ...input, consumerNo: bill.consumerNo, amount: bill.total, provider: input.provider || bill.provider, state: input.state || bill.state });
    // Cancel any older unfinished attempts for this bill.
    for (const o of await db.find("payments", { billId: bill.id })) if (["created", "pending"].includes(o.status)) await db.update("payments", o.id, { status: "cancelled" });
  } else {
    data = validateOrder({ ...input });
  }
  const orderId = "ord_" + rnd(6), txnRef = "AEB" + Date.now().toString(36).toUpperCase() + rnd(2);
  const order = { orderId, txnRef, billId: bill?.id || null, ...data, status: "created", mode: cfg.payment.mode, fee: 0, gateway: { name: cfg.payment.mode } };
  if (cfg.payment.mode === "razorpay") {
    const g = await razorpayOrder(order);
    order.gateway = { name: "razorpay", orderId: g.id, keyId: cfg.payment.razorpayKeyId };
  }
  if (data.method === "upi") {
    const vpa = cfg.payment.upiPayeeVpa || "demo@upi";
    order.upi = { link: buildUpiLink({ vpa, name: cfg.payment.upiPayeeName, amount: data.amount, note: `Electricity bill ${data.consumerNo}`, ref: txnRef }), payeeVpa: vpa, isDemoPayee: !cfg.payment.upiPayeeVpa };
    order.upi.qr = await qrDataUrl(order.upi.link);
  }
  return db.insert("payments", order);
}

const finalize = async (p, patch) => {
  const upd = await db.update("payments", p.id, patch);
  if (patch.status === "success" && p.billId) await db.update("bills", p.billId, { status: "paid", paidAt: patch.paidAt, paymentId: p.id });
  return upd;
};
async function mustFind(orderId) {
  const p = await db.findOne("payments", { orderId });
  if (!p) throw new HttpError(404, "Payment order not found");
  return p;
}
const open = (p) => ["created", "pending"].includes(p.status);
const success = (p) => ({ status: "success", paidAt: new Date().toISOString(), transactionId: p.transactionId || "TXN" + rnd(7), receiptNo: "AEB-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + rnd(3) });

// Demo gateway: simulates the bank/UPI response.
export async function confirmDemo(orderId, outcome = "success") {
  const p = await mustFind(orderId);
  if (p.mode !== "demo") throw bad("Demo confirmation is disabled when a real gateway is configured.");
  if (!open(p)) throw new HttpError(409, `Order is already ${p.status}.`);
  if (outcome === "failed") return finalize(p, { status: "failed", failureReason: "Simulated failure (demo mode)" });
  return finalize(p, success(p));
}

export function verifyRazorpaySignature(orderId, paymentId, signature) {
  const exp = crypto.createHmac("sha256", cfg.payment.razorpayKeySecret).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(exp), b = Buffer.from(String(signature || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function confirmRazorpay(orderId, { razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  const p = await mustFind(orderId);
  if (p.mode !== "razorpay") throw bad("Gateway is not configured.");
  if (p.gateway.orderId !== razorpay_order_id) throw bad("Order mismatch.");
  if (!verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    await finalize(p, { status: "failed", failureReason: "Signature verification failed" });
    throw bad("Payment signature could not be verified.");
  }
  if (p.status === "success") return p;
  return finalize(p, { ...success(p), transactionId: razorpay_payment_id });
}

export function verifyWebhookSignature(rawBody, signature) {
  const exp = crypto.createHmac("sha256", cfg.payment.razorpayWebhookSecret).update(rawBody).digest("hex");
  const a = Buffer.from(exp), b = Buffer.from(String(signature || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function handleWebhook(evt) {
  const ent = evt?.payload?.payment?.entity;
  if (!ent?.order_id) return null;
  const all = await db.find("payments", {});
  const hit = all.find((x) => x.gateway?.orderId === ent.order_id);
  if (!hit || hit.status === "success") return hit || null;
  if (evt.event === "payment.captured") return finalize(hit, { ...success(hit), transactionId: ent.id });
  if (evt.event === "payment.failed") return finalize(hit, { status: "failed", failureReason: ent.error_description || "Payment failed" });
  return hit;
}

// Paid through a UPI app outside the gateway: the customer submits the 12-digit UTR; an admin verifies it later.
export async function submitUtr(orderId, utr) {
  const p = await mustFind(orderId);
  if (!/^\d{12}$/.test(String(utr || ""))) throw bad("UTR / UPI reference must be 12 digits.");
  if (!open(p)) throw new HttpError(409, `Order is already ${p.status}.`);
  return db.update("payments", p.id, { status: "submitted", utr: String(utr) });
}
export async function adminVerify(orderId, ok) {
  const p = await mustFind(orderId);
  if (p.status !== "submitted") throw new HttpError(409, "Only submitted UTR payments can be verified.");
  return ok ? finalize(p, { ...success(p), transactionId: p.utr }) : finalize(p, { status: "failed", failureReason: "UTR rejected by admin" });
}

export function receipt(p) {
  if (p.status !== "success") throw new HttpError(409, "Receipt is available only for successful payments.");
  return {
    receiptNo: p.receiptNo, paidAt: p.paidAt, transactionId: p.transactionId, orderId: p.orderId, mode: p.mode,
    consumerNo: p.consumerNo, provider: p.provider, state: p.state, city: p.city, country: p.country,
    amount: p.amount, currency: p.currency, method: p.method, payerName: p.payerName,
    note: p.mode === "demo" ? "DEMO RECEIPT – no real money was transferred." : "Keep this receipt for your records.",
  };
}
