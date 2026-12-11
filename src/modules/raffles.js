/**
 * Two-Tier Clan Raffle Engine (MVP & TH Upgrade Raffles)
 */

let raffleIdSeq = 0;

function ensureRafflesState(data) {
    data.raffles = data.raffles || { active: [], scheduled: [], history: [] };
    data.raffles.active = data.raffles.active || [];
    data.raffles.scheduled = data.raffles.scheduled || [];
    data.raffles.history = data.raffles.history || [];
    return data.raffles;
}

function formatRafflePrize(opts = {}) {
    if (opts.prizeType === 'miner') {
        const th = String(opts.prizeMinerTH || '1').trim();
        const eff = String(opts.prizeMinerEff || '20').trim();
        return `⛏️ ${th} TH Miner (${eff} W/TH)`;
    }
    const gmt = String(opts.prizeGmtAmount || '100').trim();
    return `🪙 ${gmt} GMT`;
}

function computeRaffleEndIso(cadence, baseDate = new Date()) {
    const ref = new Date(baseDate);
    if (cadence === 'monthly') {
        const end = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 1, 0, 0, 0));
        return end.toISOString();
    }
    const day = ref.getUTCDay();
    let daysUntilTue = (2 - day + 7) % 7;
    if (daysUntilTue === 0) daysUntilTue = 7;
    const end = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate() + daysUntilTue, 0, 0, 0));
    return end.toISOString();
}

function createRaffle(raffles, opts = {}, saveFn = null) {
    const startMs = opts.startsAt ? new Date(opts.startsAt).getTime() : 0;
    const isScheduled = !!(startMs && !isNaN(startMs) && startMs > (Date.now() + 30000));

    if (!isScheduled && raffles.active.length >= 2) {
        return { ok: false, error: 'Maximum of 2 concurrent raffles are already active. Conclude or cancel one first.' };
    }
    const cadence = opts.cadence === 'monthly' ? 'monthly' : 'weekly';
    const type = opts.type === 'upgrades' ? 'upgrades' : 'mvp';
    const mvpScoring = opts.mvpScoring === 'weighted' ? 'weighted' : 'flat';
    const thPerTicket = Math.max(1, parseInt(opts.thPerTicket, 10) || 1);
    const winnerCount = Math.min(3, Math.max(1, parseInt(opts.winnerCount, 10) || 1));
    const prizeType = opts.prizeType === 'miner' ? 'miner' : 'gmt';
    const prizeSummary = formatRafflePrize(opts);
    const startedAt = isScheduled ? new Date(startMs).toISOString() : new Date().toISOString();
    const endsAt = opts.endsAt || computeRaffleEndIso(cadence, new Date(startedAt));
    const defaultTitle = `${cadence === 'monthly' ? 'Monthly' : 'Weekly'} ${type === 'upgrades' ? 'TH Upgrade' : 'MVP'} Raffle`;

    const raffle = {
        id: `raf_${Date.now()}_${++raffleIdSeq}`,
        title: (opts.title && String(opts.title).trim()) || defaultTitle,
        type,
        cadence,
        mvpScoring,
        thPerTicket,
        winnerCount,
        prizeType,
        prizeMinerTH: String(opts.prizeMinerTH || '').trim(),
        prizeMinerEff: String(opts.prizeMinerEff || '').trim(),
        prizeGmtAmount: String(opts.prizeGmtAmount || '').trim(),
        prizeSummary,
        destination: opts.destination || 'raffle',
        startedAt,
        endsAt,
        status: isScheduled ? 'scheduled' : 'active',
        entries: {},
        winners: [],
        lastDailySentDate: null,
        lastWeeklySentDate: null
    };
    if (isScheduled) {
        raffles.scheduled.push(raffle);
        raffles.scheduled.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
    } else {
        raffles.active.push(raffle);
    }
    if (typeof saveFn === 'function') saveFn();
    return { ok: true, raffle };
}

function activateDueScheduledRaffles(raffles, saveFn = null) {
    const now = Date.now();
    const activated = [];
    for (let i = 0; i < raffles.scheduled.length; ) {
        if (raffles.active.length >= 2) break;
        const raf = raffles.scheduled[i];
        if (new Date(raf.startsAt).getTime() <= now) {
            raffles.scheduled.splice(i, 1);
            raf.status = 'active';
            raf.activatedAt = new Date().toISOString();
            raffles.active.push(raf);
            activated.push(raf);
        } else {
            i++;
        }
    }
    if (activated.length > 0 && typeof saveFn === 'function') saveFn();
    return activated;
}

function isFallbackMvpName(name) {
    const clean = String(name || '').trim();
    if (!clean) return true;
    return /^(?:mvp miner|top contributor|unknown|unknown member)$/i.test(clean) || /\bsquad$/i.test(clean);
}

function recordRaffleVictory(raffles, mvpName, multiplier = 1, saveFn = null) {
    if (!mvpName) return;
    const cleanName = String(mvpName).trim();
    if (!cleanName || /squad|unknown|mvp miner/i.test(cleanName)) return;
    const normKey = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!normKey) return;

    let changed = false;
    const mult = Math.max(1, parseInt(multiplier, 10) || 1);

    for (const r of raffles.active) {
        if (r.status !== 'active' || r.type !== 'mvp') continue;
        r.entries = r.entries || {};
        if (!r.entries[normKey]) {
            r.entries[normKey] = { name: cleanName, tickets: 0, rawWins: 0, rawUpgradedTH: 0, carryoverTH: 0, updatedAt: new Date().toISOString() };
        }
        const entry = r.entries[normKey];
        entry.name = cleanName;
        entry.rawWins += 1;
        entry.tickets += (r.mvpScoring === 'weighted' ? mult : 1);
        entry.updatedAt = new Date().toISOString();
        changed = true;
    }
    if (changed && typeof saveFn === 'function') saveFn();
}

