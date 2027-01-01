// Reads the training dataset CSV and derives the statistics used by "Dataset Analytics".
import fs from "fs";
import { cfg } from "../config.js";

const r1 = (n) => Math.round(n * 10) / 10;

export function loadDataset(file = cfg.datasetCsv) {
  const lines = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n").filter(Boolean);
  const head = lines[0].split(",");
  const rows = lines.slice(1).map((l) => {
    const c = l.split(","), o = {};
    head.forEach((h, i) => (o[h] = c[i]));
    return {
      source: o.source,
      appliance: o.appliance,
      watts: +o.watts,
      hoursPerDay: +o.hoursPerDay,
      days: +o.days,
      voltage: +o.voltage,
      current: +o.current,
      power: +o.power,
      energyKwh: +o.energyKwh,
      createdAt: o.createdAt, // local time, no zone
    };
  });
  rows.sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));

  const total = rows.reduce((s, r) => s + r.energyKwh, 0);
  const byApp = {}, src = {}, mon = {};
  rows.forEach((r) => {
    const a = (byApp[r.appliance] ||= { e: 0, w: 0, n: 0 });
    a.e += r.energyKwh; a.w += r.watts; a.n++;
    src[r.source] = (src[r.source] || 0) + r.energyKwh;
    const m = r.createdAt.slice(0, 7);
    mon[m] = (mon[m] || 0) + r.energyKwh;
  });
  const apps = Object.entries(byApp)
    .map(([n, a]) => [n, r1(a.e), Math.round(a.w / a.n)])
    .sort((a, b) => b[1] - a[1]);
  Object.keys(src).forEach((k) => (src[k] = r1(src[k])));
  Object.keys(mon).forEach((k) => (mon[k] = r1(mon[k])));
  const step = Math.max(1, Math.floor(rows.length / 150));

  return {
    rows,
    D: {
      n: rows.length,
      total: r1(total),
      apps,
      src,
      mon,
      scatter: rows.filter((_, i) => i % step === 0).slice(0, 150).map((r) => [Math.round(r.watts), r.energyKwh]),
      last: rows[rows.length - 1].createdAt,
    },
    seed: rows.slice(-40),
  };
}

let cached = null;
export const dataset = () => (cached ||= loadDataset());
