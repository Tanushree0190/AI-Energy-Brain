// AI Energy Brain – main entry. Core tabs live here; the extra tabs are in extensions.js and pay.js.
// Every number shown comes from the backend (see backend/routes/*). Nothing is stored in the browser.
import { get, post, put, del } from "./api.js";
import { $, esc, mk, NL, PAL, toast, safe, debounce, state, f3, nv, LOAD, go } from "./ui.js";
import "./extensions.js";
import "./pay.js";
import "./ml.js";

const T = ["Overview", "Add Reading", "AI Prediction", "Dataset Analytics", "IoT Monitor", "Readings", "Advanced Charts", "Monthly Analysis", "Electricity Bills", "Energy Saving", "Energy Storage", "Solar & Renewables", "Building & Industry", "AI Insights", "Reports & Print", "Pay Bills", "Settings", "ML Forecast"];
let cur = 0;
$("nav").innerHTML = T.map((t, i) => `<button data-i="${i}">${t}</button>`).join("");
$("nav").onclick = (e) => { if (e.target.dataset.i != null) show(+e.target.dataset.i); };
export const show = safe(async (i) => {
  cur = i;
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("on", s.id === "t" + i));
  document.querySelectorAll("nav button").forEach((b, j) => b.classList.toggle("on", i === j));
  await LOAD[i]?.();
});
const refresh = () => show(cur);

/* ---------- 0 Overview ---------- */
LOAD[0] = async () => {
  const o = await get("/overview");
  state.rate = o.rate;
  $("k1").textContent = f3(o.totalKwh) + " kWh"; $("k2").textContent = "₹" + o.estimatedCost.toFixed(2);
  $("k3").textContent = f3(o.manualKwh) + " kWh"; $("k4").textContent = f3(o.iotKwh) + " kWh";
  $("rl").textContent = `Estimated cost (₹${o.rate}/unit)`;
  mk("c1", "line", { labels: o.cumulative.map((x) => x.label), datasets: [{ data: o.cumulative.map((x) => x.v), borderColor: "#22d3a0", backgroundColor: "rgba(34,211,160,.15)", fill: true, tension: 0.3, pointRadius: 2 }] }, NL);
  mk("c2", "doughnut", { labels: ["Manual", "IoT"], datasets: [{ data: [o.manualKwh, o.iotKwh], backgroundColor: ["#22d3a0", "#6c8cff"], borderWidth: 0 }] });
  mk("c3", "bar", { labels: Object.keys(o.byAppliance), datasets: [{ data: Object.values(o.byAppliance), backgroundColor: PAL, borderRadius: 6 }] }, NL);
  $("tips").innerHTML = o.tips.map((x) => `<li>${esc(x)}</li>`).join("");
};

/* ---------- 1 Add Reading ---------- */
const usage = () => ({ appliance: $("fa").value.trim(), watts: nv("fw"), hoursPerDay: nv("fh"), days: nv("fd"), date: $("fdt").value || undefined });
const preview = debounce(async () => {
  try {
    const r = await post("/calc/energy", usage());
    $("pv").textContent = f3(r.energyKwh) + " kWh"; $("pc").textContent = `Estimated cost: ₹${r.cost.toFixed(2)} (at ₹${r.rate}/unit)`;
    mk("c4", "bar", { labels: ["Per day", "Total"], datasets: [{ data: [r.perDayKwh, r.energyKwh], backgroundColor: ["#6c8cff", "#22d3a0"], borderRadius: 6 }] }, NL);
  } catch (e) { $("pv").textContent = "—"; $("pc").textContent = e.message; }
}, 250);
LOAD[1] = () => preview();
["fw", "fh", "fd"].forEach((i) => ($(i).oninput = preview));
$("save").onclick = safe(async () => {
  const r = await post("/readings/manual", usage());
  toast(`Saved ${f3(r.reading.energyKwh)} kWh · ₹${r.cost.toFixed(2)}`);
});

