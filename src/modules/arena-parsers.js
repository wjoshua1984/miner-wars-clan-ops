/**
 * GoMining Arena Payload, Timer, and Tactical Directive Parsers
 */

function extractRoundFromPayload(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const directKeys = ['round', 'roundNumber', 'round_number', 'number', 'roundIndex'];
    for (const k of directKeys) {
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
            const parsed = parseInt(String(obj[k]).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && parsed >= 850000 && parsed < 1450000) return parsed;
        }
    }
    for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === 'object') {
            const nested = extractRoundFromPayload(v);
            if (nested) return nested;
        } else if (typeof v === 'number' || typeof v === 'string') {
            const kLower = k.toLowerCase();
            if (kLower.includes('round') && !kLower.includes('pps') && !kLower.includes('power') && !kLower.includes('pool') && !kLower.includes('block') && !kLower.includes('user')) {
                const parsed = parseInt(String(v).replace(/[^0-9]/g, ''), 10);
                if (!isNaN(parsed) && parsed >= 850000 && parsed < 1450000) {
                    return parsed;
                }
            }
        }
    }
    return null;
}

function extractBlockIdFromPayload(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const blockKeys = ['blockHeight', 'block_height', 'blockId', 'block_id', 'id', 'roundId', 'round_id'];
    for (const k of blockKeys) {
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
            const parsed = parseInt(String(obj[k]).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && (parsed >= 1400000 || (parsed >= 800000 && parsed < 900000))) return parsed;
        }
    }
    return null;
}

function formatDurationSeconds(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s <= 0) return null;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function extractRoundDurationCore(obj, roundNum = null, activeRoundPool = null) {
    if (obj && typeof obj === 'object') {
        if (typeof obj.duration === 'string' && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(obj.duration.trim())) {
            const parts = obj.duration.trim().split(':');
            return parts.length === 2 ? `00:${parts[0].padStart(2, '0')}:${parts[1]}` : `${parts[0].padStart(2, '0')}:${parts[1]}:${parts[2]}`;
        }
        const numSec = Number(obj.durationSec ?? obj.durationSeconds ?? obj.roundDuration ?? obj.elapsedSec ?? (typeof obj.duration === 'number' ? obj.duration : 0));
        if (numSec > 0) return formatDurationSeconds(numSec);
        const startRaw = obj.startedAt || obj.startTime || obj.createdAt;
        const endRaw = obj.finishedAt || obj.endedAt || obj.endTime || obj.updatedAt;
        if (startRaw && endRaw) {
            const diffSec = (new Date(endRaw).getTime() - new Date(startRaw).getTime()) / 1000;
            if (diffSec > 0 && diffSec < 86400) return formatDurationSeconds(diffSec);
        }
    }
    if (roundNum && activeRoundPool && activeRoundPool.round === roundNum && activeRoundPool.durationSec > 0) {
        return formatDurationSeconds(activeRoundPool.durationSec);
    }
    return null;
}

function parseTimerToSeconds(timerStr) {
    if (!timerStr) return 0;
    const parts = String(timerStr).split(':').map(p => parseInt(p, 10) || 0);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return 0;
}

function getTacticalDirective(mult) {
    const m = parseInt(mult, 10) || 1;
    if (m >= 8) return `⚡ ${m}x Multiplier Active! Recommended Clan Action: Activate Level 2+ Spells Now to Dominate the Pool.`;
    if (m === 4) return `🎯 4x Selective Boost Window: Light individual boosts recommended if competing clan PPS is low.`;
    return `🛡️ ${m}x Conserve Mode: Ideal to conserve spells, optional to boost.`;
}

module.exports = {
    extractRoundFromPayload,
    extractBlockIdFromPayload,
    formatDurationSeconds,
    extractRoundDurationCore,
    parseTimerToSeconds,
    getTacticalDirective
};
