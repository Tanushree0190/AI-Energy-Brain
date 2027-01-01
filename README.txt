>>> ML forecasting: see README_ML.md  (tab "ML Forecast"; python ai-model/src/run_pipeline.py) <<<
>>> START HERE: see README_BACKEND_AND_PAYMENTS.md  (run START_APP.bat, then open http://localhost:5000) <<<

AI ENERGY BRAIN - COMPLETE PROJECT (dark UI, 16 tabs, 3D graphs, settings)

HOW TO RUN THE WEB APPLICATION (VS Code)
1) Open this folder in VS Code (File > Open Folder > AI_Energy_Brain_Starter).
2) Open a terminal:   cd frontend
                      npm install
                      npm run dev
3) Open http://localhost:5173  (it opens automatically).
   This is the exact web application: Overview, Add Reading, AI Prediction, Dataset Analytics, IoT Monitor,
   Readings, Advanced Charts (Load Curve, Summary, Heat Map, Time Series, Calendar, Demand Duration,
   Scatter, 3D Surface Plot), Monthly Analysis (3D bars), Electricity Bills, Energy Saving, Energy Storage,
   Solar & Renewables, Building & Industry, AI Insights, Reports & Print, Settings.
   It needs no backend or database. Readings and settings are saved in the browser.

FOLDERS
frontend/            Vite web app (src/app.js = all logic and tabs, src/style.css = dark theme, index.html = layout).
                     Search for "EXTENSIONS" in src/app.js for the code of the added tabs
                     ("function surf" = 3D surface plot, id="iso" = 3D monthly bars).
standalone/index.html Same app as ONE file. Double-click to open (needs internet for the Chart.js CDN).
frontend-react-api/  Earlier React dark dashboard (6 tabs) that talks to the backend + real AI model.
                     Run: cd frontend-react-api && npm install && npm run dev
backend/             Original Express + MongoDB API (unchanged). cd backend && npm install && npm run dev
ai-model/            Original Random Forest training/prediction scripts and energy_model.pkl (unchanged).
iot/                 Original ESP32 sketch (unchanged).

Original notes: kWh = watts * hoursPerDay * days / 1000.
Mains wiring is hazardous. Use a correctly rated enclosed isolated meter and a qualified electrician.
node_modules are not included - run npm install in the folder you want to run.
