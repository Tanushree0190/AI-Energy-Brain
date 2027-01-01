// Tab 17 – ML Forecast: real forecasting models trained in ai-model/src, served by backend/routes/ml.js.
import { get, post, del } from "./api.js";
import { $, esc, mk, NL, toast, safe, st, sec, K, C, TB, LOAD } from "./ui.js";

let STAT = null, REP = null, LAST = null, POLL = null;
const tl = (k) => { const [f, h] = k.split("_h"); return `${f === "hourly" ? "Hourly" : "Daily"} +${h}${f === "hourly" ? " h" : " d"}`; };
const badge = (real, label) => `<span class="pill" style="background:${real ? "#0f3b31" : "#3a2f12"};color:${real ? "#22d3a0" : "#fbbf24"}">${esc(label)}</span>`;
const f4 = (n) => (n == null ? "—" : Number(n).toFixed(Math.abs(n) < 1 ? 4 : 2));

sec(17, `<div class="card" id="ml_banner" style="margin-bottom:16px"></div>
<div class="g g4">${K("Domains trained", "ml_k1")}${K("Models saved", "ml_k2", "b")}${K("Best test R²", "ml_k3")}${K("Avg gain vs naive baseline", "ml_k4", "w")}</div>
<div class="card" style="margin-bottom:16px"><div class="tb"><label style="margin:0;flex:1">Domain<select id="ml_dom"></select></label><label style="margin:0;flex:1">Forecast task<select id="ml_task"></select></label><button class="p" id="ml_go" style="align-self:end;margin:0">Forecast now</button><button class="gh" id="ml_train" style="align-self:end">Retrain models</button></div><div id="ml_res"></div></div>
<div class="g g2">${C("Model comparison", "Cross-validation error vs error on the unseen test period (lower is better)", "ml_c1")}${C("Accuracy by horizon", "Best model vs naive baseline (mean absolute error)", "ml_c2")}</div>
<div class="g g2">${C("Actual vs predicted", "Held-out test period (never used for training)", "ml_c3")}${C("Forecast", "Last 48 h of data + predicted points", "ml_c4")}</div>
<div class="g g2"><div class="card"><h2>Energy optimisation</h2><h3>Avoidable consumption found in the selected domain's data</h3><ul id="ml_opt"></ul></div>
<div class="card"><h2>Use your own data</h2><h3>CSV with a header like <code>timestamp,kwh</code> (hourly, at least 3 weeks). Saved on the server; press “Retrain models” afterwards.</h3>
<div class="tb"><select id="ml_udom" style="width:170px"></select><input type="file" id="ml_file" accept=".csv,.txt"></div><textarea id="ml_csv" placeholder="timestamp,kwh&#10;2026-01-01 00:00,1.23&#10;…" style="width:100%;height:110px;background:#0e1527;color:#e6ebf8;border:1px solid var(--line);border-radius:8px;padding:10px"></textarea><button class="p" id="ml_up">Save dataset</button></div></div>
${TB(["When", "Domain", "Task", "Predicted kWh", "Baseline kWh", "Target time", "Data", ""], "ml_hist")}`);

const dom = () => $("ml_dom").value, task = () => $("ml_task").value;
const T = () => REP?.metrics?.domains?.[dom()]?.tasks?.[task()];

function banner() {
  const tr = STAT.training, running = tr?.state === "running";
  $("ml_banner").innerHTML = `<h2>Data and training status</h2><h3>${STAT.trained ? "Models trained " + new Date(STAT.generatedAt).toLocaleString() : "No trained models yet"}</h3>
  <div style="display:flex;gap:12px;flex-wrap:wrap">${STAT.domains.map((d) => `<div class="card" style="padding:12px 16px;background:var(--p2)"><b style="text-transform:capitalize">${d.domain}</b><br>${badge(d.isReal, d.label)}<br><span class="muted">${d.rows.toLocaleString()} hourly rows · ${d.days} days · ${d.tasks.length} models</span></div>`).join("")}</div>
  ${STAT.domains.some((d) => d.trained && !d.isReal) ? `<p class="notice" style="margin-top:12px">Some domains are trained on a <b>synthetic stand-in</b> because no real dataset file was found in <code>ai-model/data/raw/</code>. Their accuracy numbers say nothing about real buildings. Run <code>python ai-model/src/download_data.py</code> with internet (or save a real CSV there / upload one below) and press “Retrain models”.</p>` : ""}
  ${running ? `<p class="muted" style="margin-top:10px">⏳ Training in progress… step: <b>${esc(tr.step)}</b></p>` : tr?.state === "error" ? `<p class="notice err" style="margin-top:10px">Last training failed at “${esc(tr.step)}”. See ai-model/reports/status.json.</p>` : ""}`;
  $("ml_train").disabled = running;
}

