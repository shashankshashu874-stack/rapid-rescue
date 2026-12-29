@echo off
rem Run this once on a new computer. It needs the internet.
title SETUP RAPID RESCUE
cd /d "%~dp0"

echo Checking Python...
python --version
if errorlevel 1 (
  echo.
  echo PYTHON IS MISSING. Install it from https://www.python.org/downloads
  echo Tick "Add python.exe to PATH" in the installer. Then run SETUP.bat again.
  pause
  exit /b 1
)
echo Checking Node.js...
node --version
if errorlevel 1 (
  echo.
  echo NODE.JS IS MISSING. Install the LTS version from https://nodejs.org
  echo Then run SETUP.bat again.
  pause
  exit /b 1
)

echo.
echo Step 1 of 4: backend...
if not exist backend\venv\Scripts\python.exe python -m venv backend\venv
backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if errorlevel 1 goto failed

echo.
echo Step 2 of 4: MQTT broker...
if not exist backend\mqtt_venv\Scripts\python.exe python -m venv backend\mqtt_venv
backend\mqtt_venv\Scripts\python.exe -m pip install "amqtt>=0.11.2"
if errorlevel 1 goto failed

echo.
echo Step 3 of 4: admin page...
pushd admin
call npm install
popd
if not exist admin\node_modules\vite goto failed

echo.
echo Step 4 of 4: driver page...
pushd driver
call npm install
popd
if not exist driver\node_modules\vite goto failed

echo done > setup_done.txt
echo.
echo SETUP DONE. Now double-click START_ALL.bat
pause
exit /b 0

:failed
echo.
echo SETUP FAILED. Read the last red lines above. Is the internet on?
echo Then run SETUP.bat again. See "Problems" in README.md
pause
exit /b 1
