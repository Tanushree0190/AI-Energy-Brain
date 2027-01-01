// IoT ingestion. Handles real-world meter quirks:
//  * `meterKwh` = the meter's cumulative counter (what PZEM modules report). The energy used since the last
//    report is computed per device; a counter reset (new < old) is handled.
//  * `energyKwh` = energy already measured since the previous report (used as is).
//  * Optional lat/lon (ESP32 has no GPS, so fix them once in the sketch) are kept per device and can pre-fill
//    the "pay in person" location.
import { db } from "../db.js";
import { HttpError } from "./payments.js";

const r3 = (n) => Math.round(n * 1000) / 1000;
const has = (v) => v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v));
export const ONLINE_MS = 5 * 60 * 1000;

export async function ingestIot(b = {}) {
  const deviceId = String(b.deviceId ?? "").trim();
  if (!/^[A-Za-z0-9_.:-]{1,40}$/.test(deviceId)) throw new HttpError(400, "deviceId is required (letters, digits, _ . : -, max 40).");
  const wRaw = b.watts ?? b.power;
  if (!has(wRaw) || Number(wRaw) < 0) throw new HttpError(400, "Invalid IoT reading: watts/power must be a number ≥ 0.");
  const w = Number(wRaw), v = has(b.voltage) ? Number(b.voltage) : 0, a = has(b.current) ? Number(b.current) : 0;
  if (v < 0 || a < 0) throw new HttpError(400, "Voltage and current cannot be negative.");

  let lat = null, lon = null;
  const unset = has(b.lat) && has(b.lon) && Number(b.lat) === 0 && Number(b.lon) === 0; // sketch default = "not set"
  if (!unset && (has(b.lat) || has(b.lon))) {
    lat = Number(b.lat); lon = Number(b.lon);
    if (!has(b.lat) || !has(b.lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new HttpError(400, "lat/lon are not valid coordinates.");
  }
  const ts = b.timestamp ? new Date(b.timestamp) : new Date();
  if (Number.isNaN(+ts) || +ts > Date.now() + 5 * 60 * 1000) throw new HttpError(400, "timestamp is invalid or in the future.");

  const dev = await db.findOne("devices", { deviceId });
  let e, meter = null;
  if (has(b.meterKwh)) {
    meter = Number(b.meterKwh);
    if (meter < 0) throw new HttpError(400, "meterKwh cannot be negative.");
    const prev = dev?.lastMeterKwh;
    e = prev == null ? 0 : meter >= prev ? meter - prev : meter; // first report has no baseline; reset => count from 0
  } else if (has(b.energyKwh)) {
    e = Number(b.energyKwh);
    if (e < 0) throw new HttpError(400, "energyKwh cannot be negative.");
  } else throw new HttpError(400, "Send meterKwh (cumulative meter reading) or energyKwh (used since the last report).");

  const reading = await db.insert("readings", {
    source: "iot", deviceId, appliance: String(b.appliance || "Smart meter").slice(0, 60), watts: w, hoursPerDay: 0, days: 0, voltage: v, current: a,
    power: has(b.power) ? Number(b.power) : w, energyKwh: r3(e), ...(meter != null ? { meterKwh: meter } : {}), ...(lat != null ? { lat, lon } : {}), createdAt: ts.toISOString(),
  });
  const patch = { lastSeen: ts.toISOString(), lastWatts: w, lastVoltage: v, appliance: reading.appliance };
  if (meter != null) patch.lastMeterKwh = meter;
  if (lat != null) { patch.lat = lat; patch.lon = lon; }
  await db.upsert("devices", { deviceId }, patch);
  return reading;
}

export async function listDevices() {
  const now = Date.now();
  return (await db.find("devices", {}, { sort: { lastSeen: -1 } })).map((d) => ({ ...d, online: now - new Date(d.lastSeen).getTime() < ONLINE_MS, hasLocation: d.lat != null && d.lon != null }));
}
