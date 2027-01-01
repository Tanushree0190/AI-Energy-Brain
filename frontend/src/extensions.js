// Tabs 6–14 and 16: advanced charts (incl. 3-D), monthly analysis, bills, saving, storage, solar, building, AI insights, reports, settings.
// Each tab loads its data from the backend and sends every change back to it.
import { get, post, put, del } from "./api.js";
import { $, esc, mk, NL, PAL, toast, safe, debounce, state, f3, fm, nv, st, wire, sec, L, K, C, TB, HL, col, LOAD, go } from "./ui.js";

const fillSelect = (el, vals, keep) => {
  const v = keep ?? el.value;
  el.innerHTML = vals.map((x) => `<option>${esc(x)}</option>`).join("");
  if (vals.includes(v)) el.value = v;
};

/* ================= 6 Advanced charts (8 charts incl. 3-D surface) ================= */
const AT = ["Load Curve", "Summary Chart", "Heat Map", "Time Series", "Calendar Chart", "Demand Duration", "Scatter Plot", "Surface Plot (3-D)"];
let ai = 0, ADV = null;
sec(6, `<div class="card" style="margin-bottom:16px"><div class="tb"><label style="margin:0;flex:1">Data type<select id="fty"><option>kW</option><option>kWh</option></select></label><label style="margin:0;flex:1">Days<select id="fdy"><option value="all">All days</option><option value="wd">Weekdays</option><option value="we">Weekends</option></select></label><label style="margin:0;flex:1">Month<select id="fmo"><option value="all">All months</option></select></label><button class="p" id="fap" style="align-self:end;margin:0">Apply filters</button></div><nav id="ab" style="margin:12px 0 0"></nav></div>
<div class="card" style="margin-bottom:16px"><h2>Add a reading to these graphs</h2><h3>Saved to the backend and drawn into every chart below, including the 3-D surface</h3>
<div class="row3"><label>Appliance<input id="qa_app" value="Air Conditioner"></label><label>Power (watts)<input id="qa_w" type="number" min="1" value="1500"></label><label>Hours per day<input id="qa_h" type="number" step="0.1" min="0.1" max="24" value="6"></label></div>
<div class="row3"><label>Number of days<input id="qa_d" type="number" min="1" value="3"></label><label>Date of last day<input id="qa_dt" type="date"></label><div style="align-self:end"><button class="p" id="qa_go">Add to graphs</button></div></div></div>
<div class="card"><h2 id="at"></h2><p class="muted">Hourly demand = dataset monthly totals spread over a typical daily profile, plus the readings you add.</p><div class="ch" style="height:380px"><canvas id="ca"></canvas></div><div id="cd" class="tw"></div><div id="sw"><canvas id="cs" width="900" height="420" style="width:100%"></canvas><label>Rotate view<input id="rot" type="range" min="0" max="360" value="40"></label></div></div>`);
const filt = () => `type=${$("fty").value}&days=${$("fdy").value}&month=${encodeURIComponent($("fmo").value)}`;
const loadAdv = safe(async () => {
  const keep = $("fmo").value;
  ADV = await get("/charts/advanced?" + filt());
  fillSelect($("fmo"), ["all", ...ADV.months], keep);
  $("fmo").options[0].textContent = "All months";
  drawAdv();
});
function drawAdv() {
  const a = ADV, u = a.unit;
  $("ab").innerHTML = AT.map((t, i) => `<button data-j="${i}" class="${i === ai ? "on" : ""}">${t}</button>`).join("");
  st("at", `${AT[ai]} (${u})`);
  const sh = (c, d, s) => { $("ca").parentNode.style.display = c ? "block" : "none"; $("cd").style.display = d ? "block" : "none"; $("sw").style.display = s ? "block" : "none"; };
  if (a.empty) { sh(0, 1, 0); $("cd").innerHTML = "<p class=muted>No data for this filter.</p>"; return; }
  if (ai === 0) { sh(1, 0, 0); mk("ca", "line", { labels: HL, datasets: [{ label: "Average " + u, data: a.loadCurve.avg, borderColor: "#22d3a0", tension: 0.35, fill: true, backgroundColor: "rgba(34,211,160,.12)" }, { label: "Peak " + u, data: a.loadCurve.peak, borderColor: "#f87171", tension: 0.35 }] }); }
  else if (ai === 1) { sh(1, 0, 0); mk("ca", "bar", { labels: a.summary.months, datasets: [{ label: "Average " + u, data: a.summary.avg, backgroundColor: "#6c8cff", borderRadius: 5 }, { label: "Peak " + u, data: a.summary.peak, backgroundColor: "#f87171", borderRadius: 5 }] }); }
  else if (ai === 2) {
    sh(0, 1, 0); const h = a.heatmap, n = h.days.length;
    $("cd").innerHTML = `<canvas id="hm" width="${n * 4}" height="288"></canvas><p class="muted">Rows: hour 0–23 (top to bottom). Columns: days (${h.days[0]} → ${h.days[n - 1]}). Red = high demand.</p>`;
    const x = $("hm").getContext("2d");
    h.matrix.forEach((row, hr) => row.forEach((v, i) => { x.fillStyle = col(v / h.max); x.fillRect(i * 4, hr * 12, 4, 12); }));
  }
  else if (ai === 3) { sh(1, 0, 0); mk("ca", "line", { labels: a.timeSeries.labels, datasets: [{ label: u === "kW" ? "Average kW per day" : "kWh per day", data: a.timeSeries.values, borderColor: "#6c8cff", pointRadius: 0, tension: 0.2 }] }); }
  else if (ai === 4) {
    sh(0, 1, 0);
    $("cd").innerHTML = a.calendar.months.map((m) => `<p class="muted" style="margin:10px 0 4px">${m.month}</p><div style="display:flex;flex-wrap:wrap;gap:4px">${m.days.map((d) => `<div title="${d.ds}: ${d.kwh.toFixed(1)} kWh" style="width:28px;height:28px;border-radius:5px;background:${col(d.kwh / a.calendar.max)};font-size:10px;display:flex;align-items:center;justify-content:center;color:#fff">${d.day}</div>`).join("")}</div>`).join("");
  }
  else if (ai === 5) { sh(1, 0, 0); mk("ca", "line", { labels: a.duration.map((_, i) => i + "%"), datasets: [{ label: `Demand (${u}) sorted high to low`, data: a.duration, borderColor: "#fbbf24", fill: true, backgroundColor: "rgba(251,191,36,.12)", pointRadius: 0 }] }); }
  else if (ai === 6) { sh(1, 0, 0); mk("ca", "scatter", { datasets: [{ label: "Hour vs " + u, data: a.scatter, backgroundColor: "rgba(34,211,160,.5)", pointRadius: 2 }] }, { scales: { x: { title: { display: true, text: "Hour of day" } }, y: { title: { display: true, text: u } } } }); }
  else { sh(0, 0, 1); surf(); }
}
// 3-D surface: days × hour × demand, projected by hand onto a canvas; the slider rotates it.
function surf() {
  const s = ADV?.surface; if (!s) return;
  const x = $("cs").getContext("2d"), W = 900, Hh = 420, nx = s.days.length, Z = s.Z, mx = s.max || 1;
  x.clearRect(0, 0, W, Hh); if (nx < 2) return;
  const a = (nv("rot") * Math.PI) / 180, q = [];
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < 23; j++) {
    const p = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([u, w]) => {
      const X = u / (nx - 1) - 0.5, Y = w / 23 - 0.5, z = Z[u][w] / mx, ry = X * Math.sin(a) + Y * Math.cos(a);
      return [W / 2 + (X * Math.cos(a) - Y * Math.sin(a)) * W * 0.55, Hh * 0.68 + ry * Hh * 0.34 - z * Hh * 0.5, ry];
    });
    q.push({ p, d: (p[0][2] + p[2][2]) / 2, z: (Z[i][j] + Z[i + 1][j + 1]) / 2 / mx });
  }
  q.sort((m, n) => m.d - n.d).forEach((k) => { x.beginPath(); k.p.forEach((t, n) => (n ? x.lineTo(t[0], t[1]) : x.moveTo(t[0], t[1]))); x.closePath(); x.fillStyle = col(k.z); x.fill(); x.strokeStyle = "rgba(0,0,0,.18)"; x.stroke(); });
  x.fillStyle = "#8b97b8"; x.font = "13px sans-serif";
  x.fillText(`${s.days[0]} → ${s.days[nx - 1]} · hour of day · demand (peak ${mx.toFixed(1)} kW). Drag the slider to rotate.`, 10, 18);
}
LOAD[6] = loadAdv;
$("fap").onclick = async () => { await loadAdv(); toast("Filters applied"); };
$("ab").onclick = (e) => { if (e.target.dataset.j != null && ADV) { ai = +e.target.dataset.j; drawAdv(); } };
$("rot").oninput = surf;
$("qa_go").onclick = safe(async () => {
  const r = await post("/readings/manual", { appliance: $("qa_app").value.trim(), watts: nv("qa_w"), hoursPerDay: nv("qa_h"), days: nv("qa_d"), date: $("qa_dt").value || undefined });
  await loadAdv(); toast(`Added ${f3(r.reading.energyKwh)} kWh – graphs updated`);
});

