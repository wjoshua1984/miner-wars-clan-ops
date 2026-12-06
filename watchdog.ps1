$ErrorActionPreference = 'SilentlyContinue'
$appDir = $PSScriptRoot
$electronExe = Join-Path $appDir 'runtime\electron.exe'

# Skip if an OTA update batch script is currently extracting/restarting
$otaRunning = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*mw_apply_ota_update*' }
if ($otaRunning) { exit 0 }

# Check if electron.exe from this companion folder is already running
$running = Get-Process -Name 'electron' -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -eq $electronExe -or [string]::IsNullOrEmpty($_.Path)
}

if (-not $running) {
    if (Test-Path $electronExe) {
        Start-Process -FilePath $electronExe -ArgumentList '.' -WorkingDirectory $appDir
    } else {
        $bat = Join-Path $appDir 'start_desktop.bat'
        if (Test-Path $bat) {
            Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$bat`"" -WorkingDirectory $appDir -WindowStyle Minimized
        }
    }

    # Notify Admin Diagnostics on Telegram using token/chatId from src\database.js
    try {
        $dbJs = Join-Path $appDir 'src\database.js'
        if (Test-Path $dbJs) {
            $raw = Get-Content $dbJs -Raw
            $tokMatch = [regex]::Match($raw, 'telegramBotToken:\s*"([^"]+)"')
            $chatMatch = [regex]::Match($raw, 'adminChatId:\s*"([^"]+)"')
            if ($tokMatch.Success -and $chatMatch.Success) {
                $botToken = $tokMatch.Groups[1].Value
                $chatId = $chatMatch.Groups[1].Value
                $msg = [uri]::EscapeDataString("⚠️ <b>MW Watchdog Restart</b>`nCompanion was not running and has been automatically relaunched.")
                [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
                Invoke-RestMethod -Uri "https://api.telegram.org/bot$botToken/sendMessage?chat_id=$chatId&text=$msg&parse_mode=HTML" -Method Get -TimeoutSec 10 | Out-Null
            }
        }
    } catch {}
}
