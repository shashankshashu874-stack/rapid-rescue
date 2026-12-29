@echo off
rem Opens 3 windows: broker, junctions and backend. Keep all of them open.
if not exist "%~dp0mqtt_venv\Scripts\python.exe" (
  echo Run SETUP.bat first. It is in the main folder.
  pause
  exit /b 1
)
start "1 BROKER" /D "%~dp0." cmd /k keep_running.bat mqtt_venv\Scripts\python.exe run_broker.py
timeout /t 4 /nobreak >nul
start "2 JUNCTIONS" /D "%~dp0." cmd /k keep_running.bat venv\Scripts\python.exe fake_junctions.py
timeout /t 2 /nobreak >nul
start "3 BACKEND" /D "%~dp0." cmd /k keep_running.bat venv\Scripts\python.exe -m uvicorn main:app