/* ================= 7 Monthly analysis (3-D bars) ================= */
sec(7, `<div class="card" style="margin-bottom:16px"><h2>Energy usage — last 3 full months</h2><h3 id="m3"></h3><svg id="iso" viewBox="0 0 520 250" style="width:100%;max-height:300px"></svg></div><div class="g g2">${C("Monthly energy", "kWh per month (grey bars are partial months)", "cm")}${TB(["Month", "kWh", "Cost", "Change"], "mt")}</div>`);
LOAD[7] = async () => {
  const d = await get("/charts/monthly"), l3 = d.last3, mx = Math.max(...l3.map((m) => m.kwh), 1);
  st("m3", l3.map((m) => `${m.month}: ${Math.round(m.kwh).toLocaleString()} kWh`).join(" · "));
  $("iso").innerHTML = l3.map((m, i) => { const h = (m.kwh / mx) * 150, x = 50 + i * 160, t = 210 - h;
    return `<polygon points="${x},${t} ${x + 50},${t - 20} ${x + 100},${t} ${x + 50},${t + 20}" fill="#eaf1ff"/><polygon points="${x},${t} ${x + 50},${t + 20} ${x + 50},230 ${x},210" fill="#b9d3ff"/><polygon points="${x + 50},${t + 20} ${x + 100},${t} ${x + 100},210 ${x + 50},230" fill="#6ea6ff"/><text x="${x + 50}" y="${t - 40}" fill="#8bb4ff" text-anchor="middle" font-size="14">${m.month}</text><text x="${x + 50}" y="${t - 24}" fill="#8b97b8" text-anchor="middle" font-size="12">${Math.round(m.kwh).toLocaleString()} kWh</text>`; }).join("");
  mk("cm", "bar", { labels: d.labels, datasets: [{ data: d.values, backgroundColor: d.partial.map((p) => (p ? "#475377" : "#22d3a0")), borderRadius: 6 }] }, NL);
  $("mt").innerHTML = d.table.map((r) => `<tr><td>${r.month}${r.partial ? " (partial)" : ""}</td><td>${Math.round(r.kwh).toLocaleString()}</td><td>${fm(r.cost)}</td><td style="color:${r.change > 0 ? "#f87171" : "#22d3a0"}">${r.change == null ? "—" : (r.change > 0 ? "+" : "") + r.change.toFixed(1) + "%"}</td></tr>`).join("");
};