function fillSelects() {
  const trained = STAT.domains.filter((d) => d.trained);
  const old = $("ml_dom").value;
  $("ml_dom").innerHTML = trained.map((d) => `<option value="${d.domain}">${d.domain[0].toUpperCase() + d.domain.slice(1)}</option>`).join("");
  if (trained.some((d) => d.domain === old)) $("ml_dom").value = old;
  fillTasks();
  $("ml_udom").innerHTML = STAT.domains.map((d) => `<option value="${d.domain}">${d.domain[0].toUpperCase() + d.domain.slice(1)}</option>`).join("");
}
function fillTasks() {
  const d = STAT.domains.find((x) => x.domain === dom()), old = $("ml_task").value;
  $("ml_task").innerHTML = (d?.tasks || []).map((k) => `<option value="${k}">${tl(k)}</option>`).join("");
  if (d?.tasks.includes(old)) $("ml_task").value = old; else if (d?.tasks.includes("hourly_h24")) $("ml_task").value = "hourly_h24";
}

function draw() {
  const D = REP?.metrics?.domains?.[dom()], t = T();
  const tasks = D ? Object.values(D.tasks) : [];
  st("ml_k1", Object.keys(REP?.metrics?.domains || {}).length + " / 3");
  st("ml_k2", Object.values(REP?.metrics?.domains || {}).reduce((s, x) => s + Object.keys(x.tasks).length, 0));
  const all = Object.values(REP?.metrics?.domains || {}).flatMap((x) => Object.values(x.tasks));
  st("ml_k3", all.length ? Math.max(...all.map((x) => x.models[x.best].test.r2)).toFixed(3) : "—");
  st("ml_k4", all.length ? (all.reduce((s, x) => s + x.improvement_vs_baseline_pct, 0) / all.length).toFixed(1) + "%" : "—");
  if (!t) return;
  const names = Object.keys(t.models);
  mk("ml_c1", "bar", { labels: names.map((n) => n + (n === t.best ? " ★" : "")), datasets: [{ label: "Cross-validation MAE", data: names.map((n) => t.models[n].cv_mae_mean), backgroundColor: "#6c8cff", borderRadius: 5 }, { label: "Test MAE", data: names.map((n) => t.models[n].test.mae), backgroundColor: "#22d3a0", borderRadius: 5 }, { label: "Naive baseline", data: names.map(() => t.baseline.mae), backgroundColor: "#475377", borderRadius: 5 }] });
  const same = tasks.filter((x) => x.freq === t.freq);
  mk("ml_c2", "bar", { labels: same.map((x) => "+" + x.horizon + (x.freq === "hourly" ? " h" : " d")), datasets: [{ label: "Best model", data: same.map((x) => x.models[x.best].test.mae), backgroundColor: "#22d3a0", borderRadius: 5 }, { label: "Naive baseline", data: same.map((x) => x.baseline.mae), backgroundColor: "#475377", borderRadius: 5 }] });
  const c = t.test_curve;
  mk("ml_c3", "line", { labels: c.ts.map((x) => x.slice(5, 16)), datasets: [{ label: "Actual", data: c.actual, borderColor: "#22d3a0", pointRadius: 0, tension: .2 }, { label: "Predicted", data: c.predicted, borderColor: "#fbbf24", pointRadius: 0, tension: .2 }, { label: "Naive baseline", data: c.baseline, borderColor: "#475377", borderDash: [4, 4], pointRadius: 0, tension: .2 }] });
  const o = REP.optimization?.domains?.[dom()];
  $("ml_opt").innerHTML = o ? `<li>Base load (10th percentile): <b>${o.baseload_kwh} kWh/h</b> · average ${o.mean_kwh_per_hour} kWh/h</li><li>Off-hours (22:00–06:00) use above base load: <b>${o.off_hours_excess_kwh_per_year.toLocaleString()} kWh/year</b></li><li>Halving it would save <b>${o.savings_if_halved_kwh_per_year.toLocaleString()} kWh</b> ≈ <b>₹${Math.round(o.savings_if_halved_cost_per_year).toLocaleString("en-IN")}</b> per year</li><li>Top-5% demand hours (~${o.peak_hours_per_year} h/year): shaving 10% of them saves <b>${o.peak_shave_10pct_kwh_per_year.toLocaleString()} kWh/year</b></li><li class="muted">Estimates from the stand-in/real series; ${REP.optimization.rate ? "price ₹" + REP.optimization.rate + "/kWh" : ""}</li>` : "<li>Run training to see optimisation findings.</li>";
  drawForecast();
}

