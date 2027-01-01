// Builds the hourly demand model and every chart/KPI payload.
// Baseline = dataset monthly totals spread over a typical daily load profile.
// Overlay  = readings the user entered (manual appliance runs and IoT samples).
import { bill } from "./tariff.js";

export const PROFILE = [2.2, 2, 1.9, 1.9, 2, 2.6, 4, 5.5, 5.8, 5.5, 5.2, 5, 5, 5, 5.2, 5.5, 6.2, 7, 7.5, 7, 6, 4.5, 3.2, 2.5].map((x) => x / 108.2);
export const SOLAR_FACTOR = [0.95, 1.05, 1.1, 1.05, 1, 0.8, 0.7, 0.75, 0.85, 0.9, 0.9, 0.9];
export const CO2_KG_PER_KWH = 0.82;

const pad = (n) => String(n).padStart(2, "0");
const dsOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const dowOf = (ds) => new Date(Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10))).getUTCDay();
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
export const isWeekend = (dow) => dow % 6 === 0;

// Typical evening start hour for a manually entered appliance run.
const START = [[/refrigerator|fridge|freezer/i, 0], [/air|ac\b/i, 21], [/fan/i, 22], [/heater|geyser/i, 6], [/television|tv/i, 19], [/pump/i, 6], [/washing/i, 9], [/kettle|microwave|mixer|grinder/i, 7], [/light|led|bulb/i, 18]];
const startHour = (name = "") => (START.find(([re]) => re.test(name)) || [0, 18])[1];

export function buildModel(D, userReadings = [], now = new Date()) {
  const last = new Date(D.last);
  const LK = D.last.slice(0, 7);
  const days = new Map(); // ds -> number[24]
  const userDays = new Set();
  const row = (ds) => { if (!days.has(ds)) days.set(ds, new Array(24).fill(0)); return days.get(ds); };

  Object.keys(D.mon).forEach((m) => {
    const n = m === LK ? last.getDate() : daysInMonth(+m.slice(0, 4), +m.slice(5, 7));
    for (let d = 1; d <= n; d++) {
      const ds = `${m}-${pad(d)}`, dow = dowOf(ds), dk = (D.mon[m] / n) * (isWeekend(dow) ? 0.85 : 1.04), arr = row(ds);
      for (let h = 0; h < 24; h++) arr[h] = dk * PROFILE[h] * (0.88 + 0.24 * Math.abs(Math.sin(d * 12.9 + h * 78.2)));
    }
  });

  const baseDays = new Set(days.keys());
  const ov = {}; // kWh added by the user per month
  const addTo = (ds, h, kw) => { row(ds)[h] += kw; ov[ds.slice(0, 7)] = (ov[ds.slice(0, 7)] || 0) + kw; };
  // IoT: many samples per hour must not stack up, so average each device's watts per hour, then add the devices together.
  const iotHours = new Map();
  userReadings.forEach((r) => {
    if (r.source !== "iot") return;
    const t = new Date(r.createdAt);
    if (Number.isNaN(+t)) return;
    const k = `${r.deviceId || ""}|${dsOf(t)}|${t.getHours()}`, g = iotHours.get(k) || { ds: dsOf(t), h: t.getHours(), sum: 0, n: 0 };
    g.sum += r.watts || r.power || 0; g.n++; iotHours.set(k, g);
  });
  iotHours.forEach((g) => { userDays.add(g.ds); addTo(g.ds, g.h, g.sum / g.n / 1000); });
  userReadings.forEach((r) => {
    const t = new Date(r.createdAt);
    if (Number.isNaN(+t)) return;
    if (r.source === "iot") return;
    const w = (r.watts || 0) / 1000, hrs = Math.min(24, r.hoursPerDay || 0), nd = Math.min(366, Math.max(1, Math.round(r.days || 1))), s0 = startHour(r.appliance);
    for (let i = 0; i < nd; i++) {
      const dt = new Date(t); dt.setDate(dt.getDate() - i);
      userDays.add(dsOf(dt));
      for (let k = 0; k < Math.ceil(hrs); k++) addTo(dsOf(dt), (s0 + k) % 24, w * Math.min(1, hrs - k));
    }
  });

  const dsList = [...days.keys()].sort();
  const G = [];
  dsList.forEach((ds) => { const dow = dowOf(ds), m = ds.slice(0, 7); days.get(ds).forEach((kw, h) => G.push({ ds, m, dow, h, kw })); });

  const MK = [...new Set(dsList.map((d) => d.slice(0, 7)))];
  const MV = MK.map((m) => (D.mon[m] || 0) + (ov[m] || 0)); // dataset monthly total + your readings
  const dim = {}; MK.forEach((m) => (dim[m] = dsList.filter((d) => d.startsWith(m)).length));
  const curM = dsOf(now).slice(0, 7);
  const partial = (m) => m === LK || m === curM || dim[m] < daysInMonth(+m.slice(0, 4), +m.slice(5, 7));
  const FM = MK.filter((m) => !partial(m));
  const dsMonths = Object.keys(D.mon);
  const NM = dsMonths.reduce((s, m) => s + (m === LK ? last.getDate() : daysInMonth(+m.slice(0, 4), +m.slice(5, 7))), 0) / 30.4;
  return { G, MK, MV, FM, LK, dim, NM, partial, D, userReadings, userDays, baseDays };
}