/* ================= 8 Electricity bills (tariff + meter readings) ================= */
const TK = ["s1", "r1", "s2", "r2", "r3", "fx", "tx"];
sec(8, `<div class="g g4">${K("Last full-month bill", "bk1")}${K("Average monthly bill", "bk2", "w")}${K("Projected next bill", "bk3", "b")}${K("Bill for your saved readings", "bk4", "b")}</div>
<div class="g g21">${C("Monthly bill breakdown", "Slab tariff + fixed charge + tax", "cb", 330)}<div class="card"><h2>Tariff settings</h2><h3>Editable slab tariff (₹ per unit) · saved automatically</h3>${L("s1", "Slab 1 units", 100)}${L("r1", "Slab 1 rate", 4, 'step="0.1"')}${L("s2", "Slab 2 units", 100)}${L("r2", "Slab 2 rate", 6.5, 'step="0.1"')}${L("r3", "Rate above slab 2", 8, 'step="0.1"')}${L("fx", "Fixed charge (₹)", 50)}${L("tx", "Tax %", 9)}</div></div>
${TB(["Month", "kWh", "Energy", "Fixed", "Tax", "Total"], "bt")}
<div class="g g2" style="margin-top:16px"><div class="card"><h2>Generate a bill from your meter reading</h2><h3>Units = current − previous, priced with the tariff above, then you can pay it</h3>
<div class="row2"><label>Consumer / account number<input id="mb_no" placeholder="e.g. MYS-123456"></label><label>Provider (discom)<input id="mb_pr" placeholder="e.g. CESC Mysore"></label></div>
<div class="row3"><label>Previous reading<input id="mb_prev" type="number" min="0" value="1000"></label><label>Current reading<input id="mb_cur" type="number" min="0" value="1240"></label><label>Reading date<input id="mb_dt" type="date"></label></div>
<button class="p" id="mb_go">Generate bill</button></div>
<div class="card"><h2>Your generated bills</h2><h3>Pay an unpaid bill in one click</h3><div class="tw"><table><thead><tr><th>Consumer</th><th>Units</th><th>Total</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody id="mb_tb"></tbody></table></div></div></div>`);
const renderBills = (d) => {
  mk("cb", "bar", { labels: d.months.map((b) => b.month), datasets: [{ label: "Energy charges", data: d.months.map((b) => b.energy), backgroundColor: "#22d3a0" }, { label: "Fixed", data: d.months.map((b) => b.fixed), backgroundColor: "#fbbf24" }, { label: "Tax", data: d.months.map((b) => b.tax), backgroundColor: "#6c8cff" }] }, { scales: { x: { stacked: true }, y: { stacked: true } } });
  st("bk1", fm(d.lastBill)); st("bk2", fm(d.avgBill)); st("bk3", fm(d.projected)); st("bk4", fm(d.savedReadingsBill));
  $("bt").innerHTML = d.months.map((b) => `<tr><td>${b.month}</td><td>${Math.round(b.kwh).toLocaleString()}</td><td>${fm(b.energy)}</td><td>${fm(b.fixed)}</td><td>${fm(b.tax)}</td><td><b>${fm(b.total)}</b></td></tr>`).join("");
};
const loadMeterBills = async () => {
  const rows = await get("/bills/meter");
  $("mb_tb").innerHTML = rows.length ? rows.map((b) => `<tr><td>${esc(b.consumerNo)}</td><td>${b.units}</td><td><b>₹${b.total.toFixed(2)}</b></td><td>${b.dueDate}</td><td><span class="pill ${b.status}">${b.status}</span></td><td class="actions">${b.status === "unpaid" ? `<button class="link" data-pay="${esc(b.id)}">Pay</button><button class="link red" data-rm="${esc(b.id)}">Delete</button>` : ""}</td></tr>`).join("") : '<tr><td colspan="6" class="muted">No bills yet. Enter a meter reading on the left.</td></tr>';
};
LOAD[8] = async () => {
  const d = await get("/bills");
  TK.forEach((k) => { if (document.activeElement !== $(k)) $(k).value = d.tariff[k]; });
  renderBills(d); await loadMeterBills();
};
wire(TK, debounce(safe(async () => renderBills(await put("/bills/tariff", Object.fromEntries(TK.map((k) => [k, nv(k)])))))));
$("mb_go").onclick = safe(async () => {
  const b = await post("/bills/meter", { consumerNo: $("mb_no").value, provider: $("mb_pr").value, previousReading: nv("mb_prev"), currentReading: nv("mb_cur"), readingDate: $("mb_dt").value || undefined });
  toast(`Bill generated: ${b.units} units = ₹${b.total.toFixed(2)}`); $("mb_prev").value = b.currentReading; await loadMeterBills();
});
$("mb_tb").onclick = safe(async (e) => {
  if (e.target.dataset.pay) { state.payBill = e.target.dataset.pay; go(15); }
  if (e.target.dataset.rm && confirm("Delete this bill?")) { await del("/bills/meter/" + e.target.dataset.rm); await loadMeterBills(); }
});

