/**
 * Lightweight HTTPS Fetch & Redirect Download Helpers
 */

const fs = require('fs');
const https = require('https');

function fetchJsonWithTimeout(url, timeoutMs = 5000) {
    return new Promise((resolve) => {
        try {
            const req = https.get(url, { timeout: timeoutMs, headers: { 'User-Agent': 'FindingFreedomCompanion/1.5' } }, (res) => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    return resolve(null);
                }
                let body = '';
                res.on('data', chunk => { body += chunk; });
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(body));
                    } catch (_) {
                        resolve(null);
                    }
                });
            });
            req.on('error', () => resolve(null));
            req.on('timeout', () => { req.destroy(); resolve(null); });
        } catch (_) {
            resolve(null);
        }
    });
}

function fetchJsonGet(url, timeoutMs = 6000) {
    return new Promise((resolve) => {
        try {
            const req = https.get(url, { timeout: timeoutMs, headers: { 'Accept': 'application/json', 'User-Agent': 'MinerWarsClanOps/1.0' } }, (res) => {
                let body = '';
                res.on('data', chunk => { body += chunk; });
                res.on('end', () => {
                    try {
                        if (res.statusCode >= 200 && res.statusCode < 300) {
                            resolve(JSON.parse(body));
                            return;
                        }
                    } catch (_) { /* intentionally ignored */ }
                    resolve(null);
                });
            });
            req.on('error', () => resolve(null));
            req.on('timeout', () => { req.destroy(); resolve(null); });
        } catch (_) {
            resolve(null);
        }
    });
}

function fetchTextGet(url, timeoutMs = 8000) {
    return new Promise((resolve) => {
        try {
            const req = https.get(url, { timeout: timeoutMs, headers: { 'Accept': 'text/html,application/json,*/*', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } }, (res) => {
                let body = '';
                res.on('data', chunk => { body += chunk; });
                res.on('end', () => {
                    if (res.statusCode >= 200 && res.statusCode < 300) resolve(body);
                    else resolve('');
                });
            });
            req.on('error', () => resolve(''));
            req.on('timeout', () => { req.destroy(); resolve(''); });
        } catch (_) {
            resolve('');
        }
    });
}

function fetchUrlTextWithRedirects(url, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { timeout: 15000, headers: { 'User-Agent': 'FindingFreedomDesktop-Updater/1.5' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                return resolve(fetchUrlTextWithRedirects(res.headers.location, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode} fetching manifest`));
            }
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => resolve(body));
        }).on('error', reject).on('timeout', function () { this.destroy(); reject(new Error('Manifest fetch timed out')); });
    });
}

function downloadFileWithRedirects(url, destPath, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { timeout: 30000, headers: { 'User-Agent': 'FindingFreedomDesktop-Updater/1.5' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                return resolve(downloadFileWithRedirects(res.headers.location, destPath, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode} downloading update`));
            }
            const file = fs.createWriteStream(destPath);
            res.pipe(file);
            file.on('finish', () => {
                file.close(() => resolve(destPath));
            });
            file.on('error', (err) => {
                try { fs.unlinkSync(destPath); } catch (e) { /* intentionally ignored */ }
                reject(err);
            });
        }).on('error', reject);
    });
}

module.exports = {
    fetchJsonWithTimeout,
    fetchJsonGet,
    fetchTextGet,
    fetchUrlTextWithRedirects,
    downloadFileWithRedirects
};
