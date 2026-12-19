/**
 * Finding Freedom Clan Companion - Operational Event & Activity Logger
 * Keeps an in-memory rolling buffer, live UI IPC broadcast stream, local activity.log,
 * and streams strictly WARN/ERROR telemetry to Cloudflare D1 -> GitHub Issues.
 */

const fs = require('fs');
const path = require('path');

const TELEMETRY_ERROR_URL = 'https://clanops.wjoshua1984.workers.dev/telemetry-error';

class AppLogger {
    constructor(userDataDir, appRootDir) {
        this.userDataDir = userDataDir || process.cwd();
        this.appRootDir = appRootDir || process.cwd();
        this.logFile = path.join(this.userDataDir, 'activity.log');
        this.localLogFile = path.join(this.appRootDir, 'activity.log');
        this.buffer = []; // In-memory ring buffer (up to 500 lines)
        this.mainWindow = null;
        this.clanId = '';
        this.lastErrorSentAt = {};

        this.appVersion = '1.5.261';
        try { this.appVersion = require('../package.json').version || this.appVersion; } catch (_) { /* intentionally ignored */ }

        const bootLine = `[${this.getTimestamp()}] [SYSTEM] ================= Miner Wars Clan Ops Started =================`;
        this.appendLine(bootLine);
    }

    setMainWindow(win) {
        this.mainWindow = win;
    }

    setClanId(clanId) {
        this.clanId = String(clanId || '').trim();
    }

    getTimestamp() {
        return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    }

    log(category, message, metadata = {}) {
        const cat = (category || 'INFO').toUpperCase();
        const line = `[${this.getTimestamp()}] [${cat}] ${message}`;
        this.appendLine(line);
        this.streamTelemetryError(cat, message, metadata);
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

    streamTelemetryError(cat, message, metadata = {}) {
        const msgStr = String(message || '');
        const sevRaw = String(metadata?.severity || '').toUpperCase();
        const mLow = msgStr.toLowerCase();
        let severity = sevRaw;
        if (!severity) {
            if (mLow.includes('error') || cat.includes('ERROR')) severity = 'ERROR';
            else if (mLow.includes('warn') || mLow.includes('failed') || mLow.includes('stalled')) severity = 'WARN';
            else return;
        }
        if (severity !== 'ERROR' && severity !== 'WARN' && severity !== 'CRITICAL') return;

        // Avoid recursive telemetry loops
        if (cat === 'TELEMETRY' && mLow.includes('telemetry-error')) return;

        const now = Date.now();
        const key = `${cat}:${severity}`;
        if (now - (this.lastErrorSentAt[key] || 0) < 10000) return;
        this.lastErrorSentAt[key] = now;

        const sanitized = msgStr
            .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
            .replace(/\b\d{8,12}:[A-Za-z0-9_-]{25,}\b/g, '[BOT_TOKEN_REDACTED]')
            .replace(/(MWOPS-[A-Z0-9-]+|PRO-[A-Z0-9-]+|HYBRID-[A-Z0-9-]+)/gi, '[LICENSE_REDACTED]')
            .slice(0, 1000);

        try {
            if (typeof fetch === 'function') {
                fetch(TELEMETRY_ERROR_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        clanId: this.clanId,
                        appVersion: this.appVersion,
                        category: cat,
                        severity,
                        message: sanitized
                    })
                }).catch(() => {});
            }
        } catch (_) { /* intentionally ignored */ }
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
        } catch (_) { /* intentionally ignored */ }
        return '';
    }

    getLogFilePath() {
        if (fs.existsSync(this.localLogFile)) return this.localLogFile;
        return this.logFile;
    }
}

module.exports = AppLogger;
