# AI Energy Brain
Start here: `README_BACKEND_AND_PAYMENTS.md` (app + backend) and `README_ML.md` (real-data forecasting pipeline and the ML Forecast tab).
Run: `START_APP.bat` (Windows) or `./start-app.sh`, then open http://localhost:5000
# AI-Energy-Brain
AI Energy Brain: a web app that monitors energy use and forecasts demand for homes, businesses and industry. Built with Python, scikit-learn, Node.js and Express, trained on real data, and tested with a PZEM-004T meter and ESP32.
# AI Energy Brain

A web application for monitoring energy use and forecasting demand in
residential, commercial and industrial settings, trained on real data
and tested with a physical energy meter.

## Features
- Forecasts 1, 6, 12 and 24 hours ahead
- Compares Ridge, Random Forest and Gradient Boosting with a naive baseline
- Uses time-ordered cross-validation and a held-out test period
- Receives meter readings through an API, with input validation and
  meter-reset handling
- Stores data in a JSON file when MongoDB is unavailable
- Reports when a formula fallback is used instead of the Python model

## Tech stack
- **Machine learning:** Python, scikit-learn, pandas, NumPy
- **Backend:** Node.js, Express, MongoDB
- **Frontend:** JavaScript, Vite, Chart.js
- **Hardware:** ESP32, PZEM-004T energy meter, Arduino IDE

## Data
| Sector | Hourly rows | Days | Models |
|---|---|---|---|
| Residential | 2,880 | 120 | 4 |
| Commercial | 4,320 | 180 | 4 |
| Industrial | 8,760 | 365 | 6 |

Source: [dataset name and link, or how you collected it]

## Results
- 14 models saved across the three sectors
- Best held-out test R²: 0.983
- Average gain over the naive baseline: 34.3%

Example comparison , using mean absolute error
(MAE, lower is better; values read from the chart):

| Model | Test MAE |
|---|---|
| Random Forest (selected) | about 0.042 |
| Gradient Boosting | about 0.044 |
| Ridge | about 0.050 |
| Naive baseline | about 0.071 |

## Hardware testing
- **Energy meter:** PZEM-004T-100A (V4)
- **Microcontroller:** ESP32
- **Programming environment:** Arduino IDE

Live readings from the meter were logged by the app, at roughly
one-minute intervals.

## Limitations
- Results apply only to the data and setup described above.
- The best R² is from a single model, not typical performance.
- Forecast accuracy on other buildings has not been tested.

## Next steps
- Study where forecasts fail, such as missing readings and sudden spikes
