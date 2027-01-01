// Run with: npm test   (no database or network needed)
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aeb-"));
process.env.DB_DRIVER = "file";
process.env.MONGODB_URI = "";
process.env.DATA_DIR = tmp;
process.env.RAZORPAY_KEY_ID = "rzp_test_x";
process.env.RAZORPAY_KEY_SECRET = "secret123";
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec";

const { initDb, db } = await import("../db.js");
const { bill, DEFAULT_TARIFF } = await import("../services/tariff.js");
const { loadDataset } = await import("../services/dataset.js");
const A = await import("../services/analytics.js");
const P = await import("../services/payments.js");
const L = await import("../services/locations.js");
const prov = await import("../services/providers.js");
await initDb();

test("slab tariff", () => {
  const b = bill(240, DEFAULT_TARIFF); // 100*4 + 100*6.5 + 40*8 = 1370
  assert.equal(Math.round(b.e), 1370);
  assert.equal(Math.round(b.tot * 100) / 100, 1547.8);
  assert.ok(Math.abs(bill(0).tot - 54.5) < 1e-9);
});

test("dataset loads (BOM safe) and totals match", () => {
  const { D, seed } = loadDataset();
  assert.equal(D.n, 1200);
  assert.equal(D.apps.length, 15);
  assert.equal(D.total, 23947.4);
  assert.equal(seed.length, 40);
});

test("user readings flow into the demand model and monthly totals", () => {
  const { D } = loadDataset();
  const base = A.buildModel(D, [], new Date("2026-12-03"));
  const r = { source: "manual", appliance: "Air Conditioner", watts: 1500, hoursPerDay: 8, days: 2, energyKwh: 24, createdAt: new Date("2026-07-15T12:00:00").toISOString() };
  const withR = A.buildModel(D, [r], new Date("2026-12-03"));
  const i = base.MK.indexOf("2026-07");
  assert.ok(Math.abs(withR.MV[i] - base.MV[i] - 24) < 1e-6, "July total grows by exactly the entered kWh");
  assert.equal(base.MV[i], D.mon["2026-07"]);
  const ch = A.advancedCharts(withR, { type: "kW", days: "all", month: "2026-07" });
  assert.ok(ch.surface.days.includes("2026-07-15"), "3D surface includes the day you entered");
});

test("sparse user-only months are not 'full months'", () => {
  const { D } = loadDataset();
  const r = { source: "manual", appliance: "Fan", watts: 75, hoursPerDay: 5, days: 1, energyKwh: 0.4, createdAt: new Date("2026-11-10T12:00:00").toISOString() };
  const M = A.buildModel(D, [r], new Date("2026-12-03"));
  assert.ok(M.MK.includes("2026-11") && !M.FM.includes("2026-11"));
});

test("UPI deep link is encoded", () => {
  const l = P.buildUpiLink({ vpa: "a@b", name: "My Name", amount: 12.5, note: "Bill #1", ref: "X1" });
  assert.match(l, /^upi:\/\/pay\?pa=a%40b&pn=My%20Name&am=12.50&cu=INR&tn=Bill%20%231&tr=X1$/);
});

test("order validation", () => {
  assert.throws(() => P.validateOrder({ consumerNo: "AB", provider: "BESCOM", amount: 5 }), /consumer/);
  assert.throws(() => P.validateOrder({ consumerNo: "ABCD1", provider: "BESCOM", amount: 5, method: "upi", upiId: "bad" }), /UPI ID/);
  assert.throws(() => P.validateOrder({ consumerNo: "ABCD1", provider: "BESCOM", amount: 5, method: "upi", currency: "USD" }), /INR only/);
  assert.throws(() => P.validateOrder({ consumerNo: "ABCD1", provider: "BESCOM", amount: 5, country: "France", method: "upi" }), /card/);
  assert.equal(P.validateOrder({ consumerNo: "ABCD1", provider: "BESCOM", amount: "99.999", method: "upi" }).amount, 100);
});

test("Razorpay signature + webhook verification", async () => {
  const sig = crypto.createHmac("sha256", "secret123").update("order_1|pay_1").digest("hex");
  assert.equal(P.verifyRazorpaySignature("order_1", "pay_1", sig), true);
  assert.equal(P.verifyRazorpaySignature("order_1", "pay_2", sig), false);
  const body = JSON.stringify({ event: "payment.captured" });
  assert.equal(P.verifyWebhookSignature(body, crypto.createHmac("sha256", "whsec").update(body).digest("hex")), true);
  assert.equal(P.verifyWebhookSignature(body, "nope"), false);

  // full confirm path against a stored order
  const o = await db.insert("payments", { orderId: "ord_T1", billId: null, status: "created", mode: "razorpay", amount: 10, currency: "INR", gateway: { name: "razorpay", orderId: "order_1" } });
  await assert.rejects(P.confirmRazorpay("ord_T1", { razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: "bad" }), /signature/);
  const o2 = await db.insert("payments", { orderId: "ord_T2", billId: null, status: "created", mode: "razorpay", amount: 10, currency: "INR", gateway: { name: "razorpay", orderId: "order_1" } });
  const done = await P.confirmRazorpay("ord_T2", { razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: sig });
  assert.equal(done.status, "success");
  assert.equal(done.transactionId, "pay_1");
  assert.ok(o && o2);
});

