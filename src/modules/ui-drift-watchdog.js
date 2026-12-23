'use strict';

const DEFAULT_THROTTLE_MS = 6 * 60 * 60 * 1000; // 6 hours per check type

const NON_MEMBER_EXACT_RE = /^(clans?|btc\s+rewards?|gomining\s+rewards?|total\s+rewards?|total\s+power|power\s+share|score\s+share|round\s+finished|leaderboard|requests|members|search\s+by\s+alias|more\s+stats|my\s+clan|leave\s+clan|settings)$/i;
const NON_MEMBER_SUBSTR_RE = /\b(btc\s+rewards?|gomining\s+rewards?|score\s+share|stats\s+for\s+the\s+last|search\s+by\s+alias|round\s+finished)\b/i;

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function isSuspiciousNonMemberName(name) {
    const clean = String(name || '').replace(/\s+/g, ' ').trim();
    if (!clean) return false;
    return NON_MEMBER_EXACT_RE.test(clean) || NON_MEMBER_SUBSTR_RE.test(clean);
}

function analyzeRosterScrape({ members = {}, prevCount = 0, url = '', sampleText = '' } = {}) {
    const entries = Object.values(members || {});
    const count = entries.length;
    const suspiciousNoise = entries
        .map(m => String(m?.name || '').trim())
        .filter(n => isSuspiciousNonMemberName(n));

    const prev = Number(prevCount || 0);
    const isSharpDrop = prev >= 6 && count < Math.max(3, Math.floor(prev * 0.5));
    const hasNoise = suspiciousNoise.length >= 2 || (count > 0 && suspiciousNoise.length / count > 0.25);

    const issues = [];
    if (hasNoise) {
        const preview = suspiciousNoise.slice(0, 5).join(', ');
        issues.push({
            key: 'roster_sanity_noise',
            threshold: 1,
            summary: `Roster parser picked up ${suspiciousNoise.length} non-member label(s) on ${url || 'clan page'}`,
            detail: `Matched labels: ${preview}${suspiciousNoise.length > 5 ? ', ...' : ''}. Extracted ${count} total item(s).`
        });
    }
    if (isSharpDrop) {
        const snippet = String(sampleText || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        issues.push({
            key: 'roster_sanity_count',
            threshold: 2,
            summary: `Roster count dropped sharply (${count} vs ${prev} previous) on ${url || 'clan page'}`,
            detail: snippet ? `DOM sample: ${snippet}` : `No DOM sample captured.`
        });
    }

    return { count, prevCount: prev, suspiciousNoise, hasNoise, isSharpDrop, issues };
}

function formatDriftAlertHtml(alert) {
    const summary = escapeHtml(alert?.summary || 'Unexpected GoMining UI change detected.');
    const detail = escapeHtml(alert?.detail || '');
    const countLine = alert?.count ? `\n<b>Consecutive Hits:</b> ${Number(alert.count)}` : '';
    const detailLine = detail ? `\n<b>Details:</b> <code>${detail}</code>` : '';
    return `🧩 <b>UI Drift Detected</b>\n\n<b>Check:</b> <code>${escapeHtml(alert?.key || 'unknown')}</code>\n<b>Issue:</b> ${summary}${countLine}${detailLine}\n\n<i>This check is purely DOM-based (no extra API calls) and throttled to once every 6 hours per check type.</i>`;
}

function createUiDriftWatchdog(options = {}) {
    const throttleMs = Number(options.throttleMs) > 0 ? Number(options.throttleMs) : DEFAULT_THROTTLE_MS;
    const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
    const counters = Object.create(null);
    const lastAlertAt = Object.create(null);

    function recordHit(key) {
        if (!key) return;
        counters[key] = 0;
    }

    function recordMiss(key, threshold = 2, summary = '', detail = '') {
        if (!key) return null;
        const limit = Math.max(1, Number(threshold) || 1);
        counters[key] = (counters[key] || 0) + 1;
        if (counters[key] < limit) return null;

        const now = nowFn();
        const prevAlert = lastAlertAt[key] || 0;
        if (prevAlert > 0 && now - prevAlert < throttleMs) return null;

        lastAlertAt[key] = now;
        return {
            key,
            count: counters[key],
            summary: String(summary || `UI drift check "${key}" triggered`),
            detail: String(detail || ''),
            timestamp: now
        };
    }

    function getState() {
        return {
            counters: { ...counters },
            lastAlertAt: { ...lastAlertAt }
        };
    }

    return { recordHit, recordMiss, getState };
}

module.exports = {
    DEFAULT_THROTTLE_MS,
    escapeHtml,
    isSuspiciousNonMemberName,
    analyzeRosterScrape,
    formatDriftAlertHtml,
    createUiDriftWatchdog
};
