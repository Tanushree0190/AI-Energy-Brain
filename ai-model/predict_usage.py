
import joblib
import pandas as pd

# Load the trained model
model = joblib.load("energy_model.pkl")

# Get appliance details
watts = float(input("Enter appliance power (watts): "))
hours = float(input("Enter usage hours per day: "))
days = int(input("Enter number of days: "))

# Prepare input data
new_data = pd.DataFrame([{
    "watts": watts,
    "hoursPerDay": hours,
    "days": days
}])

# Predict energy consumption
prediction = model.predict(new_data)

print("\nPredicted Energy Consumption:")
print(round(prediction[0], 3), "kWh")
