# AI Energy Brain – backend, 3-D graphs and bill payments

## Fastest way: run the whole web app with one command
* **Windows:** double-click `START_APP.bat`  ·  **Mac/Linux:** `./start-app.sh`
* or: `cd backend && npm install && npm start`, then open **http://localhost:5000**

The backend serves the finished web app from `backend/public`, so there is only one server and no Vite. Charts load Chart.js from a CDN (internet needed). After editing anything in `frontend/`, run `npm run webapp` inside `backend` to refresh `public`.

## Developer mode (two terminals, hot reload)
```
cd backend  && npm install && npm run dev     # API on http://localhost:5000
cd frontend && npm install && npm run dev     # app on http://localhost:5173 (proxies /api to the backend)
```
No database setup is needed: if MongoDB is unreachable (or `MONGODB_URI` is empty) the backend stores everything in `backend/data/db.json`.
If your `MONGODB_URI` works, MongoDB is used automatically. `GET /api/health` shows which one is active.

Tests: `cd backend && npm test` (tariff maths, readings→graphs flow, payments, signature checks, map lookup with mocked data).
Needs Python only for the Random-Forest prediction (`pip install -r ai-model/requirements.txt`); otherwise the formula is used and the UI says so.

## What is saved and calculated on the backend
| Tab | You enter | Backend does |
|---|---|---|
| Add Reading / Advanced Charts quick-add | appliance, watts, hours, days, date | stores it, computes kWh + cost, and draws it into hourly demand → load curve, heat map, calendar, time series, duration curve, scatter and the **3-D surface** (`/api/charts/advanced`) |
| Monthly Analysis | (from readings) | monthly totals incl. your readings, 3-D bars, table (`/api/charts/monthly`) |
| Electricity Bills | tariff slabs, **meter readings** | slab bill + tax, saves bills (unpaid/paid) |
| Energy Saving / Storage / Solar / Building | parameters | calculates and **remembers** your parameters |
| AI Insights / Reports | – | forecast, anomalies, report + CSV |
| Settings | rate, floor area | applied everywhere |
| **Pay Bills** (after Reports & Print) | consumer no., provider, amount, method | creates payment order, confirms, receipt, history |

Your own readings are added on top of the dataset baseline (dataset ends 2026-09-07). Months with only a few days of your data are marked *partial* and are excluded from "full month" bills and forecasts.

## IoT devices
* `POST /api/readings/iot` (header `x-api-key` = `IOT_API_KEY`), and `POST /api/readings/iot/batch` for up to 100 buffered readings with `timestamp`.
* Send **`meterKwh`** (the meter's running total, e.g. PZEM `energy()`); the backend computes usage since the last report per device and copes with counter resets. Or send `energyKwh` = already-measured usage since the last report. (Summing a running total as if each report were separate usage would make totals explode; the updated sketch in `iot/` sends `meterKwh`.)
* Samples are averaged per device per hour before they are drawn into the graphs, so reporting every few seconds does not multiply the load.
* Add `lat`/`lon` once (an ESP32 has no GPS; the sketch has `DEVICE_LAT/DEVICE_LON`, `0,0` = not set). The **IoT Monitor** tab lists devices (online = reported in the last 5 min) and **Use device location for bill payment** pre-fills Pay Bills.

## Use my location
Buttons on *Pay online* and *Pay in person*: **📍 Use my location** (browser permission, works on `localhost`/HTTPS) and **📡 Use IoT device location**. Coordinates go to your backend, which asks OpenStreetMap's Nominatim for country/state/city (cached). If anything fails, the user simply types their city.

## Admin: approve UPI payments
Set `ADMIN_KEY` in `backend/.env`, restart, open **Pay Bills → 🔐 Admin**, enter the key, review submitted UTRs against your bank statement, then Approve (bill becomes paid) or Reject. Five wrong keys lock the admin API for 10 minutes per IP. Use a long random key and HTTPS if you ever expose this beyond your own machine.

## Payments – what is real and what is not
* **Demo mode (default, no keys):** whole flow works (bill → order → UPI link/QR → pay → receipt → history). **No money moves.** The UPI QR points to a placeholder ID.
* **Real payments:** you cannot collect money for a government electricity board yourself. Use a licensed gateway/aggregator. The code supports **Razorpay** (UPI, cards, net banking, wallets, international cards): put your keys in `backend/.env`, set the webhook URL to `/api/payments/webhook/razorpay`. Payments are confirmed only after HMAC signature verification. Talk to the gateway / BBPS about settling to the actual discom.
* **Own UPI ID (`upi_direct` mode):** set `UPI_PAYEE_VPA` without Razorpay keys. Customers pay in their UPI app and submit the 12-digit UTR; status stays *submitted* until you approve it in the Admin tab. Only UPI in India is offered, and the demo "Pay now" button does not exist in this mode. Never put a UPI ID here that isn't yours.
* UPI is INR only (limit configurable). Outside India only card payments are offered.

## Pay in person (offline)
`GET /api/locations/pay-offline?country=India&state=Karnataka&city=Mysuru`
1. Finds your likely discom (e.g. Mysuru → CESC Mysore) from `services/providers.js`.
2. Looks up real nearby electricity offices, post offices and banks from OpenStreetMap (needs internet; cached 24 h).
3. Writes plain-language guidance. With `ANTHROPIC_API_KEY` Claude writes it **only from that data**; otherwise a rule-based text is used.
Map data is volunteer-made and may be incomplete or outdated, so the UI tells people to confirm before travelling. Discom names are listed per state; verify the one on your bill.

## Notes
* `frontend/` is the backend-connected app. `standalone/index.html` is the old single-file offline demo and is not connected. `frontend-react-api` still works with the legacy endpoints (`/api/readings/manual`, `/summary`, `/predict`, `/recommendations`), which are kept.
* `backend/models/Reading.js` is no longer used (storage moved to `backend/db.js`).
* Changes vs the original frontend: the Energy Storage tab used an element id (`tb`) that clashed with the Readings table, which broke its peak-end input; fixed. "Peak reduction" is now measured inside the peak window (charging at night made the old figure negative).
