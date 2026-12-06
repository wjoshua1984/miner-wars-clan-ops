@echo off
setlocal
title Finding Freedom MW Companion - Install 5-Minute Watchdog
cd /d "%~dp0"

echo Installing 5-minute Task Scheduler watchdog (FindingFreedomMWWatchdog)...
schtasks /create /tn "FindingFreedomMWWatchdog" /tr "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%~dp0watchdog.ps1\"" /sc minute /mo 5 /f

if errorlevel 1 (
    echo.
    echo ERROR: Failed to register Task Scheduler watchdog.
    pause
    exit /b 1
)

echo.
echo Watchdog installed! It will check every 5 minutes and relaunch the companion if closed.
echo Running initial check now...
powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0watchdog.ps1"
pause