function adjustRaffleVictory(raffles, oldMvpName, newMvpName, multiplier = 1, saveFn = null) {
    const mult = Math.max(1, parseInt(multiplier, 10) || 1);
    let changed = false;

    if (oldMvpName && !isFallbackMvpName(oldMvpName)) {
        const oldKey = String(oldMvpName).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        if (oldKey) {
            for (const r of raffles.active) {
                if (r.status !== 'active' || r.type !== 'mvp' || !r.entries || !r.entries[oldKey]) continue;
                const entry = r.entries[oldKey];
                const ticketDelta = (r.mvpScoring === 'weighted' ? mult : 1);
                entry.rawWins = Math.max(0, (entry.rawWins || 0) - 1);
                entry.tickets = Math.max(0, (entry.tickets || 0) - ticketDelta);
                entry.updatedAt = new Date().toISOString();
                if (entry.rawWins === 0 && entry.tickets === 0) {
                    delete r.entries[oldKey];
                }
                changed = true;
            }
        }
    }
    if (changed && typeof saveFn === 'function') saveFn();
    if (newMvpName && !isFallbackMvpName(newMvpName)) {
        recordRaffleVictory(raffles, newMvpName, mult, saveFn);
    }
}

function recordRaffleUpgrade(raffles, memberName, diffTH, saveFn = null) {
    const diff = parseFloat(diffTH);
    if (!memberName || isNaN(diff) || diff <= 0) return;
    const cleanName = String(memberName).trim();
    const normKey = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!normKey) return;

    let changed = false;
    for (const r of raffles.active) {
        if (r.status !== 'active' || r.type !== 'upgrades') continue;
        r.entries = r.entries || {};
        if (!r.entries[normKey]) {
            r.entries[normKey] = { name: cleanName, tickets: 0, rawWins: 0, rawUpgradedTH: 0, carryoverTH: 0, updatedAt: new Date().toISOString() };
        }
        const entry = r.entries[normKey];
        entry.name = cleanName;
        entry.rawUpgradedTH = parseFloat((entry.rawUpgradedTH + diff).toFixed(4));
        const thPerTicket = Math.max(1, parseInt(r.thPerTicket, 10) || 1);
        const totalCarry = parseFloat((entry.carryoverTH + diff).toFixed(4));
        const wholeTickets = Math.floor((totalCarry + 1e-9) / thPerTicket);
        if (wholeTickets > 0) {
            entry.tickets += wholeTickets;
        }
        entry.carryoverTH = parseFloat((totalCarry - (wholeTickets * thPerTicket)).toFixed(4));
        entry.updatedAt = new Date().toISOString();
        changed = true;
    }
    if (changed && typeof saveFn === 'function') saveFn();
}

function getRaffleLeaderboard(raffle) {
    const entries = Object.values(raffle?.entries || {});
    return entries.sort((a, b) => (b.tickets - a.tickets) || (b.rawUpgradedTH - a.rawUpgradedTH) || (b.rawWins - a.rawWins));
}

function drawRaffleWinners(raffles, raffleId, saveFn = null) {
    const idx = raffles.active.findIndex(r => r.id === raffleId);
    if (idx === -1) return { ok: false, error: 'Active raffle not found' };

    const raffle = raffles.active[idx];
    const eligible = Object.entries(raffle.entries || {})
        .filter(([, e]) => e && e.tickets > 0)
        .map(([key, e]) => ({ key, ...e }));

    const winners = [];
    const pool = [...eligible];
    const targetCount = Math.min(raffle.winnerCount || 1, pool.length);

    for (let place = 1; place <= targetCount; place++) {
        const totalWeight = pool.reduce((sum, item) => sum + item.tickets, 0);
        if (totalWeight <= 0) break;
        let roll = Math.random() * totalWeight;
        let pickedIdx = 0;
        for (let i = 0; i < pool.length; i++) {
            roll -= pool[i].tickets;
            if (roll <= 0) {
                pickedIdx = i;
                break;
            }
        }
        const chosen = pool.splice(pickedIdx, 1)[0];
        winners.push({
            place,
            name: chosen.name,
            tickets: chosen.tickets
        });
    }

    raffle.status = 'completed';
    raffle.completedAt = new Date().toISOString();
    raffle.winners = winners;
    raffles.active.splice(idx, 1);
    raffles.history.unshift(raffle);
    if (raffles.history.length > 20) raffles.history.pop();
    if (typeof saveFn === 'function') saveFn();
    return { ok: true, raffle, winners };
}

function cancelRaffle(raffles, raffleId, saveFn = null) {
    const actIdx = raffles.active.findIndex(r => r.id === raffleId);
    if (actIdx !== -1) {
        raffles.active.splice(actIdx, 1);
        if (typeof saveFn === 'function') saveFn();
        return { ok: true };
    }
    const schedIdx = raffles.scheduled.findIndex(r => r.id === raffleId);
    if (schedIdx !== -1) {
        raffles.scheduled.splice(schedIdx, 1);
        if (typeof saveFn === 'function') saveFn();
        return { ok: true };
    }
    return { ok: false, error: 'Raffle not found' };
}

module.exports = {
    ensureRafflesState,
    formatRafflePrize,
    computeRaffleEndIso,
    createRaffle,
    activateDueScheduledRaffles,
    isFallbackMvpName,
    recordRaffleVictory,
    adjustRaffleVictory,
    recordRaffleUpgrade,
    getRaffleLeaderboard,
    drawRaffleWinners,
    cancelRaffle
};
