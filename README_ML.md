# ML forecasting add-on (real-data pipeline + backend + "ML Forecast" tab)

## Folder layout (as requested)
```
ai-model/
  data/raw/{residential,commercial,industrial}/   original files (or clearly named SYNTHETIC_standin_*.csv)
  data/processed/                                  cleaned hourly series + cleaning log per domain
  notebooks/   src/   models/   reports/   requirements.txt
  src/download_data.py  clean_data.py  prepare_data.py  train.py  evaluate.py  predict.py  run_pipeline.py
backend/  server.js  routes/ml.js (new)  ...       frontend/src/ml.js (new tab 17)
```

## What each step does
| Your step | File | What it does |
|---|---|---|
| 1 Collect | `download_data.py` | Downloads small samples of UCI household (France), UCI steel industry (S. Korea) and BDG2 buildings. CEEW, I-BLEND and Ausgrid need a browser/login: save their CSV into `data/raw/<domain>/` by hand. |
| 2 Clean & standardise | `clean_data.py` | Parses timestamps, drops duplicates/negatives, converts every dataset to **hourly kWh**, fills gaps ≤ 6 h, caps extreme outliers, logs each action. |
| 3 Forecast | `prepare_data.py`, `train.py`, `evaluate.py` | Horizons: **1, 6, 12, 24 hours** and **7, 30 days** (365 days is skipped automatically: it needs ≥ 3 years). Compares Ridge, Random Forest and Gradient Boosting with a naive "same time yesterday/last week" baseline. |
| 4 Optimise | `evaluate.py` | Finds off-hours/standby load above the base load and demand peaks, estimates kWh and ₹ savings (`reports/optimization.json`). |
| 6 Integrate | `routes/ml.js`, `frontend/src/ml.js` | Forecast, retrain, upload your own CSV, view metrics and history from the web app. |
| 5 Renewables | **not built yet** | Needs the Ausgrid solar data; the existing Solar tab still uses its simple model. |

## How validation is done (so the numbers can be trusted)
* Time-ordered split: first 80 % train, last 20 % test, with a gap equal to the horizon so no training target overlaps the test period.
* Model choice uses `TimeSeriesSplit` cross-validation (always past -> future, never shuffled) on the training part only.
* The test period is scored once. `evaluate.py` reloads every saved model and checks it reproduces the reported score.
* Every model is compared with the naive baseline; a negative "gain" means the model is **worse** than the baseline (this happens for the daily horizons here and is reported, not hidden).

## IMPORTANT - what data this zip was trained on
The environment this was built in had **no internet**, so the real datasets could **not** be downloaded. The pipeline therefore generated clearly labelled
**synthetic stand-ins** (`SYNTHETIC_standin_*.csv`), and every report, API answer and screen says `SYNTHETIC STAND-IN (not real data)`.
The high R² values shown are for those artificial series and say nothing about real buildings.
The real-file readers were tested only on small files written in the exact formats of the UCI household, UCI steel and BDG2 downloads.
**To use real data:** with internet run `python ai-model/src/run_pipeline.py` (downloads, cleans, trains), or put real CSVs in `ai-model/data/raw/<domain>/` / upload one in the ML Forecast tab, then press **Retrain models**.
Check each dataset's licence before redistributing it.

## Run
```
pip install -r ai-model/requirements.txt          (START_APP.bat / start-app.sh do this for you)
python ai-model/src/run_pipeline.py               (optional: re-download + retrain, ~2-3 min; add --offline to skip downloads, --quick for a fast run)
START_APP.bat   (Windows)   or   ./start-app.sh   ->  http://localhost:5000  ->  tab "ML Forecast"
```

## API
`GET /api/ml/status` · `GET /api/ml/report` · `POST /api/ml/forecast {domain, freq?, horizon, recent?[], end?}` · `GET|DELETE /api/ml/forecasts` · `POST /api/ml/dataset {domain, csv}` · `POST /api/ml/train {quick?}`
Command line: `python ai-model/src/predict.py --domain industrial --horizon 24 --json`
