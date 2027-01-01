// Tab 15 – Pay Bills: online (UPI / card / net banking / wallet), pay in person (offline locations), payment history.
// All validation, order creation, confirmation and receipts happen on the backend (backend/services/payments.js).
import { get, post, api } from "./api.js";
import { $, esc, toast, safe, state, fm, sec, K, LOAD, go } from "./ui.js";

let META = null, BILLS = [], ORDER = null, PART = "online";
const METHOD_LABEL = { upi: "UPI", card: "Credit / debit card", netbanking: "Net banking", wallet: "Wallet" };
const isIndia = () => $("py_country").value === "India";

sec(15, `<div class="seg" id="py_seg"><button data-p="online" class="on">💳 Pay online</button><button data-p="offline">🏢 Pay in person</button><button data-p="history">🧾 History</button><button data-p="admin">🔐 Admin</button></div>
<div id="py_banner"></div>

<div id="py_online" class="g g2">
 <div class="card"><h2>Pay your electricity bill</h2><h3>Government electricity providers in India and abroad</h3>
  <label>Bill<select id="py_bill"></select></label>
  <div class="row3"><label>Country<select id="py_country"></select></label><label>State / region<input id="py_state" list="py_states" placeholder="e.g. Karnataka"><datalist id="py_states"></datalist></label><label>City<input id="py_city" placeholder="e.g. Mysuru"></label></div>
  <p style="margin:0 0 12px"><button class="gh" id="py_loc" type="button">📍 Use my location</button> <button class="gh" id="py_dev" type="button">📡 Use IoT device location</button> <span class="muted" id="py_locmsg"></span></p>
  <div class="row2"><label>Electricity provider<input id="py_prov" list="py_provs" placeholder="e.g. CESC Mysore"><datalist id="py_provs"></datalist></label><label>Consumer / account number<input id="py_no" placeholder="Printed on your bill"></label></div>
  <div class="row3"><label>Amount<input id="py_amt" type="number" min="1" step="0.01"></label><label>Currency<select id="py_cur"></select></label><label>Payment method<select id="py_method"></select></label></div>
  <label id="py_upi_l">Your UPI ID (optional)<input id="py_upi" placeholder="name@bank"></label>
  <div class="row3"><label>Your name<input id="py_name"></label><label>Email (receipt)<input id="py_email" type="email"></label><label>Mobile<input id="py_phone" type="tel"></label></div>
  <button class="p" id="py_go">Proceed to pay</button> <span class="muted" id="py_hint"></span></div>
 <div class="card" id="py_co"><h2>Checkout</h2><h3>Your payment details appear here</h3><p class="muted">Fill the form and press “Proceed to pay”.</p></div>
</div>

<div id="py_offline" style="display:none"><div class="card"><h2>Find places to pay in person</h2><h3>Enter your country, state and city. The AI looks up your electricity provider and nearby payment counters from live map data.</h3>
 <div class="row3"><label>Country<select id="lc_country"></select></label><label>State<input id="lc_state" list="py_states" placeholder="e.g. Karnataka"></label><label>City<input id="lc_city" placeholder="e.g. Mysuru"></label></div>
 <p style="margin:0 0 12px"><button class="gh" id="lc_loc" type="button">📍 Use my location</button> <button class="gh" id="lc_dev" type="button">📡 Use IoT device location</button> <span class="muted" id="lc_locmsg"></span></p>
 <button class="p" id="lc_go">Find payment locations</button></div><div id="lc_out"></div></div>

<div id="py_history" style="display:none"><div class="g g4">${K("Payments made", "ph1")}${K("Total paid (INR)", "ph2", "w")}${K("Awaiting verification", "ph3", "b")}${K("Failed", "ph4", "b")}</div>
 <div class="card"><h2>Payment history</h2><div class="tw"><table><thead><tr><th>Date</th><th>Provider</th><th>Consumer</th><th>Amount</th><th>Method</th><th>Status</th><th></th></tr></thead><tbody id="ph_tb"></tbody></table></div></div></div>

<div id="py_admin" style="display:none"><div class="card"><h2>Admin: verify UPI payments</h2><h3>Customers who paid in their own UPI app and submitted a UTR appear here. Match the UTR with your bank statement, then approve or reject.</h3>
 <div id="ad_msg"></div>
 <div class="tb"><label style="flex:1;margin:0">Admin key<input id="ad_key" type="password" autocomplete="off" placeholder="ADMIN_KEY from backend/.env"></label><label style="margin:0">Show<select id="ad_f"><option value="submitted">Awaiting verification</option><option value="">All payments</option></select></label><button class="p" id="ad_go" style="align-self:end;margin:0">Load</button></div>
 <div class="tw"><table><thead><tr><th>Date</th><th>Provider</th><th>Consumer</th><th>Amount</th><th>UTR</th><th>Status</th><th></th></tr></thead><tbody id="ad_tb"></tbody></table></div></div></div>
<div id="py_rc"></div>`);

