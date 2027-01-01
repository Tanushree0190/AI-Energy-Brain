import { db } from "../db.js";
import { cfg } from "../config.js";
import { dataset } from "../services/dataset.js";
import { buildModel, userAppliances } from "../services/analytics.js";
import { cleanTariff } from "../services/tariff.js";
import { HttpError } from "../services/payments.js";

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export { HttpError };

export async function getSettings() {
  const s = await db.getConfig("settings", {});
  return { rate: s.rate > 0 ? s.rate : cfg.defaultRate, area: s.area > 0 ? s.area : 500 };
}
export const getTariff = async () => cleanTariff(await db.getConfig("tariff", {}));

export async function context() {
  const [readings, settings, T] = await Promise.all([db.find("readings", {}, { sort: { createdAt: 1 } }), getSettings(), getTariff()]);
  const { D } = dataset();
  const mine = readings.filter((r) => !r.demo);
  const M = buildModel(D, mine);
  return { readings, mine, settings, T, D, M, userApps: userAppliances(readings), rate: settings.rate };
}

export async function seedIfNeeded() {
  if (await db.getConfig("seeded", false)) return;
  if ((await db.count("readings")) === 0) await resetDemo();
  await db.setConfig("seeded", true);
}
export async function resetDemo() {
  await db.removeWhere("readings", {});
  const { seed } = dataset();
  await db.insertMany("readings", seed.map((r) => ({ ...r, deviceId: r.source === "iot" ? "esp32-demo" : "", demo: true })));
}