/* ---------- 2 AI Prediction ---------- */
$("pr").onclick = safe(async () => {
  $("ps").textContent = "Predicting… (the first run can take a few seconds)";
  const r = await post("/predict", { watts: nv("pw"), hoursPerDay: nv("ph"), days: nv("pd") });
  $("ps").textContent = r.model === "random-forest" ? "Predicted by the trained Random Forest model" : "Calculated with the energy formula";
  const diff = r.predictedEnergyKwh - r.formulaKwh;
  $("pres").innerHTML = `<div class="res"><div class="big">${f3(r.predictedEnergyKwh)} kWh</div><div>Estimated cost: ₹${r.cost.toFixed(2)}</div>
    <small class="muted">Formula (W × h × days ÷ 1000): ${f3(r.formulaKwh)} kWh${r.model === "random-forest" ? ` · model differs by ${diff >= 0 ? "+" : ""}${f3(diff)} kWh` : ""}. Estimate, not a measured reading.</small>
    ${r.warning ? `<div class="banner warn" style="margin-top:10px">${esc(r.warning)}</div>` : ""}</div>`;
  mk("c5", "bar", { labels: ["Per day", "Per week", "Total"], datasets: [{ data: [r.perDayKwh, r.perWeekKwh, r.predictedEnergyKwh], backgroundColor: ["#6c8cff", "#fbbf24", "#22d3a0"], borderRadius: 6 }] }, NL);
});

/* ---------- 3 Dataset Analytics ---------- */
LOAD[3] = async () => {
  const D = await get("/dataset");
  $("d1").textContent = D.n; $("d2").textContent = D.total.toLocaleString() + " kWh"; $("d3").textContent = D.apps.length; $("d4").textContent = (D.total / D.n).toFixed(2) + " kWh";
  const Lb = D.apps.map((a) => a[0]);
  mk("c6", "bar", { labels: Lb, datasets: [{ data: D.apps.map((a) => a[1]), backgroundColor: PAL, borderRadius: 5 }] }, { indexAxis: "y", ...NL });
  mk("c7", "line", { labels: Object.keys(D.mon), datasets: [{ data: Object.values(D.mon), borderColor: "#6c8cff", backgroundColor: "rgba(108,140,255,.15)", fill: true, tension: 0.3 }] }, NL);
  mk("c8", "doughnut", { labels: Object.keys(D.src), datasets: [{ data: Object.values(D.src), backgroundColor: ["#6c8cff", "#22d3a0"], borderWidth: 0 }] });
  mk("c9", "bar", { labels: Lb, datasets: [{ data: D.apps.map((a) => a[2]), backgroundColor: "#fbbf24", borderRadius: 5 }] }, NL);
  mk("c10", "scatter", { datasets: [{ data: D.scatter.map((p) => ({ x: p[0], y: p[1] })), backgroundColor: "rgba(34,211,160,.6)", pointRadius: 3 }] }, { ...NL, scales: { x: { title: { display: true, text: "Watts" } }, y: { title: { display: true, text: "kWh" } } } });
};

/* ---------- 4 IoT Monitor ---------- */
LOAD[4] = async () => {
  const { series, latest: l } = await get("/iot");
  mk("c11", "line", { labels: series.map((x) => new Date(x.createdAt).toLocaleString()), datasets: [{ label: "Power (W)", data: series.map((x) => x.watts), borderColor: "#22d3a0", tension: 0.3, pointRadius: 2 }, { label: "Voltage (V)", data: series.map((x) => x.voltage), borderColor: "#fbbf24", tension: 0.3, pointRadius: 2, hidden: true }] });
  $("dev").innerHTML = l ? `<li>Device: <b>${esc(l.deviceId || "—")}</b></li><li>Appliance: <b>${esc(l.appliance)}</b></li><li>Voltage: <b>${l.voltage} V</b></li><li>Current: <b>${l.current} A</b></li><li>Power: <b>${l.watts} W</b></li><li>Energy: <b>${l.energyKwh} kWh</b></li>` : "<li>No IoT readings yet.</li>";
};
$("sim").onclick = safe(async () => { await post("/readings/simulate-iot"); await LOAD[4](); toast("Simulated reading saved"); });


