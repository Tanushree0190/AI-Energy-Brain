
import sys
import json
import joblib
import pandas as pd
from pathlib import Path

# Load trained model
BASE_DIR = Path(__file__).resolve().parent
model = joblib.load(BASE_DIR / "energy_model.pkl")

# Receive inputs from backend
watts = float(sys.argv[1])
hours = float(sys.argv[2])
days = float(sys.argv[3])

# Prepare input
data = pd.DataFrame([{
    "watts": watts,
    "hoursPerDay": hours,
    "days": days
}])

# Predict
prediction = model.predict(data)[0]

# Return JSON output
result = {
    "predictedEnergyKwh": round(float(prediction), 3)
}

print(json.dumps(result))
