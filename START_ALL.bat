@echo off
rem Starts the whole project: 3 backend windows, the admin page and the driver page.
title START RAPID RESCUE
cd /d "%~dp0"

rem First time on this computer: install everything
if not exist setup_done.txt call SETUP.bat
if not exist setup_done.txt exit /b 1

rem Port 8000 is used by the backend. If it is taken, the project already runs
netstat -ano | findstr /r /c:":8000 .*LISTENING" >nul
if not errorlevel 1 (
  echo The project is already running, or another program uses port 8000.
  echo Close all old black windows of this project. Then start this file again.
  pause
  exit /b 1
)

call "%~dp0backend\2_start.bat"
start "4 ADMIN PAGE" /D "%~dp0admin" cmd /k npm run dev
start "5 DRIVER PAGE" /D "%~dp0driver" cmd /k npm run dev
echo Waiting for the pages...
timeout /t 12 /nobreak >nul
start "" http://localhost:3001
start "" http://localhost:3000