/* ================= generic "set parameters -> backend calculates" tabs ================= */
function calcTab(idx, key, ids, read, fill, render, selects = []) {
  const run = debounce(safe(async () => render(await put("/" + key, read()))), 400);
  wire(ids, run); selects.forEach((i) => ($(i).onchange = run));
  LOAD[idx] = async () => { const d = await get("/" + key); fill(d); render(d); };
}

/* ---- 9 Energy saving ---- */
sec(9, `<div class="g g4">${K("kWh saved / month", "ss1")}${K("Savings / month", "ss2", "w")}${K("Savings / year", "ss3", "b")}${K("CO₂ avoided / year", "ss4", "b")}</div><div class="g g21">${C("Before vs after", "Monthly kWh by appliance", "cs1", 380)}<div class="card"><h2>Saving simulator</h2><h3>Apply to</h3><select id="sa"></select><label>Reduce usage by <b id="srv">15</b>%<input id="sr" type="range" min="0" max="60" value="15"></label><label>Efficiency upgrade <b id="sev">25</b>%<input id="se" type="range" min="0" max="60" value="25"></label><p class="muted">CO₂ uses 0.82 kg/kWh (assumed grid factor). Appliances you add under "Add Reading" appear as “(your reading)”.</p><ul id="stips"></ul></div></div>`);
calcTab(9, "saving", ["sr", "se"], () => { st("srv", $("sr").value); st("sev", $("se").value); return { appliance: $("sa").value, reduce: nv("sr"), efficiency: nv("se") }; },
  (d) => { fillSelect($("sa"), d.appliances, d.params.appliance); $("sa").value = d.params.appliance; $("sr").value = d.params.reduce; $("se").value = d.params.efficiency; },
  (d) => { st("srv", d.params.reduce); st("sev", d.params.efficiency); st("ss1", d.kwhSavedMonth.toFixed(1)); st("ss2", fm(d.savedMonth)); st("ss3", fm(d.savedYear)); st("ss4", d.co2Year.toLocaleString() + " kg");
    mk("cs1", "bar", { labels: d.rows.map((x) => x.name), datasets: [{ label: "Before", data: d.rows.map((x) => x.before), backgroundColor: "#6c8cff", borderRadius: 4 }, { label: "After", data: d.rows.map((x) => x.after), backgroundColor: "#22d3a0", borderRadius: 4 }] }, { indexAxis: "y" });
    $("stips").innerHTML = d.tips.map((t) => `<li>${esc(t)}</li>`).join(""); }, ["sa"]);