const opts = (a, sel) => a.map((x) => `<option ${x === sel ? "selected" : ""}>${esc(x)}</option>`).join("");

function setBanner() {
  $("py_banner").innerHTML = META.demo
    ? `<div class="banner warn">${esc(META.notice)}</div>`
    : `<div class="banner ok">${esc(META.notice)}</div>`;
}

function syncCountry() {
  const ind = isIndia(), c = $("py_country").value;
  $("py_cur").innerHTML = opts(META.currencies, META.countryCurrency[c] || "USD");
  $("py_method").innerHTML = (ind ? META.methods : ["card"]).map((m) => `<option value="${m}">${METHOD_LABEL[m]}</option>`).join("");
  $("py_states").innerHTML = ind ? META.states.map((s) => `<option value="${esc(s)}">`).join("") : "";
  syncMethod();
}
function syncMethod() {
  const upi = $("py_method").value === "upi";
  $("py_upi_l").style.display = upi ? "block" : "none";
  $("py_hint").textContent = upi ? `UPI limit ₹${META.maxUpiInr.toLocaleString("en-IN")} per payment.` : "";
}
function syncBill() {
  const b = BILLS.find((x) => x.id === $("py_bill").value), manual = !b;
  ["py_no", "py_amt"].forEach((i) => ($(i).readOnly = !manual));
  if (b) { $("py_no").value = b.consumerNo; $("py_amt").value = b.total.toFixed(2); if (b.provider && !$("py_prov").value) $("py_prov").value = b.provider; if (b.state && !$("py_state").value) $("py_state").value = b.state; $("py_country").value = "India"; syncCountry(); }
}
const loadProviders = safe(async () => {
  if (!isIndia() || !$("py_state").value) { $("py_provs").innerHTML = ""; return; }
  const d = await get(`/payments/discoms?country=India&state=${encodeURIComponent($("py_state").value)}&city=${encodeURIComponent($("py_city").value)}`);
  $("py_provs").innerHTML = d.list.map((x) => `<option value="${esc(x)}">`).join("");
  if (d.exact.length && !$("py_prov").value) $("py_prov").value = d.exact[0];
});

