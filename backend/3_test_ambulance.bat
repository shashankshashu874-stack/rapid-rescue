@echo off
rem Drives a pretend ambulance. Run 2_start.bat first.
cd /d "%~dp0"
echo 1 = Green corridor
echo 2 = Heavy traffic
echo 3 = Two ambulances, one junction
echo 4 = Stable patient
echo 5 = Communication failure
set /p number=Type a number from 1 to 5 and press Enter: 
echo.
echo Any place: type START then HOSPITAL as lat,lon with one space between them.
echo Scenario 3 also needs a second START. Example: 12.5223,76.8973 12.5105,76.8788
set places=
set /p places=Press Enter for Bengaluru, or type the places: 
venv\Scripts\python.exe test_drive.py %number% %places%
pause
