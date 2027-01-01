import { useEffect, useMemo, useState } from "react";
import { Chart as C, CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend, Filler } from "chart.js";
import { Bar, Line, Doughnut, Scatter } from "react-chartjs-2";

C.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend, Filler);
C.defaults.color = "#8b97b8";
C.defaults.borderColor = "#25304f";
C.defaults.font.family = "Inter, system-ui, sans-serif";

const API = "http://localhost:5000/api";
const RATE = 7;
const PAL = ["#22d3a0", "#6c8cff", "#fbbf24", "#f472b6", "#38bdf8", "#a78bfa", "#fb923c", "#f87171", "#34d399", "#94a3b8"];
const TABS = ["Overview", "Add Reading", "AI Prediction", "Dataset Analytics", "IoT Monitor", "Readings"];
const opts = (extra = {}) => ({ responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10 } } }, ...extra });

function parseCsv(t) {
  const [h, ...r] = t.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const k = h.split(",");
  return r.map(l => { const v = l.split(","); const o = {}; k.forEach((x, i) => (o[x] = isNaN(v[i]) || v[i] === "" ? v[i] : Number(v[i]))); return o; });
}
const sumBy = (rows, key, val = "energyKwh") => {
  const m = {}; rows.forEach(r => (m[r[key]] = (m[r[key]] || 0) + Number(r[val] || 0))); return m;
};
const Card = ({ title, sub, children, cls = "" }) => (
  <article className={`card ${cls}`}>{title && <h2>{title}</h2>}{sub && <h3>{sub}</h3>}{children}</article>
);
const Kpi = ({ label, value, cls = "" }) => (<article className={`card kpi ${cls}`}><small>{label}</small><h2>{value}</h2></article>);