test("discom lookup by city", () => {
  assert.deepEqual(prov.discomsFor("India", "Karnataka", "Mysuru").exact, ["CESC Mysore"]);
  assert.deepEqual(prov.discomsFor("India", "karnataka", "Bengaluru").exact, ["BESCOM"]);
  assert.equal(prov.discomsFor("India", "Atlantis", "x").list.length, 0);
});

test("offline locations: OpenStreetMap results are classified, ranked and cached", async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    if (String(url).includes("/search")) return { ok: true, json: async () => [{ lat: "12.30", lon: "76.65", display_name: "Mysuru", boundingbox: ["12.2", "12.4", "76.5", "76.8"] }] };
    return { ok: true, json: async () => ({ elements: [
      { type: "node", id: 1, lat: 12.31, lon: 76.65, tags: { name: "Bank of Test", amenity: "bank" } },
      { type: "node", id: 2, lat: 12.305, lon: 76.651, tags: { name: "CESC Mysore Sub-division Office", office: "government", "addr:street": "Main Rd", "addr:city": "Mysuru", phone: "+91 821 000000" } },
      { type: "way", id: 3, center: { lat: 12.32, lon: 76.6 }, tags: { name: "Head Post Office", amenity: "post_office" } },
      { type: "node", id: 2, lat: 12.305, lon: 76.651, tags: { name: "CESC Mysore Sub-division Office", office: "government" } },
    ] }) };
  };
  const r = await L.findPayPoints({ country: "India", state: "Karnataka", city: "Mysuru" });
  assert.equal(r.places.length, 3, "duplicates removed");
  assert.equal(r.places[0].category, "electricity_office", "electricity offices first");
  assert.equal(r.places[0].address, "Main Rd, Mysuru");
  assert.ok(r.places[0].googleMapsUrl.includes("12.305,76.651"));
  assert.ok(r.guidance.includes("CESC Mysore"));
  const n = calls.length;
  await L.findPayPoints({ country: "India", state: "Karnataka", city: "Mysuru" });
  assert.equal(calls.length, n, "second call served from cache");
  await assert.rejects(L.findPayPoints({ country: "India" }), /country and city/);
});

test("file database survives restart", async () => {
  await db.insert("t", { a: 1 });
  const { _FileDriver } = await import("../db.js");
  const f = new _FileDriver(tmp); await f.init();
  assert.equal((await f.find("t")).length, 1);
});

const IOT = await import("../services/iot.js");

test("IoT: cumulative meter becomes per-report usage, resets handled, location stored", async () => {
  const base = { deviceId: "t-dev-1", watts: 100, voltage: 230, current: 0.4 };
  const r1 = await IOT.ingestIot({ ...base, meterKwh: 10, lat: 28.6, lon: 77.2 });
  assert.equal(r1.energyKwh, 0, "first report has no baseline");
  const r2 = await IOT.ingestIot({ ...base, meterKwh: 10.5 });
  assert.equal(r2.energyKwh, 0.5);
  const r3 = await IOT.ingestIot({ ...base, meterKwh: 0.2 }); // counter reset
  assert.equal(r3.energyKwh, 0.2);
  const dev = (await IOT.listDevices()).find((d) => d.deviceId === "t-dev-1");
  assert.ok(dev.online && dev.hasLocation && dev.lat === 28.6);
  assert.equal((await IOT.ingestIot({ deviceId: "t-dev-2", watts: 5, energyKwh: 0.01, lat: 0, lon: 0 })).lat, undefined, "0,0 means not set");
  await assert.rejects(IOT.ingestIot({ ...base, deviceId: "bad id!" }), /deviceId/);
  await assert.rejects(IOT.ingestIot({ deviceId: "x", watts: 5 }), /meterKwh/);
  await assert.rejects(IOT.ingestIot({ ...base, meterKwh: 1, lat: 99, lon: 0 }), /coordinates/);
  await assert.rejects(IOT.ingestIot({ ...base, meterKwh: 1, timestamp: "2999-01-01" }), /future/);
});

test("IoT samples in the same hour are averaged, not stacked", () => {
  const { D } = loadDataset();
  const t = new Date("2026-12-01T10:00:00");
  const mk = (min, w) => ({ source: "iot", deviceId: "d1", watts: w, energyKwh: 0, createdAt: new Date(+t + min * 60000).toISOString() });
  const many = A.buildModel(D, [...Array(30)].map((_, i) => mk(i, 1000)), new Date("2026-12-03"));
  const one = A.buildModel(D, [mk(0, 1000)], new Date("2026-12-03"));
  const peak = (M) => Math.max(...M.G.filter((r) => r.ds === "2026-12-01").map((r) => r.kw));
  assert.equal(peak(many), 1);
  assert.equal(peak(one), 1);
  const two = A.buildModel(D, [mk(0, 1000), { ...mk(1, 500), deviceId: "d2" }], new Date("2026-12-03"));
  assert.equal(peak(two), 1.5, "different devices add up");
});

test("reverse geocoding maps an address and caches it", async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return { ok: true, json: async () => ({ display_name: "x", address: { town: "Testville", state: "Karnataka", country: "India" } }) }; };
  const a = await L.reverseGeocode(12.3, 76.6);
  assert.deepEqual({ country: a.country, state: a.state, city: a.city }, { country: "India", state: "Karnataka", city: "Testville" });
  await L.reverseGeocode(12.3004, 76.6004);
  assert.equal(n, 1, "nearby point served from cache");
  await assert.rejects(L.reverseGeocode(200, 0), /valid/);
  globalThis.fetch = async () => { throw new Error("offline"); };
  await assert.rejects(L.reverseGeocode(40, 40), /Could not look up/);
});