/* ---- 10 Energy storage ---- */
const SK = ["tc", "tp", "td", "te", "ta", "tz", "tk"];
sec(10, `<div class="g g4">${K("Peak reduction (peak window)", "st1")}${K("Savings / day", "st2", "w")}${K("Savings / year", "st3", "b")}${K("Payback", "st4", "b")}</div><div class="g g2">${C("Load with and without battery", "Average day, kW", "xl")}${C("Battery state of charge", "kWh stored", "xs")}</div><div class="card"><h2>Battery settings</h2><h3>Charges 00–06h, discharges in the peak window. Peak rate = 1.4× and off-peak = 0.7× your rate (assumed). Saved automatically.</h3><div class="g g4" style="margin:0">${L("tc", "Capacity (kWh)", 200)}${L("tp", "Power (kW)", 50)}${L("td", "Depth of discharge %", 80)}${L("te", "Efficiency %", 90)}${L("ta", "Peak start (h)", 17)}${L("tz", "Peak end (h)", 22)}${L("tk", "Cost per kWh (₹)", 20000)}</div></div>`);
calcTab(10, "storage", SK, () => ({ cap: nv("tc"), power: nv("tp"), dod: nv("td"), eff: nv("te"), peakStart: nv("ta"), peakEnd: nv("tz"), costPerKwh: nv("tk") }),
  (d) => { const p = d.params; [["tc", p.cap], ["tp", p.power], ["td", p.dod], ["te", p.eff], ["ta", p.peakStart], ["tz", p.peakEnd], ["tk", p.costPerKwh]].forEach(([i, v]) => { if (document.activeElement !== $(i)) $(i).value = v; }); },
  (d) => { st("st1", d.peakReduction.toFixed(1) + " kW"); st("st2", fm(d.savedDay)); st("st3", fm(d.savedYear)); st("st4", d.paybackYears ? d.paybackYears.toFixed(1) + " yrs" : "n/a");
    mk("xl", "line", { labels: HL, datasets: [{ label: "Without battery", data: d.without, borderColor: "#f87171", tension: 0.3 }, { label: "With battery", data: d.withBattery, borderColor: "#22d3a0", tension: 0.3 }] });
    mk("xs", "bar", { labels: HL, datasets: [{ label: "SoC (kWh)", data: d.soc, backgroundColor: "#6c8cff", borderRadius: 4 }] }); });