export const hourly = (g) => [...Array(24)].map((_, h) => avg(g.filter((r) => r.h === h).map((r) => r.kw)));
export function daily(g) {
  const m = new Map();
  g.forEach((r) => { if (!m.has(r.ds)) m.set(r.ds, { ds: r.ds, s: 0, dow: r.dow, m: r.m }); m.get(r.ds).s += r.kw; });
  return [...m.values()];
}
export const filterRows = (M, F) => M.G.filter((r) => (F.days === "all" || (F.days === "wd") === !isWeekend(r.dow)) && (F.month === "all" || r.m === F.month));

export function advancedCharts(M, F) {
  const g = filterRows(M, F), unit = F.type;
  const empty = !g.length;
  if (empty) return { empty: true, unit, months: M.MK };
  const H = hourly(g), dd = daily(g), mx = Math.max(...g.map((r) => r.kw));
  const peakH = [...Array(24)].map((_, h) => Math.max(...g.filter((r) => r.h === h).map((r) => r.kw)));
  const ms = M.MK.filter((m) => g.some((r) => r.m === m));
  const idx = new Map(dd.map((d, i) => [d.ds, i]));
  const heat = [...Array(24)].map(() => new Array(dd.length).fill(0));
  g.forEach((r) => (heat[r.h][idx.get(r.ds)] = r2(r.kw)));
  const sorted = g.map((r) => r.kw).sort((a, b) => b - a);
  const nx = Math.min(60, dd.length);
  const even = [...Array(nx)].map((_, i) => dd[Math.floor((i * dd.length) / nx)].ds);
  const mine = dd.filter((d) => M.userDays.has(d.ds)).slice(-20).map((d) => d.ds); // days you entered always appear
  const pick = [...new Set([...even, ...mine])].sort();
  const lookup = new Map(g.map((r) => [r.ds + "|" + r.h, r.kw]));
  const smax = Math.max(...pick.flatMap((d) => [...Array(24)].map((_, h) => lookup.get(d + "|" + h) || 0)), 1);
  return {
    unit, months: M.MK, empty: false, peak: r2(mx),
    loadCurve: { avg: H.map(r2), peak: peakH.map(r2) },
    summary: { months: ms, avg: ms.map((m) => r2(avg(g.filter((r) => r.m === m).map((r) => r.kw)))), peak: ms.map((m) => r2(Math.max(...g.filter((r) => r.m === m).map((r) => r.kw)))) },
    heatmap: { days: dd.map((d) => d.ds), matrix: heat, max: r2(mx) },
    timeSeries: { labels: dd.map((d) => d.ds), values: dd.map((d) => r2(unit === "kW" ? d.s / 24 : d.s)) },
    calendar: { max: r2(Math.max(...dd.map((d) => d.s))), months: ms.map((m) => ({ month: m, days: dd.filter((d) => d.m === m).map((d) => ({ day: +d.ds.slice(8), ds: d.ds, kwh: r2(d.s) })) })) },
    duration: [...Array(100)].map((_, i) => r2(sorted[Math.floor((i * sorted.length) / 100)])),
    scatter: g.filter((_, i) => i % 3 === 0).map((r) => ({ x: r2(r.h + Math.sin(r.kw * 100) * 0.3), y: r2(r.kw) })),
    surface: { days: pick, Z: pick.map((d) => [...Array(24)].map((_, h) => r2(lookup.get(d + "|" + h) || 0))), max: r2(smax) },
  };
}

