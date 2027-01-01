
import pandas as pd
import numpy as np
import joblib

from sklearn.model_selection import train_test_split
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score

# 1. Load the dataset
data = pd.read_csv(
    "../backend/dataset/ai_energy_brain_training_dataset.csv"
)

print("Dataset loaded successfully!")
print("Dataset shape:", data.shape)

# 2. Select input features
features = ["watts", "hoursPerDay", "days"]

X = data[features]
y = data["energyKwh"]

# 3. Split dataset into training and testing data
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42
)

# 4. Create the Machine Learning model
model = RandomForestRegressor(
    n_estimators=100,
    random_state=42
)

# 5. Train the model
model.fit(X_train, y_train)

print("\nModel training completed successfully!")

# 6. Test the model
predictions = model.predict(X_test)

mae = mean_absolute_error(y_test, predictions)
r2 = r2_score(y_test, predictions)

print("\nModel Evaluation:")
print("Mean Absolute Error:", round(mae, 4))
print("R2 Score:", round(r2, 4))

# 7. Save the trained model
joblib.dump(model, "energy_model.pkl")

print("\nTrained model saved as energy_model.pkl")