function render(o) {
  ORDER = o;
  const upi = o.upi;
  $("py_co").innerHTML = `<h2>Checkout</h2><h3>Order ${esc(o.orderId)} · <span class="pill ${o.status}">${o.status}</span></h3>
   <table><tbody><tr><td>Provider</td><td><b>${esc(o.provider)}</b></td></tr><tr><td>Consumer no.</td><td>${esc(o.consumerNo)}</td></tr><tr><td>Location</td><td>${esc([o.city, o.state, o.country].filter(Boolean).join(", "))}</td></tr><tr><td>Method</td><td>${esc(METHOD_LABEL[o.method])}</td></tr><tr><td>Amount</td><td><b style="font-size:20px">${esc(o.currency)} ${o.amount.toFixed(2)}</b></td></tr></tbody></table>
   ${o.status === "created" || o.status === "pending" ? `
   ${upi ? `<div class="row2" style="margin-top:14px"><div>${upi.qr ? `<div class="qr"><img src="${esc(upi.qr)}" alt="UPI QR" width="200" height="200"></div><p class="muted">Scan with any UPI app</p>` : `<p class="muted">QR needs the <code>qrcode</code> package: run <code>npm install</code> in backend.</p>`}</div>
     <div><a class="gh" style="display:inline-block;text-decoration:none;padding:10px 14px;border:1px solid var(--line);border-radius:9px;color:var(--text)" href="${esc(upi.link)}">Open UPI app (phone)</a>
     <p class="muted">Payee: ${esc(upi.payeeVpa)}</p>${upi.isDemoPayee ? `<div class="banner warn">The payee UPI ID is a placeholder. Set <code>UPI_PAYEE_VPA</code> or use a payment gateway to reach a real account.</div>` : ""}</div></div>` : ""}
   <div style="margin-top:14px">${o.mode === "demo"
      ? `<button class="p" id="py_ok">Pay now (demo)</button> <button class="gh" id="py_fail">Simulate failure</button><p class="muted">Demo mode: this simulates the bank response; no money moves.</p>`
      : o.mode === "razorpay" ? `<button class="p" id="py_rzp">Pay securely</button>`
      : `<p class="muted">Pay in your UPI app (scan the QR or open the link), then enter the UTR below.</p>`}</div>
   ${upi && !upi.isDemoPayee ? `<hr style="border-color:var(--line);margin:16px 0"><label>Paid in your UPI app? Enter the 12-digit UTR / reference<input id="py_utr" maxlength="12" placeholder="123456789012"></label><button class="gh" id="py_utr_go">Submit UTR</button><p class="muted">It is marked “submitted” until the provider verifies it.</p>` : ""}` : ""}
   ${o.status === "submitted" ? `<div class="banner warn" style="margin-top:12px">UTR ${esc(o.utr)} submitted. Awaiting verification.</div>` : ""}
   ${o.status === "failed" ? `<div class="banner bad" style="margin-top:12px">Payment failed: ${esc(o.failureReason || "unknown reason")}. You can try again.</div>` : ""}`;
  if ($("py_ok")) $("py_ok").onclick = safe(async () => done(await post(`/payments/${o.orderId}/confirm-demo`, {})));
  if ($("py_fail")) $("py_fail").onclick = safe(async () => done(await post(`/payments/${o.orderId}/confirm-demo`, { outcome: "failed" })));
  if ($("py_rzp")) $("py_rzp").onclick = safe(() => rzp(o));
  if ($("py_utr_go")) $("py_utr_go").onclick = safe(async () => render(await post(`/payments/${o.orderId}/utr`, { utr: $("py_utr").value })));
}

async function done(p) {
  render(p);
  if (p.status === "success") {
    toast("Payment successful");
    const r = await get(`/payments/${p.orderId}/receipt`);
    $("py_rc").innerHTML = `<div class="card" style="margin-top:16px"><div class="receipt"><h2>⚡ Payment receipt</h2><h3>${esc(r.note)}</h3><table><tbody>${[
      ["Receipt no.", r.receiptNo], ["Paid on", new Date(r.paidAt).toLocaleString()], ["Transaction ID", r.transactionId], ["Provider", r.provider],
      ["Consumer no.", r.consumerNo], ["Location", [r.city, r.state, r.country].filter(Boolean).join(", ")], ["Method", METHOD_LABEL[r.method]], ["Amount paid", `${r.currency} ${r.amount.toFixed(2)}`], ["Paid by", r.payerName || "—"]]
      .map((x) => `<tr><td>${x[0]}</td><td><b>${esc(x[1])}</b></td></tr>`).join("")}</tbody></table></div>
      <button class="p pay-hide" id="py_print" style="margin-top:12px">🖨 Print receipt</button></div>`;
    $("py_print").onclick = () => { document.body.classList.add("only-receipt"); window.onafterprint = () => document.body.classList.remove("only-receipt"); window.print(); };
    await refreshBills();
  } else if (p.status === "failed") toast("Payment failed", true);
}