export function monthly(M, rate) {
  const l3 = M.FM.slice(-3), val = (m) => M.MV[M.MK.indexOf(m)];
  const table = M.MK.map((m, i) => ({ month: m, partial: M.partial(m), kwh: r2(M.MV[i]), cost: Math.round(M.MV[i] * rate), change: i ? r2((M.MV[i] / M.MV[i - 1] - 1) * 100) : null }));
  return { last3: l3.map((m) => ({ month: m, kwh: r2(val(m)) })), table, labels: M.MK, values: M.MV.map(r2), partial: M.MK.map((m) => M.partial(m)) };
}

export function billsFeature(M, T, savedKwh) {
  const bs = M.FM.map((m) => ({ month: m, kwh: r2(M.MV[M.MK.indexOf(m)]), ...bill(M.MV[M.MK.indexOf(m)], T) }));
  const l3 = bs.slice(-3);
  return {
    months: bs.map((b) => ({ month: b.month, kwh: b.kwh, energy: r2(b.e), fixed: r2(b.fx), tax: r2(b.t), total: r2(b.tot) })),
    lastBill: bs.length ? r2(bs[bs.length - 1].tot) : 0,
    avgBill: r2(avg(bs.map((b) => b.tot))),
    projected: r2(avg(l3.map((b) => b.tot))),
    savedReadingsBill: r2(bill(savedKwh, T).tot),
  };
}

export function appRows(M, userApps) {
  const D = M.D;
  return [...D.apps.map((a) => ({ name: a[0], total: a[1], watts: a[2], mine: false })), ...userApps.map((u) => ({ name: u.name + " (your reading)", total: u.total, watts: u.watts, mine: true, monthly: u.monthly }))];
}

// Appliances the user entered themselves (not the bundled demo rows).
export function userAppliances(readings) {
  const m = new Map();
  readings.filter((r) => !r.demo).forEach((r) => {
    const a = m.get(r.appliance) || { name: r.appliance, total: 0, watts: r.watts, monthly: 0 };
    a.total += r.energyKwh; a.watts = r.watts;
    if (r.source === "manual") a.monthly = ((r.watts * r.hoursPerDay) / 1000) * 30.4; // latest manual entry sets the monthly projection
    m.set(r.appliance, a);
  });
  return [...m.values()].filter((a) => a.total > 0);
}

