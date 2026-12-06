# Finding Freedom Clan Companion — Desktop Edition (v1.0.0)

A dedicated, self-contained Windows desktop application for GoMining Miner Wars automation, live telemetry tracking, Poisson block probability analytics, and multi-channel Telegram topic alerts.

---

## Key Features

### 1. Embedded Game Arena & 24/7 Automation
- Renders `https://app.gomining.com/miner-wars/mining` in an isolated, hardware-accelerated Chromium view.
- Auto-dismisses post-round "Continue game" modals unattended.
- Silent bearer token capture and 403 recovery without diagnostic spam.
- Minimizes directly to the Windows system tray beside the clock to run quietly in the background without cluttering your taskbar.

### 2. Five Clean Switchable Tabs
- **🎮 Game Arena**: Full-width interactive game arena with real-time status strip.
- **📊 Clan Intelligence**: Daily ledger (00:00–00:00 UTC), weekly cycle ledger (Tuesday–Tuesday UTC), Poisson block solve probability meter, and multiplier frequency cloud.
- **👥 Roster & Upgrades**: Live member cards (Caspr, Makaveli, 383woohoo383, Lucath3fish) with individual TH/s, efficiency (W/TH), and timestamped upgrade logs.
- **📡 Telegram & Topics**: Multi-channel connection hub (Miner Wars Updates, General Chat, WARZONE, Admin Diagnostics) and message customizer with test buttons.
- **🛡️ Self-Diagnosis**: Telemetry counters, event logs, and the **One-Click Patch Prompt** generator.

### 3. Flight-Recorder Patch Generator
When an unknown layout drift or network anomaly occurs:
1. The app saves a snapshot of the live round state, error trace, and sanitized DOM HTML.
2. Clicking **📋 Compile & Copy Patch Prompt** copies a pre-formatted patch request to your clipboard.
3. Paste it directly into chat with your collaborator for an instant code fix!

---

## Quick Start on Windows

1. Extract `finding_freedom_desktop.zip` to any folder (e.g. `Desktop\finding_freedom_desktop`).
2. Double-click `start_desktop.bat`.
3. Log into GoMining and connect your Web3 wallet on first launch (your session is permanently saved in `%APPDATA%\FindingFreedomCompanion`).

---

## Building a Standalone `.exe` Installer

To package this project into a standalone single-file Windows executable:
```bash
npm install
npm run build:win
```
The compiled installer will appear in `dist/FindingFreedomCompanion-Setup-1.0.0.exe` and `dist/FindingFreedomCompanion-Portable.exe`.
