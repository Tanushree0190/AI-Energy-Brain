@echo off
title AI Energy Brain
cd /d "%~dp0backend"
if not exist node_modules (echo Installing packages, please wait... & call npm install)
where python >nul 2>nul && (python -m pip install -q -r "%~dp0ai-model\requirements.txt")
start "" http://localhost:5000
call npm start
pause