export function saving(M, P, rate, userApps) {
  const red = P.reduce / 100, eff = P.efficiency / 100;
  const rows = M.D.apps.map((a) => { const m = a[1] / M.NM; return { name: a[0], before: m, after: P.appliance === "All" || P.appliance === a[0] ? m * (1 - red) * (1 - eff) : m }; });
  userApps.filter((u) => u.monthly > 0).forEach((u) => {
    const nm = u.name + " (your reading)";
    rows.push({ name: nm, before: u.monthly, after: P.appliance === "All" || P.appliance === u.name || P.appliance === nm ? u.monthly * (1 - red) * (1 - eff) : u.monthly });
  });
  const sd = rows.reduce((s, x) => s + x.before - x.after, 0);
  return {
    params: P, appliances: ["All", ...rows.map((r) => r.name)],
    kwhSavedMonth: r2(sd), savedMonth: Math.round(sd * rate), savedYear: Math.round(sd * rate * 12), co2Year: Math.round(sd * 12 * CO2_KG_PER_KWH),
    rows: rows.map((r) => ({ name: r.name, before: r2(r.before), after: r2(r.after) })),
    tips: [...rows].sort((a, b) => b.before - a.before).slice(0, 3).map((x) => `${x.name} uses ${x.before.toFixed(0)} kWh/month. A 10% cut saves ₹${Math.round(x.before * 0.1 * rate).toLocaleString("en-IN")}/month.`).concat("Shift flexible loads away from the 17–21h peak."),
  };
}

export function storage(M, P, rate) {
  const base = hourly(M.G), use = (P.cap * P.dod) / 100, ef = P.eff / 100;
  let soc = 0, shaved = 0; const out = [], ss = [];
  for (let h = 0; h < 24; h++) {
    let l = base[h];
    if (h < 6) { const c = Math.min(P.power, (use - soc) / ef); soc += c * ef; l += c; }
    else if (h >= P.peakStart && h < P.peakEnd) { const d = Math.min(P.power, soc, base[h]); soc -= d; l -= d; shaved += d; }
    out.push(l); ss.push(soc);
  }
  const day = shaved * rate * 1.4 - (shaved / ef) * rate * 0.7;
  return {
    params: P, peakReduction: r2(Math.max(...base.slice(P.peakStart, P.peakEnd)) - Math.max(...out.slice(P.peakStart, P.peakEnd))), savedDay: Math.round(day), savedYear: Math.round(day * 365),
    paybackYears: day > 0 ? r2((P.cap * P.costPerKwh) / (day * 365)) : null,
    without: base.map(r2), withBattery: out.map(r2), soc: ss.map(r2),
  };
}

export function solar(M, P, rate) {
  const p = (P.size * P.sun * P.pr) / 100, yr = SOLAR_FACTOR.reduce((s, f) => s + p * f * 30.4, 0);
  return {
    params: P, annualKwh: Math.round(yr), savedYear: Math.round(yr * rate), systemCost: Math.round(P.size * P.costPerKw),
    paybackYears: yr > 0 ? r2((P.size * P.costPerKw) / (yr * rate)) : null, co2Tonnes: r2((yr * CO2_KG_PER_KWH) / 1000),
    labels: M.MK, consumption: M.MV.map(r2), generation: M.MK.map((m) => r2(p * SOLAR_FACTOR[+m.slice(5) - 1] * M.dim[m])),
  };
}

export function building(M, P, userApps) {
  const ind = P.type === "Industry", wd = hourly(M.G.filter((r) => !isWeekend(r.dow))), we = hourly(M.G.filter((r) => isWeekend(r.dow)));
  const all = M.G.map((r) => r.kw), pk = Math.max(...all), av = avg(all), H = hourly(M.G);
  const eui = avg(M.FM.map((m) => M.MV[M.MK.indexOf(m)])) / P.area;
  const sums = (a, b) => H.reduce((s, x, h) => s + ((a < b ? h >= a && h < b : h >= a || h < b) ? x : 0), 0);
  const apps = appRows(M, userApps.filter((u) => u.total > 0));
  return {
    params: P, intensity: r2(eui), peak: Math.round(pk), loadFactor: Math.round((av / pk) * 100), baseLoad: Math.round(Math.min(...H)),
    rating: eui < 8 ? "Excellent" : eui < 15 ? "Good" : eui < 25 ? "Average" : "High consumption",
    byAppliance: apps.map((a) => ({ name: a.name, kwh: a.total })), weekday: wd.map(r2), weekend: we.map(r2),
    split: ind ? { title: "Energy by shift", labels: ["Shift A 06–14", "Shift B 14–22", "Shift C 22–06"], values: [sums(6, 14), sums(14, 22), sums(22, 6)].map(r2) }
      : { title: "Occupied vs unoccupied", labels: ["Occupied 08–18", "Unoccupied"], values: [sums(8, 18), sums(18, 8)].map(r2) },
  };
}