function drawForecast() {
  if (!LAST || LAST.domain !== dom()) { mk("ml_c4", "line", { labels: [], datasets: [] }); $("ml_res").innerHTML = ""; return; }
  const r = LAST, rec = r.recent || [], labels = [...rec.map((x) => x.ts.slice(5, 16)), ...(r.curve?.length ? r.curve.map((x) => x.target_time.slice(5, 16)) : [r.target_time.slice(5, 16)])];
  const pts = r.curve?.length ? r.curve.map((x) => x.kwh) : [r.predicted_kwh];
  mk("ml_c4", "line", { labels, datasets: [{ label: "Recent data", data: [...rec.map((x) => x.kwh), ...pts.map(() => null)], borderColor: "#22d3a0", pointRadius: 0, tension: .2 }, { label: "Forecast", data: [...rec.map(() => null), ...pts], borderColor: "#fbbf24", backgroundColor: "#fbbf24", pointRadius: 5, showLine: true, borderDash: [5, 4] }] });
  const e = r.expected_error;
  $("ml_res").innerHTML = `<div class="res" style="margin-top:14px"><small class="muted">${esc(r.based_on)} · model ${esc(r.model)} · ${badge(r.is_real_data, r.data_label)}</small><div class="big">${f4(r.predicted_kwh)} kWh</div><div>for <b>${esc(r.target_time)}</b> (${esc(r.unit)}). Naive baseline says ${f4(r.baseline_kwh)} kWh.${e ? ` Typical error on unseen data: ±${f4(e.test_mae)} kWh (R² ${e.test_r2}).` : ""}</div></div>`;
}

$("ml_dom").onchange = () => { fillTasks(); LAST = null; draw(); };
$("ml_task").onchange = () => { LAST = null; draw(); };
$("ml_go").onclick = safe(async () => {
  const [freq, h] = task().split("_h");
  LAST = await post("/ml/forecast", { domain: dom(), freq, horizon: +h });
  toast("Forecast saved"); drawForecast(); await history();
});
async function history() {
  const rows = await get("/ml/forecasts");
  $("ml_hist").innerHTML = rows.map((x) => `<tr><td>${new Date(x.createdAt).toLocaleString()}</td><td>${esc(x.domain)}</td><td>${tl(x.freq + "_h" + x.horizon)}</td><td><b>${f4(x.predictedKwh)}</b></td><td>${f4(x.baselineKwh)}</td><td>${esc(x.targetTime)}</td><td>${esc(x.dataLabel || "")}</td><td><button class="gh" data-fd="${x.id}">Delete</button></td></tr>`).join("") || "<tr><td colspan=8>No forecasts yet. Press “Forecast now”.</td></tr>";
}
$("ml_hist").onclick = safe(async (e) => { const id = e.target.dataset.fd; if (id) { await del("/ml/forecasts/" + id); await history(); } });

$("ml_file").onchange = () => { const f = $("ml_file").files[0]; if (f) { const fr = new FileReader(); fr.onload = () => { $("ml_csv").value = fr.result; toast("File loaded - press Save dataset"); }; fr.readAsText(f); } };
$("ml_up").onclick = safe(async () => { const r = await post("/ml/dataset", { domain: $("ml_udom").value, csv: $("ml_csv").value }); toast(r.message); });
$("ml_train").onclick = safe(async () => {
  await post("/ml/train", { quick: false }); toast("Training started"); poll();
});
function poll() {
  clearInterval(POLL);
  POLL = setInterval(safe(async () => {
    STAT = await get("/ml/status"); banner();
    if (STAT.training?.state !== "running") { clearInterval(POLL); await LOAD[17](); toast(STAT.training?.state === "done" ? "Training finished" : "Training failed"); }
  }), 3000);
}

LOAD[17] = async () => {
  STAT = await get("/ml/status");
  try { REP = await get("/ml/report"); } catch { REP = null; }
  banner(); fillSelects(); draw(); await history();
  if (STAT.training?.state === "running") poll();
};