/* ---- 11 Solar ---- */
sec(11, `<div class="g g4">${K("Annual generation", "so1")}${K("Savings / year", "so2", "w")}${K("System cost", "so3", "b")}${K("Payback", "so4", "b")}</div><div class="g g21">${C("Solar generation vs consumption", "kWh per month", "xg", 330)}<div class="card"><h2>Solar system</h2><h3>Adjust to size your plant · saved automatically</h3>${L("ok", "System size (kW)", 50)}${L("os", "Peak sun hours / day", 5.2, 'step="0.1"')}${L("op", "Performance ratio %", 78)}${L("oc", "Cost per kW (₹)", 55000)}<p class="muted">Monthly factors model seasonal sunshine (assumed). CO₂ avoided: <b id="so5"></b></p></div></div>`);
calcTab(11, "solar", ["ok", "os", "op", "oc"], () => ({ size: nv("ok"), sun: nv("os"), pr: nv("op"), costPerKw: nv("oc") }),
  (d) => { const p = d.params; [["ok", p.size], ["os", p.sun], ["op", p.pr], ["oc", p.costPerKw]].forEach(([i, v]) => { if (document.activeElement !== $(i)) $(i).value = v; }); },
  (d) => { mk("xg", "bar", { labels: d.labels, datasets: [{ label: "Consumption", data: d.consumption, backgroundColor: "#6c8cff", borderRadius: 4 }, { label: "Solar generation", data: d.generation, backgroundColor: "#fbbf24", borderRadius: 4 }] });
    st("so1", d.annualKwh.toLocaleString() + " kWh"); st("so2", fm(d.savedYear)); st("so3", fm(d.systemCost)); st("so4", d.paybackYears ? d.paybackYears.toFixed(1) + " yrs" : "n/a"); st("so5", d.co2Tonnes.toFixed(1) + " t / year"); });