export function forecast(dy) {
  const L = dy.slice(-60), n = L.length, xm = (n - 1) / 2, ym = avg(L.map((d) => d.s)), mu = avg(dy.map((d) => d.s));
  let nu = 0, de = 0; L.forEach((d, i) => { nu += (i - xm) * (d.s - ym); de += (i - xm) ** 2; });
  const b = de ? nu / de : 0;
  const fac = [...Array(7)].map((_, w) => { const x = dy.filter((d) => d.dow === w); return x.length ? avg(x.map((d) => d.s)) / mu : 1; });
  const t0 = new Date(L[n - 1].ds + "T12:00:00Z");
  const out = [...Array(30)].map((_, i) => { const d = new Date(+t0 + (i + 1) * 864e5); return { ds: d.toISOString().slice(5, 10), v: Math.max(0, (ym + b * (n + i - xm)) * fac[d.getUTCDay()]) }; });
  return { L, b, out };
}

export function insights(M, rate, userApps = []) {
  const dy = daily(M.G.filter((r) => M.baseDays.has(r.ds))), s = dy.map((d) => d.s), mu = avg(s), sd = Math.sqrt(avg(s.map((x) => (x - mu) ** 2)));
  const an = dy.filter((d) => Math.abs(d.s - mu) > 2 * sd), H = hourly(M.G), f = forecast(dy);
  const wk = avg(dy.filter((d) => isWeekend(d.dow)).map((d) => d.s)), wd = avg(dy.filter((d) => !isWeekend(d.dow)).map((d) => d.s));
  const tot = M.D.apps.reduce((a, x) => a + x[1], 0);
  const n = M.FM.length, m1 = n > 1 ? M.MV[M.MK.indexOf(M.FM[n - 1])] : 0, m0 = n > 1 ? M.MV[M.MK.indexOf(M.FM[n - 2])] : 0;
  const list = [
    `Peak demand hour is ${H.indexOf(Math.max(...H))}:00 (${Math.max(...H).toFixed(0)} kW average).`,
    `${M.D.apps[0][0]} drives ${((M.D.apps[0][1] / tot) * 100).toFixed(0)}% of all dataset energy.`,
    `Weekend days use ${Math.abs((1 - wk / wd) * 100).toFixed(0)}% ${wk < wd ? "less" : "more"} energy than weekdays.`,
  ];
  if (n > 1 && m0) list.push(`Last full month ${m1 > m0 ? "rose" : "fell"} ${Math.abs((m1 / m0 - 1) * 100).toFixed(1)}% vs the month before.`);
  list.push(`${an.length} day(s) deviate more than 2 standard deviations from normal.`);
  list.push(`Forecast: usage is trending ${f.b > 0 ? "up" : "down"} by ${Math.abs(f.b).toFixed(2)} kWh per day.`);
  const mine = userApps.filter((u) => u.total > 0).sort((a, b) => b.total - a.total);
  if (mine.length) {
    const proj = mine.reduce((s, u) => s + (u.monthly || 0), 0);
    list.push(`Your readings: ${mine[0].name} uses the most (${mine[0].total.toFixed(1)} kWh recorded).`);
    if (proj > 0) list.push(`Your manual appliance entries project to about ${proj.toFixed(0)} kWh/month (₹${Math.round(proj * rate).toLocaleString("en-IN")}).`);
  }
  const fc = f.out.reduce((a, x) => a + x.v, 0);
  return {
    insights: list, forecastKwh: Math.round(fc), forecastCost: Math.round(fc * rate), trendPerDay: r2(f.b), anomalyCount: an.length,
    chart: { actual: f.L.map((d) => ({ label: d.ds.slice(5), v: r2(d.s) })), forecast: f.out.map((x) => ({ label: x.ds, v: r2(x.v) })) },
    anomalies: an.map((d) => ({ ds: d.ds, kwh: r2(d.s), vsAvgPct: Math.round((d.s / mu - 1) * 100) })),
    _mu: mu,
  };
}

