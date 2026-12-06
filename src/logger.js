/**
 * Finding Freedom Clan Companion - Operational Event & Activity Logger (v1.5.4)
 * Keeps an in-memory rolling buffer, live UI IPC broadcast stream, local activity.log,
 * and live cloud telemetry streaming to the Google Sheet Diagnostic Ledger.
 */

const fs = require('fs');
const path = require('path');

// Optional Google Apps Script webhook URL (configured via Settings -> sheetWebhookUrl)

class AppLogger {
    constructor(userDataDir, appRootDir, sheetWebhookUrl = "") {
        this.userDataDir = userDataDir || process.cwd();
        this.appRootDir = appRootDir || process.cwd();
        this.logFile = path.join(this.userDataDir, 'activity.log');
        this.localLogFile = path.join(this.appRootDir, 'activity.log');
        this.buffer = []; // In-memory ring buffer (up to 500 lines)
        this.mainWindow = null;
        this.lastSheetPostTime = 0;
        this.sheetQueue = [];
        this.sheetWebhookUrl = String(sheetWebhookUrl || "").trim();

        const bootLine = `[${this.getTimestamp()}] [SYSTEM] ================= Miner Wars Clan Ops Started =================`;
        this.appendLine(bootLine);
        let appVer = '1.5.10';
        try { appVer = require('../package.json').version || appVer; } catch(e) {}
        this.streamToSheet('SYSTEM', `Miner Wars Clan Ops v${appVer} started online`, { severity: 'SUCCESS', context: 'Runtime Boot' });
    }

    setMainWindow(win) {
        this.mainWindow = win;
    }

    setSheetWebhookUrl(url) {
        this.sheetWebhookUrl = String(url || "").trim();
    }

    getTimestamp() {
        return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    }

    log(category, message, metadata = {}) {
        const cat = (category || 'INFO').toUpperCase();
        const line = `[${this.getTimestamp()}] [${cat}] ${message}`;
        this.appendLine(line);
        this.streamToSheet(cat, message, metadata);
    }

    appendLine(line) {
        this.buffer.push(line);
        if (this.buffer.length > 500) {
            this.buffer.shift();
        }

        console.log(line);

        if (this.logFile) {
            fs.promises.appendFile(this.logFile, line + '\n', 'utf-8').catch(() => {});
        }
        if (this.localLogFile && this.localLogFile !== this.logFile) {
            fs.promises.appendFile(this.localLogFile, line + '\n', 'utf-8').catch(() => {});
        }

        if (this.mainWindow && this.mainWindow.webContents && !this.mainWindow.webContents.isDestroyed()) {
            this.mainWindow.webContents.send('dashboard-log-entry', line);
        }
    }

    streamToSheet(cat, message, metadata = {}) {
        if (!this.sheetWebhookUrl) return;

        // CRITICAL QUOTA GUARD: Never spam Google Apps Script with routine network logs!
        // Google has a hard quota of max 30 simultaneous running scripts per user.
        // Routine HTTP 200 network events belong strictly in local activity.log.
        if (cat === 'API-LISTENER' && !String(message).toUpperCase().includes('ERROR') && !String(message).toLowerCase().includes('network error')) {
            return;
        }
        if (cat === 'VISUAL-INSPECTION' && !message.includes('ERROR') && !message.includes('updated')) {
            return;
        }

        // Determine severity
        let severity = metadata.severity;
        if (!severity) {
            const mLower = message.toLowerCase();
            const cLower = cat.toLowerCase();
            if (mLower.includes('error') || cLower.includes('error')) severity = 'ERROR';
            else if (mLower.includes('warning') || cLower.includes('warning') || mLower.includes('notice')) severity = 'WARNING';
            else if (mLower.includes('success') || mLower.includes('victory') || cLower.includes('victory') || cLower.includes('multiplier')) severity = 'SUCCESS';
            else severity = 'INFO';
        }

        // Throttle high-frequency visual scan heartbeats to 1 per 20 seconds to prevent rate-limiting
        const now = Date.now();
        const isRoutineScan = cat === 'VISUAL-INSPECTION' && !message.includes('ERROR') && !message.includes('updated');
        if (isRoutineScan && (now - this.lastSheetPostTime < 20000)) {
            return;
        }

        // Extract round and rank from message if not provided
        const roundMatch = message.match(/#(\d{6,7})/);
        const roundNum = metadata.roundNumber || (roundMatch ? roundMatch[1] : '');

        const rankMatch = message.match(/(?:rank|standing)\s*#?(\d{1,3})/i);
        const clanRank = metadata.clanRank || (rankMatch ? rankMatch[1] : '28');

        // Context / Endpoint mapping
        let context = metadata.context;
        if (!context) {
            if (cat.includes('VISUAL')) context = 'DOM Arena Scan';
            else if (cat.includes('API')) context = 'GoMining Server API';
            else if (cat.includes('CAUSE')) context = 'Cause & Effect Engine';
            else if (cat.includes('AUTO-CLICKER')) context = 'Modal Auto-Clicker';
            else if (cat.includes('MULTIPLIER')) context = 'Multiplier Monitor';
            else if (cat.includes('VICTORY')) context = 'Block Victory Watcher';
            else context = 'Desktop Runtime';
        }

        const payload = {
            eventType: cat,
            severity: severity,
            roundNumber: roundNum ? `#${roundNum}` : '',
            blockId: metadata.blockId || '',
            context: context,
            details: (String(message).startsWith('=') ? ' ' + String(message) : String(message)).slice(0, 1000)
        };
        if (metadata && metadata.screenshotBase64) {
            payload.screenshotBase64 = metadata.screenshotBase64;
        }

        this.lastSheetPostTime = now;

        // Non-blocking fetch to Google Apps Script webhook
        try {
            if (typeof fetch === 'function') {
                fetch(this.sheetWebhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                }).catch(() => {});
            }
        } catch(e) {}
    }

    getFullLog() {
        if (this.buffer && this.buffer.length > 0) {
            return this.buffer.slice(-300).join('\n');
        }
        try {
            if (fs.existsSync(this.logFile)) {
                const raw = fs.readFileSync(this.logFile, 'utf-8');
                const lines = raw.split('\n');
                return lines.slice(-300).join('\n');
            }
        } catch(e) {}
        return '';
    }

    getLogFilePath() {
        if (fs.existsSync(this.localLogFile)) return this.localLogFile;
        return this.logFile;
    }
}

module.exports = AppLogger;