/* ---- 12 Building & industry ---- */
sec(12, `<div class="g g4">${K("Energy intensity", "bd1")}${K("Peak demand", "bd2", "w")}${K("Load factor", "bd3", "b")}${K("Base load", "bd4", "b")}</div><div class="g g3">${C("Load by appliance", "Share of energy", "bg1")}${C("Weekday vs weekend", "Average kW by hour", "bg2")}${C("Occupied vs unoccupied", "", "bg3")}</div><div class="card"><div class="tb" style="margin:0"><label style="margin:0;flex:1">Facility type<select id="bm"><option>Building</option><option>Industry</option></select></label>${L("ba", "Floor area (m²)", 500)}<p class="muted" id="brt" style="flex:1;align-self:end"></p></div></div>`);
calcTab(12, "building", ["ba"], () => ({ type: $("bm").value, area: nv("ba") }),
  (d) => { $("bm").value = d.params.type; if (document.activeElement !== $("ba")) $("ba").value = d.params.area; },
  (d) => { st("bd1", d.intensity.toFixed(1) + " kWh/m²/mo"); st("bd2", d.peak + " kW"); st("bd3", d.loadFactor + "%"); st("bd4", d.baseLoad + " kW"); st("brt", `Rating: ${d.rating} (thresholds assumed)`);
    mk("bg1", "doughnut", { labels: d.byAppliance.map((a) => a.name), datasets: [{ data: d.byAppliance.map((a) => a.kwh), backgroundColor: PAL, borderWidth: 0 }] }, { plugins: { legend: { display: false } } });
    mk("bg2", "line", { labels: HL, datasets: [{ label: "Weekday", data: d.weekday, borderColor: "#22d3a0", tension: 0.3 }, { label: "Weekend", data: d.weekend, borderColor: "#fbbf24", tension: 0.3 }] });
    $("bg3").closest(".card").querySelector("h2").textContent = d.split.title;
    mk("bg3", "doughnut", { labels: d.split.labels, datasets: [{ data: d.split.values, backgroundColor: ["#6c8cff", "#22d3a0", "#fbbf24"], borderWidth: 0 }] }); }, ["bm"]);

/* ================= 13 AI insights ================= */
sec(13, `<div class="g g4">${K("Forecast next 30 days", "ak1")}${K("Forecast cost", "ak2", "w")}${K("Trend", "ak3", "b")}${K("Anomalous days", "ak4", "b")}</div><div class="g g21">${C("Demand forecast", "Last 60 days + next 30 days (kWh/day)", "xf", 330)}<div class="card"><h2>AI insights</h2><ul id="ii"></ul></div></div>${TB(["Anomalous day", "kWh", "vs average"], "an")}`);
LOAD[13] = async () => {
  const d = await get("/insights"), a = d.chart.actual, f = d.chart.forecast;
  mk("xf", "line", { labels: [...a.map((x) => x.label), ...f.map((x) => x.label)], datasets: [{ label: "Actual", data: [...a.map((x) => x.v), ...f.map(() => null)], borderColor: "#22d3a0", pointRadius: 0, tension: 0.2 }, { label: "Forecast", data: [...a.map((_, i) => (i === a.length - 1 ? a[i].v : null)), ...f.map((x) => x.v)], borderColor: "#fbbf24", borderDash: [6, 4], pointRadius: 0, tension: 0.2 }] });
  st("ak1", d.forecastKwh.toLocaleString() + " kWh"); st("ak2", fm(d.forecastCost)); st("ak3", (d.trendPerDay > 0 ? "▲ " : "▼ ") + Math.abs(d.trendPerDay).toFixed(2) + " kWh/day"); st("ak4", d.anomalyCount);
  $("ii").innerHTML = d.insights.map((x) => `<li>${esc(x)}</li>`).join("");
  $("an").innerHTML = d.anomalies.length ? d.anomalies.map((x) => `<tr><td>${x.ds}</td><td>${x.kwh.toFixed(1)}</td><td>${x.vsAvgPct}%</td></tr>`).join("") : "<tr><td colspan=3>No anomalies found</td></tr>";
};