export function overview(readings, rate) {
  const ord = [...readings].sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  const sum = (a) => a.reduce((s, x) => s + (x.energyKwh || 0), 0);
  const man = ord.filter((x) => x.source === "manual"), io = ord.filter((x) => x.source === "iot"), tot = sum(ord);
  let acc = 0;
  const byApp = {}; ord.forEach((x) => (byApp[x.appliance] = (byApp[x.appliance] || 0) + x.energyKwh));
  const tips = [];
  if (!ord.length) tips.push("Add electricity readings to receive energy-saving suggestions.");
  else {
    if (tot > 100) tips.push("Your recorded energy consumption is high. Try reducing unnecessary appliance usage.");
    if (man.some((x) => x.hoursPerDay >= 8)) tips.push("Some appliances run 8+ hours a day. Consider reducing their operating time.");
    if (ord.some((x) => x.watts >= 1000)) tips.push("High-wattage appliances detected. Monitor their usage carefully.");
    const top = Object.entries(byApp).sort((a, b) => b[1] - a[1])[0];
    if (top) tips.push(`${top[0]} uses the most energy (${top[1].toFixed(1)} kWh). Start savings there.`);
  }
  return {
    totalKwh: r3(tot), manualKwh: r3(sum(man)), iotKwh: r3(sum(io)), estimatedCost: r2(tot * rate), count: ord.length,
    cumulative: ord.map((x) => ({ label: String(x.createdAt).slice(0, 10), v: r3((acc += x.energyKwh)) })),
    byAppliance: byApp, tips,
  };
}

export function report(M, readings, T, rate, period, D, userApps = []) {
  const g = period === "all" ? M.G : M.G.filter((r) => r.m === period);
  if (!g.length) return null;
  const tot = g.reduce((s, r) => s + r.kw, 0), pk = Math.max(...g.map((r) => r.kw)), av = avg(g.map((r) => r.kw));
  const bl = period === "all" ? M.MK.reduce((s, m, i) => s + bill(M.MV[i], T).tot, 0) : bill(tot, T).tot;
  const fm = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
  const rows = [
    ["Period", period === "all" ? `${M.MK[0]} to ${M.MK[M.MK.length - 1]}` : period],
    ["Total energy", tot.toFixed(1) + " kWh"],
    [`Energy cost @ ₹${rate}/unit`, fm(tot * rate)],
    ["Slab-tariff bill", fm(bl)],
    ["Peak demand", pk.toFixed(1) + " kW"],
    ["Average demand", av.toFixed(1) + " kW"],
    ["Load factor", ((av / pk) * 100).toFixed(0) + "%"],
    ["Top appliance", D.apps[0][0]],
    ["Your saved readings", `${readings.length} entries, ${readings.reduce((s, r) => s + r.energyKwh, 0).toFixed(3)} kWh`],
  ];
  const ins = insights(M, rate, userApps);
  const csv = rows.map((r) => r.join(",")).join("\n") + "\n\nMonth,kWh,Cost,Bill\n" + M.MK.map((m, i) => [m, M.MV[i].toFixed(1), (M.MV[i] * rate).toFixed(0), bill(M.MV[i], T).tot.toFixed(0)].join(",")).join("\n");
  return { generatedAt: new Date().toISOString(), rows, insights: ins.insights, csv, months: M.MK };
}
