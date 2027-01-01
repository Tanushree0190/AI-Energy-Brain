# AI Energy Brain - model report
Generated 2026-12-09T17:43:42+00:00

Validation: chronological 80/20 split (gap = horizon); model chosen with TimeSeriesSplit cross-validation; final scores are on the unseen later 20%.

## residential - REAL DATA
2880 hourly rows, 2024-01-01 00:00:00 to 2024-04-29 23:00:00 (user_upload.csv)

| task | best model | CV MAE | test MAE | test RMSE | test R2 | baseline MAE | gain vs baseline |
|---|---|---|---|---|---|---|---|
| hourly_h1 | random_forest | 0.0492 | 0.0430 | 0.0563 | 0.980 | 0.0709 | +39.3% |
| hourly_h6 | gradient_boosting | 0.0504 | 0.0432 | 0.0581 | 0.979 | 0.0714 | +39.6% |
| hourly_h12 | random_forest | 0.0522 | 0.0450 | 0.0595 | 0.977 | 0.0713 | +36.8% |
| hourly_h24 | random_forest | 0.0491 | 0.0423 | 0.0552 | 0.980 | 0.0706 | +40.1% |
| daily_h30 | skipped | | | | | | needs more history (have 120 complete days) |
| daily_h365 | skipped | | | | | | needs more history (have 120 complete days) |

Optimisation: base load 0.369 kWh/h; off-hours (22:00-06:00) excess ~470.9 kWh/year; halving it saves ~235.5 kWh/year.

## commercial - REAL DATA
4320 hourly rows, 2024-01-01 00:00:00 to 2024-06-28 23:00:00 (user_upload.csv)

| task | best model | CV MAE | test MAE | test RMSE | test R2 | baseline MAE | gain vs baseline |
|---|---|---|---|---|---|---|---|
| hourly_h1 | random_forest | 1.9923 | 1.9163 | 2.7008 | 0.982 | 4.7174 | +59.4% |
| hourly_h6 | random_forest | 1.9296 | 1.8480 | 2.5974 | 0.983 | 4.6276 | +60.1% |
| hourly_h12 | random_forest | 1.9250 | 1.9208 | 2.7245 | 0.982 | 4.5710 | +58.0% |
| hourly_h24 | random_forest | 1.9602 | 1.8824 | 2.6699 | 0.983 | 4.6267 | +59.3% |
| daily_h365 | skipped | | | | | | needs more history (have 180 complete days) |

Optimisation: base load 13.802 kWh/h; off-hours (22:00-06:00) excess ~10125.9 kWh/year; halving it saves ~5062.9 kWh/year.

## industrial - REAL DATA
8760 hourly rows, 2024-01-01 00:00:00 to 2024-12-30 23:00:00 (user_upload.csv)

| task | best model | CV MAE | test MAE | test RMSE | test R2 | baseline MAE | gain vs baseline |
|---|---|---|---|---|---|---|---|
| hourly_h1 | random_forest | 3.4453 | 2.9848 | 3.8396 | 0.940 | 7.4207 | +59.8% |
| hourly_h6 | gradient_boosting | 3.4774 | 2.9150 | 3.7637 | 0.943 | 7.4283 | +60.8% |
| hourly_h12 | gradient_boosting | 3.5896 | 2.9278 | 3.7745 | 0.943 | 7.4454 | +60.7% |
| hourly_h24 | gradient_boosting | 3.4508 | 2.9172 | 3.7428 | 0.944 | 7.3909 | +60.5% |
| daily_h7 | ridge | 31.7317 | 53.6347 | 59.0985 | 0.907 | 24.8726 | -115.6% |
| daily_h30 | ridge | 99.5496 | 135.1564 | 169.0257 | 0.280 | 97.1564 | -39.1% |
| daily_h365 | skipped | | | | | | needs more history (have 365 complete days) |

Optimisation: base load 34.004 kWh/h; off-hours (22:00-06:00) excess ~19909.3 kWh/year; halving it saves ~9954.7 kWh/year.

## Saved-model check
| domain | task | model | MAE | R2 | reproduces train report |
|---|---|---|---|---|---|
| residential | hourly_h1 | random_forest | 0.0430 | 0.980 | yes |
| residential | hourly_h6 | gradient_boosting | 0.0432 | 0.979 | yes |
| residential | hourly_h12 | random_forest | 0.0450 | 0.977 | yes |
| residential | hourly_h24 | random_forest | 0.0423 | 0.980 | yes |
| commercial | hourly_h1 | random_forest | 1.9163 | 0.982 | yes |
| commercial | hourly_h6 | random_forest | 1.8480 | 0.983 | yes |
| commercial | hourly_h12 | random_forest | 1.9208 | 0.982 | yes |
| commercial | hourly_h24 | random_forest | 1.8824 | 0.983 | yes |
| industrial | hourly_h1 | random_forest | 2.9848 | 0.940 | yes |
| industrial | hourly_h6 | gradient_boosting | 2.9150 | 0.943 | yes |
| industrial | hourly_h12 | gradient_boosting | 2.9278 | 0.943 | yes |
| industrial | hourly_h24 | gradient_boosting | 2.9172 | 0.944 | yes |
| industrial | daily_h7 | ridge | 53.6347 | 0.907 | yes |
| industrial | daily_h30 | ridge | 135.1564 | 0.280 | yes |