/* ================= 14 Reports & print ================= */
sec(14, `<div class="card"><div class="tb noprint"><select id="rp" style="width:200px"><option value="all">All data</option></select><button class="p" id="rpr" style="margin:0">🖨 Print report</button><button class="gh" id="rcp">Copy CSV</button></div><h2>AI Energy Brain — Energy Report</h2><h3 id="rd"></h3><div class="tw"><table><tbody id="rb"></tbody></table></div><h3 style="margin-top:16px">Insights</h3><ul id="ri"></ul><textarea id="rcsv" style="display:none;width:100%;height:120px;margin-top:12px;background:#0e1527;color:#e6ebf8"></textarea></div>`);
let CSV = "";
const loadReport = async () => {
  const d = await get("/report?period=" + encodeURIComponent($("rp").value));
  const keep = $("rp").value; fillSelect($("rp"), ["all", ...d.months], keep); $("rp").options[0].textContent = "All data";
  st("rd", "Generated " + new Date(d.generatedAt).toLocaleString());
  $("rb").innerHTML = d.rows.map((r) => `<tr><td>${esc(r[0])}</td><td><b>${esc(r[1])}</b></td></tr>`).join("");
  $("ri").innerHTML = d.insights.map((x) => `<li>${esc(x)}</li>`).join(""); CSV = d.csv;
};
LOAD[14] = loadReport; $("rp").onchange = safe(loadReport);
$("rpr").onclick = () => { try { window.print(); } catch { toast("Printing is blocked here. Use Ctrl+P."); } };
$("rcp").onclick = () => { const t = $("rcsv"); t.style.display = "block"; t.value = CSV; t.select();
  (navigator.clipboard ? navigator.clipboard.writeText(CSV) : Promise.reject()).then(() => toast("CSV copied"), () => { try { document.execCommand("copy"); toast("CSV copied"); } catch { toast("Select and copy the text below"); } }); };

/* ================= 16 Settings ================= */
sec(16, `<div class="g g2"><div class="card"><h2>Settings</h2><h3>Saved on the backend and applied across the whole app</h3>${L("gr", "Electricity rate (₹ per unit)", 7, 'step="0.1"')}${L("ga", "Floor area (m²)", 500)}<button class="p" id="gs">Save settings</button></div><div class="card"><h2>Data</h2><h3>Manage saved readings</h3><button class="gh" id="gc">Clear all saved readings</button> <button class="gh" id="gd">Restore all defaults</button><h3 style="margin-top:18px">Backend status</h3><ul id="gh"></ul></div></div>`);
LOAD[16] = async () => {
  const [s, h] = await Promise.all([get("/settings"), get("/health")]);
  $("gr").value = s.rate; $("ga").value = s.area; state.rate = s.rate;
  $("gh").innerHTML = `<li>API: <b>${esc(h.status)}</b></li><li>Database: <b>${esc(h.database)}</b></li><li>Payments: <b>${esc(h.paymentMode)}</b></li>`;
};
$("gs").onclick = safe(async () => { const s = await put("/settings", { rate: nv("gr"), area: nv("ga") }); state.rate = s.rate; toast("Settings saved. Rate applied everywhere."); });
$("gc").onclick = safe(async () => { if (!confirm("Delete ALL saved readings?")) return; await del("/readings"); toast("Saved readings cleared"); });
$("gd").onclick = safe(async () => { await post("/settings/reset"); await post("/readings/reset-demo"); await LOAD[16](); toast("Defaults restored"); });
