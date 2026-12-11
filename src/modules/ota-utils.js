/**
 * OTA Version, URL Allowlist, and SHA-256 Verification Helpers
 */

const fs = require('fs');
const crypto = require('crypto');

function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

function isMandatoryOtaUpdate(currentVer, latestVer, minRequiredVer) {
    if (minRequiredVer && compareSemver(currentVer, minRequiredVer) < 0) return true;
    const pa = String(currentVer || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(latestVer || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    if ((pb[0] || 0) > (pa[0] || 0) || (pb[1] || 0) > (pa[1] || 0)) return true;
    return ((pb[2] || 0) - (pa[2] || 0)) >= 10;
}

function isValidZipFile(filePath) {
    try {
        if (!fs.existsSync(filePath)) return false;
        const stat = fs.statSync(filePath);
        if (stat.size < 10240) return false;
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(2);
        fs.readSync(fd, buf, 0, 2, 0);
        fs.closeSync(fd);
        return buf[0] === 0x50 && buf[1] === 0x4B;
    } catch (_) {
        return false;
    }
}

function isTrustedOtaDownloadUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || ''));
        if (u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        return h === 'github.com' ||
               h === 'objects.githubusercontent.com' ||
               h === 'release-assets.githubusercontent.com' ||
               h === 'drive.google.com' ||
               h === 'drive.usercontent.google.com';
    } catch (_) {
        return false;
    }
}

function verifyZipSha256(filePath, expectedHex) {
    const cleanExpected = String(expectedHex || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(cleanExpected)) return false;
    const data = fs.readFileSync(filePath);
    const actual = crypto.createHash('sha256').update(data).digest('hex');
    return actual === cleanExpected;
}

module.exports = {
    compareSemver,
    isMandatoryOtaUpdate,
    isValidZipFile,
    isTrustedOtaDownloadUrl,
    verifyZipSha256
};