function loadRzp() {
  return new Promise((res, rej) => {
    if (window.Razorpay) return res();
    const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = res; s.onerror = () => rej(new Error("Could not load Razorpay checkout")); document.head.appendChild(s);
  });
}
async function rzp(o) {
  await loadRzp();
  const r = new window.Razorpay({
    key: o.gateway.keyId, order_id: o.gateway.orderId, amount: Math.round(o.amount * 100), currency: o.currency, name: "AI Energy Brain", description: `Electricity bill ${o.consumerNo}`,
    prefill: { name: o.payerName, email: o.payerEmail, contact: o.payerPhone },
    handler: safe(async (resp) => done(await post(`/payments/${o.orderId}/confirm-razorpay`, resp))),
  });
  r.on("payment.failed", (e) => toast(e.error?.description || "Payment failed", true));
  r.open();
}

async function refreshBills() {
  BILLS = (await get("/bills/meter")).filter((b) => b.status === "unpaid");
  const keep = $("py_bill").value;
  $("py_bill").innerHTML = `<option value="">— Enter details manually —</option>` + BILLS.map((b) => `<option value="${esc(b.id)}">${esc(b.consumerNo)} · ₹${b.total.toFixed(2)} · due ${b.dueDate}</option>`).join("");
  if (BILLS.some((b) => b.id === keep)) $("py_bill").value = keep;
}

$("py_go").onclick = safe(async () => {
  const billId = $("py_bill").value || undefined;
  const o = await post("/payments/orders", {
    billId, country: $("py_country").value, state: $("py_state").value, city: $("py_city").value, provider: $("py_prov").value, consumerNo: $("py_no").value,
    amount: +$("py_amt").value, currency: $("py_cur").value, method: $("py_method").value, upiId: $("py_upi").value, payerName: $("py_name").value, payerEmail: $("py_email").value, payerPhone: $("py_phone").value,
  });
  render(o); $("py_rc").innerHTML = "";
});
$("py_country").onchange = syncCountry; $("py_method").onchange = syncMethod; $("py_bill").onchange = syncBill;
$("py_state").onchange = loadProviders; $("py_city").onchange = loadProviders;

/* ---------- offline: pay in person ---------- */
const CAT = { electricity_office: "Electricity office", post_office: "Post office", bank: "Bank", other: "Other" };
$("lc_go").onclick = safe(async () => {
  $("lc_out").innerHTML = `<div class="card" style="margin-top:16px"><p class="muted">Searching map data…</p></div>`;
  const q = new URLSearchParams({ country: $("lc_country").value, state: $("lc_state").value, city: $("lc_city").value });
  let d;
  try { d = await get("/locations/pay-offline?" + q); } catch (e) { $("lc_out").innerHTML = `<div class="banner bad" style="margin-top:16px">${esc(e.message)}</div>`; return; }
  const dis = d.discoms.exact.length ? `Likely provider: <b>${d.discoms.exact.map(esc).join(", ")}</b>` : d.discoms.list.length ? `Providers in ${esc(d.discoms.state)}: ${d.discoms.list.map(esc).join(", ")}` : esc(d.discoms.note || "");
  $("lc_out").innerHTML = `<div class="card" style="margin-top:16px"><h2>${esc([d.query.city, d.query.state, d.query.country].filter(Boolean).join(", "))}</h2><h3>${dis}</h3>
    <div class="banner ok">${esc(d.guidance)} <span class="muted">(${d.guidanceBy === "claude" ? "written by Claude AI from the data below" : "rule-based summary"})</span></div>
    ${d.warnings.map((w) => `<div class="banner warn">${esc(w)}</div>`).join("")}
    ${d.places.length ? d.places.map((p) => `<div class="place"><span class="pill ${esc(p.category)}">${CAT[p.category] || "Other"}</span> <b>${esc(p.name)}</b>
      <div class="muted" style="margin:6px 0">${esc(p.address || "Address not in map data")}${p.phone ? " · " + esc(p.phone) : ""}${p.openingHours ? " · " + esc(p.openingHours) : ""} · ${p.distanceKm} km from centre</div>
      <a href="${esc(p.googleMapsUrl)}" target="_blank" rel="noopener">Google Maps</a><a href="${esc(p.mapUrl)}" target="_blank" rel="noopener">OpenStreetMap</a></div>`).join("") : "<p class='muted'>No places found in the map data. Check the name on your bill and contact the provider.</p>"}
    <p class="muted">${esc(d.disclaimer)}</p></div>`;
});

