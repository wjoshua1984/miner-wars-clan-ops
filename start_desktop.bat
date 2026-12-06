@echo off
setlocal
title Finding Freedom Clan Companion - Desktop Launcher
cd /d "%~dp0"

echo ================================================================
echo   Finding Freedom Clan Companion - Standalone Desktop Launcher
echo ================================================================
echo.

if not exist "%~dp0runtime\electron.exe" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "$ErrorActionPreference = 'Stop'; " ^
      "try { " ^
      "  $targetDir = '%~dp0'; " ^
      "  $runtimeDir = Join-Path $targetDir 'runtime'; " ^
      "  Write-Host '[1/2] Setting up standalone desktop runtime (one-time setup)...' -ForegroundColor Cyan; " ^
      "  $zipPath = Join-Path $env:TEMP 'electron_runtime.zip'; " ^
      "  $url = 'https://github.com/electron/electron/releases/download/v28.2.0/electron-v28.2.0-win32-x64.zip'; " ^
      "  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; " ^
      "  $wc = New-Object System.Net.WebClient; " ^
      "  $wc.Headers.Add('User-Agent', 'Mozilla/5.0'); " ^
      "  Write-Host 'Downloading portable runtime (~80MB)...' -ForegroundColor Yellow; " ^
      "  $wc.DownloadFile($url, $zipPath); " ^
      "  Write-Host 'Extracting runtime files...' -ForegroundColor Cyan; " ^
      "  Expand-Archive -Path $zipPath -DestinationPath $runtimeDir -Force; " ^
      "  Remove-Item $zipPath -Force; " ^
      "  Write-Host 'Runtime setup complete!' -ForegroundColor Green; " ^
      "} catch { " ^
      "  Write-Host ('ERROR: ' + $_.Exception.Message) -ForegroundColor Red; " ^
      "  pause; " ^
      "}"
)

echo [2/2] Launching Finding Freedom Clan Companion...
start "" "%~dp0runtime\electron.exe" "%~dp0."
exit /b 0