export default function App() {
  const [tab, setTab] = useState(0);
  const [summary, setSummary] = useState({});
  const [rows, setRows] = useState([]);
  const [tips, setTips] = useState([]);
  const [online, setOnline] = useState(false);
  const [msg, setMsg] = useState("");
  const [data, setData] = useState([]);
  const [f, setF] = useState({ appliance: "Fan", watts: 75, hoursPerDay: 8, days: 1 });
  const [pi, setPi] = useState({ watts: 100, hoursPerDay: 5, days: 30 });
  const [pred, setPred] = useState(null);
  const [predLoading, setPredLoading] = useState(false);
  const [predErr, setPredErr] = useState("");
  const [filter, setFilter] = useState({ q: "", src: "all" });

  async function load() {
    try {
      const [s, r, t] = await Promise.all(["summary", "readings", "recommendations"].map(x => fetch(`${API}/${x}`)));
      if (!s.ok || !r.ok || !t.ok) throw Error();
      setSummary(await s.json()); setRows(await r.json()); setTips((await t.json()).suggestions); setMsg(""); setOnline(true);
    } catch { setOnline(false); setMsg("Cannot reach API. Start MongoDB and the backend (port 5000) first. Dataset analytics still work offline."); }
  }
  useEffect(() => { load(); fetch("/dataset.csv").then(r => r.text()).then(t => setData(parseCsv(t))).catch(() => {}); }, []);

  async function save(e) {
    e.preventDefault();
    try {
      const r = await fetch(`${API}/readings/manual`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const d = await r.json();
      setMsg(r.ok ? `Saved ${d.reading.energyKwh} kWh.` : d.message);
      if (r.ok) load();
    } catch { setMsg("Unable to save reading. Check backend connection."); }
  }

  async function predict(e) {
    e.preventDefault(); setPredLoading(true); setPred(null); setPredErr("");
    try {
      const r = await fetch(`${API}/predict`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ watts: +pi.watts, hoursPerDay: +pi.hoursPerDay, days: +pi.days }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Prediction failed");
      setPred(d);
    } catch (er) { setPredErr(er.message === "Failed to fetch" ? "Cannot reach API. Start the backend first." : er.message); }
    finally { setPredLoading(false); }
  }

  // live data analytics
  const live = useMemo(() => {
    const byApp = sumBy(rows.map(r => ({ ...r, a: r.appliance || r.deviceId })), "a");
    const chrono = [...rows].reverse();
    let acc = 0;
    return {
      byApp,
      cum: chrono.map(r => (acc += r.energyKwh)),
      labels: chrono.map(r => new Date(r.createdAt).toLocaleDateString()),
      iot: chrono.filter(r => r.source === "iot")
    };
  }, [rows]);

  // dataset analytics
  const ds = useMemo(() => {
    if (!data.length) return null;
    const byApp = sumBy(data, "appliance");
    const apps = Object.entries(byApp).sort((a, b) => b[1] - a[1]);
    const bySrc = sumBy(data, "source");
    const month = {}; data.forEach(r => { const k = String(r.createdAt).slice(0, 7); month[k] = (month[k] || 0) + r.energyKwh; });
    const months = Object.keys(month).sort();
    const avgW = {}, cnt = {};
    data.forEach(r => { avgW[r.appliance] = (avgW[r.appliance] || 0) + r.watts; cnt[r.appliance] = (cnt[r.appliance] || 0) + 1; });
    const total = data.reduce((s, r) => s + r.energyKwh, 0);
    return { apps, bySrc, months, month, avgW, cnt, total, n: data.length, sample: data.filter((_, i) => i % 6 === 0).map(r => ({ x: r.watts, y: r.energyKwh })) };
  }, [data]);

  const filtered = rows.filter(r => (filter.src === "all" || r.source === filter.src) && (r.appliance || r.deviceId || "").toLowerCase().includes(filter.q.toLowerCase()));
  const num = v => Number(v || 0).toFixed(3);
  const formula = (+pi.watts * +pi.hoursPerDay * +pi.days) / 1000;

  return (
    <main>
      <header>
        <div><small>SMART BUILDING MANAGEMENT</small><h1>⚡ AI Energy Brain</h1><p>Monitor energy, costs and smart insights.</p></div>
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <span className="status"><span className={`dot ${online ? "on" : ""}`} />{online ? "API connected" : "API offline"}</span>
          <button className="ghost" onClick={load}>↻ Refresh</button>
        </div>
      </header>

      <nav className="tabs">{TABS.map((t, i) => <button key={t} className={tab === i ? "active" : ""} onClick={() => setTab(i)}>{t}</button>)}</nav>
      {msg && <p className={`notice ${/Cannot|Unable|Enter/.test(msg) ? "" : ""}`}>{msg}</p>}

      {tab === 0 && <>
        <section className="grid g4">
          <Kpi label="Total recorded energy" value={`${num(summary.totalKwh)} kWh`} />
          <Kpi cls="w" label="Estimated electricity cost" value={`₹${summary.estimatedCost || 0}`} />
          <Kpi cls="b" label="Manual usage" value={`${num(summary.manualKwh)} kWh`} />
          <Kpi cls="b" label="IoT usage" value={`${num(summary.iotKwh)} kWh`} />
        </section>
        <section className="grid g21">
          <Card title="Cumulative energy" sub="Running total of recorded readings">
            <div className="chart"><Line options={opts()} data={{ labels: live.labels, datasets: [{ label: "kWh", data: live.cum, borderColor: "#22d3a0", backgroundColor: "rgba(34,211,160,.15)", fill: true, tension: .35, pointRadius: 2 }] }} /></div>
          </Card>
          <Card title="Source split" sub="Manual vs IoT">
            <div className="chart"><Doughnut options={opts()} data={{ labels: ["Manual", "IoT"], datasets: [{ data: [summary.manualKwh || 0, summary.iotKwh || 0], backgroundColor: ["#22d3a0", "#6c8cff"], borderWidth: 0 }] }} /></div>
          </Card>
        </section>
        <section className="grid g2">
          <Card title="Energy by appliance" sub="From your saved readings">
            <div className="chart"><Bar options={opts({ plugins: { legend: { display: false } } })} data={{ labels: Object.keys(live.byApp), datasets: [{ data: Object.values(live.byApp), backgroundColor: PAL, borderRadius: 6 }] }} /></div>
          </Card>
          <Card title="Energy recommendations">
            <ul>{tips.length ? tips.map((x, i) => <li key={i}>{x}</li>) : <li>No recommendations yet. Connect the API.</li>}</ul>
            <p className="muted">Starter recommendations use rules. Train the model on more data for better predictions.</p>
          </Card>
        </section>
      </>}

      {tab === 1 && <section className="grid g2">
        <Card title="Manual appliance entry" sub="kWh = watts × hours × days ÷ 1000">
          <form onSubmit={save}>
            <label>Appliance<input value={f.appliance} onChange={e => setF({ ...f, appliance: e.target.value })} required /></label>
            <label>Power (watts)<input type="number" min="0.1" value={f.watts} onChange={e => setF({ ...f, watts: e.target.value })} required /></label>
            <label>Hours per day<input type="number" step="0.1" min="0.1" max="24" value={f.hoursPerDay} onChange={e => setF({ ...f, hoursPerDay: e.target.value })} required /></label>
            <label>Number of days<input type="number" min="1" value={f.days} onChange={e => setF({ ...f, days: e.target.value })} required /></label>
            <button type="submit">Save reading</button>
          </form>
        </Card>
        <Card title="Live preview" sub="Calculated before saving">
          <div className="result"><small className="muted">Estimated energy</small><div className="big">{((f.watts * f.hoursPerDay * f.days) / 1000 || 0).toFixed(3)} kWh</div>
            <p>Estimated cost: ₹{(((f.watts * f.hoursPerDay * f.days) / 1000 || 0) * RATE).toFixed(2)}</p></div>
          <div className="chart" style={{ height: 200, marginTop: 16 }}>
            <Bar options={opts({ plugins: { legend: { display: false } } })} data={{ labels: ["Per day", "Total"], datasets: [{ data: [(f.watts * f.hoursPerDay) / 1000 || 0, (f.watts * f.hoursPerDay * f.days) / 1000 || 0], backgroundColor: ["#6c8cff", "#22d3a0"], borderRadius: 6 }] }} />
          </div>
        </Card>
      </section>}

      {tab === 2 && <>
        <section className="grid g2">
          <Card title="🤖 AI Energy Consumption Prediction" sub="Random Forest model (ai-model/energy_model.pkl)">
            <form onSubmit={predict}>
              <label>Appliance power (watts)<input type="number" min="0.1" value={pi.watts} onChange={e => setPi({ ...pi, watts: e.target.value })} required /></label>
              <label>Usage hours per day<input type="number" min="0.1" max="24" step="0.1" value={pi.hoursPerDay} onChange={e => setPi({ ...pi, hoursPerDay: e.target.value })} required /></label>
              <label>Number of days<input type="number" min="1" value={pi.days} onChange={e => setPi({ ...pi, days: e.target.value })} required /></label>
              <button disabled={predLoading}>{predLoading ? "Predicting..." : "Predict Energy Usage"}</button>
            </form>
            {predErr && <p className="notice err" style={{ marginTop: 14 }}>{predErr}</p>}
          </Card>
          <Card title="Prediction result">
            {pred ? <>
              <div className="result"><small className="muted">Predicted consumption</small>
                <div className="big">{Number(pred.predictedEnergyKwh).toFixed(3)} kWh</div>
                <p>Estimated cost: ₹{(pred.predictedEnergyKwh * RATE).toFixed(2)}</p>
                <small className="muted">Estimate from the trained model, not a measured reading.</small></div>
              <div className="chart" style={{ height: 210, marginTop: 16 }}>
                <Bar options={opts()} data={{ labels: ["AI model", "Formula"], datasets: [{ label: "kWh", data: [pred.predictedEnergyKwh, formula], backgroundColor: ["#22d3a0", "#6c8cff"], borderRadius: 6 }] }} />
              </div>
            </> : <p className="muted">Run a prediction to see the result and the comparison against the exact formula.</p>}
          </Card>
        </section>
      </>}

      {tab === 3 && (ds ? <>
        <section className="grid g4">
          <Kpi label="Training records" value={ds.n} />
          <Kpi cls="b" label="Total dataset energy" value={`${ds.total.toFixed(1)} kWh`} />
          <Kpi cls="w" label="Appliance types" value={ds.apps.length} />
          <Kpi label="Avg per record" value={`${(ds.total / ds.n).toFixed(2)} kWh`} />
        </section>
        <section className="grid g2">
          <Card title="Energy by appliance" sub="Total kWh across the dataset"><div className="chart"><Bar options={opts({ indexAxis: "y", plugins: { legend: { display: false } } })} data={{ labels: ds.apps.map(a => a[0]), datasets: [{ data: ds.apps.map(a => +a[1].toFixed(1)), backgroundColor: PAL, borderRadius: 5 }] }} /></div></Card>
          <Card title="Monthly trend" sub="kWh per month"><div className="chart"><Line options={opts({ plugins: { legend: { display: false } } })} data={{ labels: ds.months, datasets: [{ data: ds.months.map(m => +ds.month[m].toFixed(1)), borderColor: "#6c8cff", backgroundColor: "rgba(108,140,255,.15)", fill: true, tension: .3 }] }} /></div></Card>
        </section>
        <section className="grid g3">
          <Card title="Manual vs IoT"><div className="chart"><Doughnut options={opts()} data={{ labels: Object.keys(ds.bySrc), datasets: [{ data: Object.values(ds.bySrc).map(v => +v.toFixed(1)), backgroundColor: ["#6c8cff", "#22d3a0"], borderWidth: 0 }] }} /></div></Card>
          <Card title="Average wattage" sub="Per appliance"><div className="chart"><Bar options={opts({ plugins: { legend: { display: false } } })} data={{ labels: ds.apps.map(a => a[0]), datasets: [{ data: ds.apps.map(a => +(ds.avgW[a[0]] / ds.cnt[a[0]]).toFixed(0)), backgroundColor: "#fbbf24", borderRadius: 5 }] }} /></div></Card>
          <Card title="Watts vs energy" sub="Sampled records"><div className="chart"><Scatter options={opts({ plugins: { legend: { display: false } }, scales: { x: { title: { display: true, text: "Watts" } }, y: { title: { display: true, text: "kWh" } } } })} data={{ datasets: [{ data: ds.sample, backgroundColor: "rgba(34,211,160,.6)", pointRadius: 3 }] }} /></div></Card>
        </section>
      </> : <Card><p className="muted">Loading dataset…</p></Card>)}

      {tab === 4 && <>
        <section className="grid g21">
          <Card title="Live IoT power" sub={`${live.iot.length} IoT readings from ESP32 + PZEM-004T`}>
            <div className="chart tall"><Line options={opts()} data={{ labels: live.iot.map(r => new Date(r.createdAt).toLocaleTimeString()), datasets: [{ label: "Power (W)", data: live.iot.map(r => r.power || r.watts), borderColor: "#22d3a0", tension: .3, pointRadius: 2 }, { label: "Voltage (V)", data: live.iot.map(r => r.voltage), borderColor: "#fbbf24", tension: .3, pointRadius: 2, hidden: true }] }} /></div>
          </Card>
          <Card title="Latest device reading">
            {live.iot.length ? (() => { const r = live.iot[live.iot.length - 1]; return <ul><li>Device: <b>{r.deviceId}</b></li><li>Voltage: <b>{r.voltage} V</b></li><li>Current: <b>{r.current} A</b></li><li>Power: <b>{r.power} W</b></li><li>Energy: <b>{r.energyKwh} kWh</b></li></ul>; })() : <p className="muted">No IoT readings yet.</p>}
          </Card>
        </section>
        <Card title="Connect your ESP32" sub="POST readings to the backend with your API key">
          <pre>{`POST ${API}/readings/iot
x-api-key: <IOT_API_KEY>

{"deviceId":"esp32-01","voltage":230.1,"current":0.412,"power":76.3,"energyKwh":1.254}`}</pre>
          <p className="muted">Mains wiring is hazardous. Use a correctly rated enclosed isolated meter and a qualified electrician.</p>
        </Card>
      </>}

      {tab === 5 && <Card title="All readings" sub={`${filtered.length} of ${rows.length} shown`}>
        <div className="toolbar">
          <input placeholder="Search appliance / device…" value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })} />
          <select style={{ width: 160 }} value={filter.src} onChange={e => setFilter({ ...filter, src: e.target.value })}><option value="all">All sources</option><option value="manual">Manual</option><option value="iot">IoT</option></select>
        </div>
        <div className="tablewrap"><table><thead><tr><th>Source</th><th>Appliance / device</th><th>Watts</th><th>Energy</th><th>Date</th></tr></thead>
          <tbody>{filtered.map(x => <tr key={x._id}><td><span className={`pill ${x.source}`}>{x.source}</span></td><td>{x.appliance || x.deviceId}</td><td>{x.watts}</td><td>{x.energyKwh} kWh</td><td>{new Date(x.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div>
      </Card>}

      <footer>AI Energy Brain · College Mini Project</footer>
    </main>
  );
}