/* ---------- history ---------- */
async function loadHistory() {
  const d = await get("/payments");
  $("ph1").textContent = d.successCount; $("ph2").textContent = fm(d.totalPaidInr);
  $("ph3").textContent = d.payments.filter((p) => p.status === "submitted").length; $("ph4").textContent = d.payments.filter((p) => p.status === "failed").length;
  $("ph_tb").innerHTML = d.payments.length ? d.payments.map((p) => `<tr><td>${new Date(p.createdAt).toLocaleString()}</td><td>${esc(p.provider)}</td><td>${esc(p.consumerNo)}</td><td>${esc(p.currency)} ${p.amount.toFixed(2)}</td><td>${esc(METHOD_LABEL[p.method] || p.method)}</td><td><span class="pill ${p.status}">${p.status}</span></td><td>${p.status === "success" ? `<button class="link" data-rc="${esc(p.orderId)}">Receipt</button>` : ""}</td></tr>`).join("") : '<tr><td colspan="7" class="muted">No payments yet.</td></tr>';
}
$("ph_tb").onclick = safe(async (e) => { if (e.target.dataset.rc) { const p = await get("/payments/" + e.target.dataset.rc); await done(p); setPart("online"); } });


/* ---------- use my location / IoT device location ---------- */
function applyLoc(d) {
  for (const id of ["py_country", "lc_country"]) {
    const el = $(id);
    if (d.country && ![...el.options].some((o) => o.value === d.country)) el.add(new Option(d.country, d.country));
    if (d.country) el.value = d.country;
  }
  for (const [p] of [["py"], ["lc"]]) { $(p + "_state").value = d.state || ""; $(p + "_city").value = d.city || ""; }
  syncCountry(); loadProviders();
}
const locMsg = (t, bad) => ["py_locmsg", "lc_locmsg"].forEach((i) => { $(i).textContent = t; $(i).style.color = bad ? "#f87171" : ""; });
async function locBrowser() {
  if (!navigator.geolocation) throw new Error("This browser cannot share location. Type your city instead.");
  locMsg("Waiting for your browser's permission…");
  const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, (e) => rej(new Error(e.code === 1 ? "Location permission was denied. Type your city instead." : "Could not get your location. Type your city instead.")), { timeout: 15000 }));
  const d = await get(`/locations/reverse?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
  applyLoc(d); locMsg(`Using ${[d.city, d.state, d.country].filter(Boolean).join(", ")}`);
}
async function locDevice() {
  const d = await get("/locations/device");
  applyLoc(d); locMsg(`Using device ${d.deviceId}: ${[d.city, d.state, d.country].filter(Boolean).join(", ")}`);
}
const tryLoc = (fn) => async () => { try { await fn(); } catch (e) { locMsg(e.message, true); } };
["py_loc", "lc_loc"].forEach((i) => ($(i).onclick = tryLoc(locBrowser)));
["py_dev", "lc_dev"].forEach((i) => ($(i).onclick = tryLoc(locDevice)));

/* ---------- admin: approve UTR payments ---------- */
const adminHeaders = () => ({ "x-admin-key": $("ad_key").value });
async function adminInit() {
  const s = await get("/admin/status");
  $("ad_msg").innerHTML = s.enabled ? "" : `<div class="banner warn">Admin is disabled. Add <code>ADMIN_KEY=your-secret</code> to <code>backend/.env</code> and restart the backend.</div>`;
  if (!$("ad_key").value) $("ad_key").value = sessionStorage.getItem("aeb_admin") || "";
}
async function adminLoad() {
  const q = $("ad_f").value ? "?status=" + $("ad_f").value : "";
  let rows;
  try { rows = await api("/admin/payments" + q, { headers: adminHeaders() }); } catch (e) { $("ad_tb").innerHTML = ""; $("ad_msg").innerHTML = `<div class="banner bad">${esc(e.message)}</div>`; return; }
  sessionStorage.setItem("aeb_admin", $("ad_key").value); $("ad_msg").innerHTML = "";
  $("ad_tb").innerHTML = rows.length ? rows.map((p) => `<tr><td>${new Date(p.createdAt).toLocaleString()}</td><td>${esc(p.provider)}</td><td>${esc(p.consumerNo)}</td><td>${esc(p.currency)} ${p.amount.toFixed(2)}</td><td>${esc(p.utr || "—")}</td><td><span class="pill ${p.status}">${p.status}</span></td>
    <td class="actions">${p.status === "submitted" ? `<button class="link" data-ok="${esc(p.orderId)}">Approve</button><button class="link red" data-no="${esc(p.orderId)}">Reject</button>` : ""}</td></tr>`).join("") : '<tr><td colspan="7" class="muted">Nothing here.</td></tr>';
}
$("ad_go").onclick = safe(adminLoad);
$("ad_tb").onclick = safe(async (e) => {
  const id = e.target.dataset.ok || e.target.dataset.no; if (!id) return;
  if (!confirm((e.target.dataset.ok ? "Approve" : "Reject") + " this payment? Check the UTR in your bank statement first.")) return;
  await api(`/payments/${id}/verify`, { method: "POST", body: { approve: Boolean(e.target.dataset.ok) }, headers: adminHeaders() });
  toast(e.target.dataset.ok ? "Payment approved. Bill marked paid." : "Payment rejected"); await adminLoad();
});

/* ---------- sub-tabs + loader ---------- */
function setPart(p) {
  PART = p;
  document.querySelectorAll("#py_seg button").forEach((b) => b.classList.toggle("on", b.dataset.p === p));
  $("py_online").style.display = p === "online" ? "grid" : "none"; $("py_offline").style.display = p === "offline" ? "block" : "none"; $("py_history").style.display = p === "history" ? "block" : "none"; $("py_admin").style.display = p === "admin" ? "block" : "none";
  $("py_rc").style.display = p === "online" ? "block" : "none";
  if (p === "history") safe(loadHistory)();
  if (p === "admin") safe(adminInit)();
}
$("py_seg").onclick = (e) => { if (e.target.dataset.p) setPart(e.target.dataset.p); };

LOAD[15] = async () => {
  if (!META) {
    META = await get("/payments/meta");
    $("py_country").innerHTML = opts(META.countries, "India"); $("lc_country").innerHTML = opts(META.countries, "India");
    syncCountry();
  }
  setBanner(); await refreshBills();
  if (state.prefillLoc) { applyLoc(state.prefillLoc); locMsg(`Using device ${state.prefillLoc.deviceId}: ${[state.prefillLoc.city, state.prefillLoc.state, state.prefillLoc.country].filter(Boolean).join(", ")}`); state.prefillLoc = null; }
  if (state.payBill) { $("py_bill").value = state.payBill; state.payBill = null; setPart("online"); syncBill(); }
  setPart(PART);
};
void go;
