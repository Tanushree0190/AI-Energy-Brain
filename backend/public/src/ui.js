// Small helpers shared by every tab.
import Chart from "chart.js/auto";

export const PAL = ["#22d3a0", "#6c8cff", "#fbbf24", "#f472b6", "#38bdf8", "#a78bfa", "#fb923c", "#f87171", "#34d399", "#94a3b8"];
Chart.defaults.color = "#8b97b8";
Chart.defaults.borderColor = "#25304f";

export const $ = (i) => document.getElementById(i);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const O = (x = {}) => ({ responsive: true, maintainAspectRatio: false, ...x });
export const NL = { plugins: { legend: { display: false } } };
const CH = {};
export function mk(id, type, data, opt) {
  if (CH[id]) CH[id].destroy();
  CH[id] = new Chart($(id), { type, data, options: O(opt) });
}
export function toast(m, bad = false) {
  const t = $("toast");
  t.textContent = m; t.style.display = "block"; t.style.borderColor = bad ? "#f87171" : "";
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = "none"), bad ? 4500 : 2400);
}
// Wrap an async handler so backend errors show as a toast instead of breaking the page.
export const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };
export const debounce = (fn, ms = 350) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export const state = { rate: 7 };
export const f3 = (n) => Number(n).toFixed(3);
export const fm = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
export const nv = (i) => +$(i).value;
export const st = (i, t) => ($(i).textContent = t);
export const wire = (ids, fn) => ids.forEach((i) => ($(i).oninput = fn));
export const HL = [...Array(24)].map((_, h) => h + ":00");
export const col = (t) => `hsl(${240 - 240 * Math.min(1, Math.max(0, t))},75%,50%)`;

export const sec = (i, h) => { const s = document.createElement("section"); s.className = "tab"; s.id = "t" + i; s.innerHTML = h; document.querySelector("footer").before(s); };
export const L = (id, l, v, a = "") => `<label>${l}<input id="${id}" type="number" value="${v}" ${a}></label>`;
export const K = (l, id, c = "") => `<div class="card k ${c}"><small>${l}</small><b id="${id}"></b></div>`;
export const C = (t, s, id, h = 280) => `<div class="card"><h2>${t}</h2><h3>${s}</h3><div class="ch" style="height:${h}px"><canvas id="${id}"></canvas></div></div>`;
export const TB = (h, id) => `<div class="card"><div class="tw"><table><thead><tr>${h.map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody id="${id}"></tbody></table></div></div>`;

// tab index -> loader function (filled in by each tab module)
export const LOAD = {};
export const go = (i) => document.querySelector(`nav button[data-i="${i}"]`)?.click();
