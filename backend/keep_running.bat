@echo off
rem Runs a program again if it stops. Used by 2_start.bat
:again
%*
echo.
echo The program stopped. It starts again in 15 seconds...
timeout /t 15
goto again