/* ---------- IoT devices panel (devices, setup snippet, location for bill payment) ---------- */
$("t4").insertAdjacentHTML("beforeend", `<div class="card" style="margin-top:16px"><h2>Connected devices</h2><h3>Every reading a device sends is saved and drawn into the graphs (Advanced Charts, Monthly Analysis)</h3>
 <div class="tw"><table><thead><tr><th>Device</th><th>Status</th><th>Last power</th><th>Last seen</th><th>Location</th></tr></thead><tbody id="iot_dev_tb"></tbody></table></div>
 <p style="margin-top:12px"><button class="gh" id="iot_use_loc">📍 Use device location for bill payment</button></p>
 <h3 style="margin-top:18px">Connect your ESP32 / meter</h3>
 <p class="muted">POST JSON to <code id="iot_url"></code> with header <code>x-api-key</code> (the <code>IOT_API_KEY</code> in backend/.env). Send <code>meterKwh</code> (the meter's running total, e.g. from a PZEM) and the backend works out the energy used since the last report. Add <code>lat</code>/<code>lon</code> once so the bill-payment screen can find offices near the meter. Offline buffer: <code>/api/readings/iot/batch</code> (up to 100 readings with <code>timestamp</code>).</p>
 <pre style="background:#0e1527;padding:12px;border-radius:8px;overflow:auto;font-size:12px">{ "deviceId": "esp32-01", "voltage": 230.1, "current": 0.412, "power": 76.3,
  "meterKwh": 12.534, "lat": 28.6139, "lon": 77.2090 }</pre></div>`);
$("iot_url").textContent = location.origin + "/api/readings/iot";
const loadDevices = async () => {
  const dv = await get("/iot/devices");
  $("iot_dev_tb").innerHTML = dv.length ? dv.map((d) => `<tr><td><b>${esc(d.deviceId)}</b></td><td><span class="pill ${d.online ? "success" : "cancelled"}">${d.online ? "online" : "offline"}</span></td><td>${d.lastWatts ?? "—"} W</td><td>${new Date(d.lastSeen).toLocaleString()}</td><td>${d.hasLocation ? d.lat.toFixed(4) + ", " + d.lon.toFixed(4) : '<span class="muted">not set</span>'}</td></tr>`).join("") : '<tr><td colspan="5" class="muted">No devices yet. Press “Add simulated reading” or connect your ESP32.</td></tr>';
};
const baseIot = LOAD[4]; LOAD[4] = async () => { await baseIot(); await loadDevices(); };
$("iot_use_loc").onclick = safe(async () => { state.prefillLoc = await get("/locations/device"); go(15); });

/* ---------- 5 Readings (edit / delete) ---------- */
let ALL = [];
const draw = () => {
  const q = $("q").value.toLowerCase(), s = $("sf").value, r = ALL.filter((x) => (s === "all" || x.source === s) && (x.appliance || "").toLowerCase().includes(q));
  $("cnt").textContent = `${r.length} of ${ALL.length} shown`;
  $("tb").innerHTML = r.map((x) => `<tr><td><span class="pill ${x.source}">${x.source}</span></td><td>${esc(x.appliance)}</td><td>${x.watts}</td><td>${x.energyKwh} kWh</td><td>${new Date(x.createdAt).toLocaleString()}</td>
    <td class="actions">${x.source === "manual" ? `<button class="link" data-edit="${esc(x.id)}">Edit</button>` : ""}<button class="link red" data-del="${esc(x.id)}">Delete</button></td></tr>`).join("");
};
LOAD[5] = async () => { ALL = await get("/readings"); draw(); };
$("q").oninput = draw; $("sf").onchange = draw;
$("tb").onclick = safe(async (e) => {
  const id = e.target.dataset.del || e.target.dataset.edit;
  if (!id) return;
  const x = ALL.find((r) => r.id === id);
  if (e.target.dataset.del) {
    if (!confirm(`Delete this ${x.appliance} reading?`)) return;
    await del("/readings/" + id); toast("Reading deleted");
  } else {
    const w = prompt("Power (watts)", x.watts); if (w === null) return;
    const h = prompt("Hours per day", x.hoursPerDay); if (h === null) return;
    const d = prompt("Number of days", x.days); if (d === null) return;
    await put("/readings/" + id, { watts: +w, hoursPerDay: +h, days: +d }); toast("Reading updated");
  }
  await LOAD[5]();
});

$("reset").onclick = safe(async () => { await post("/readings/reset-demo"); toast("Demo data restored"); refresh(); });

// first screen
get("/settings").then((s) => (state.rate = s.rate)).catch(() => {});
show(0);
