/**
 * Clan & Solo Mining Economics + Compact Table Formatters
 */

function getDefaultLeagueTH(leagueName, totalPower) {
    const ln = String(leagueName || '').toUpperCase();
    if (ln.includes('ODYSSEY')) return Math.max(totalPower * 100, 3000000);
    if (ln.includes('ECLIPSE')) return Math.max(totalPower * 60, 1500000);
    if (ln.includes('HORIZON')) return Math.max(totalPower * 70, 600000);
    return Math.max(totalPower * 11.8, 102000); // Dune baseline
}

function computeClanEconomics(rosterObj, roundMultiplier = 1, leagueTotalTH = null, dailySatsPerTH = 42, leagueName = '', empiricalEstimatedTH = 0) {
    const miners = Object.values(rosterObj || {});
    let totalPower = 0;
    let weightedEffSum = 0;
    let effPowerSum = 0;

    miners.forEach(m => {
        const p = parseFloat(m.power) || 0;
        const e = parseFloat(m.efficiency);
        totalPower += p;
        if (!isNaN(e) && e > 0 && p > 0) {
            weightedEffSum += p * e;
            effPowerSum += p;
        }
    });

    const avgEfficiency = effPowerSum > 0 ? parseFloat((weightedEffSum / effPowerSum).toFixed(2)) : null;
    const defaultLeagueTH = getDefaultLeagueTH(leagueName, totalPower);
    const empTH = (empiricalEstimatedTH && empiricalEstimatedTH > totalPower) ? empiricalEstimatedTH : 0;
    const effectiveLeagueTH = empTH > 0
        ? empTH
        : ((leagueTotalTH && leagueTotalTH > totalPower) ? leagueTotalTH : defaultLeagueTH);
    const mult = Math.max(1, parseFloat(roundMultiplier) || 1);

    const weeklyLeagueSats = effectiveLeagueTH * dailySatsPerTH * 7;
    // Calibrated from Cycle 171 actual payouts (Nov 24-30, 2026; anchor Block #977,851)
    const roundGrossSats = Math.round((weeklyLeagueSats / 3950) * mult);
    const estBlockBtc = roundGrossSats / 1e8;
    const roundEstNetSats = Math.round(roundGrossSats * 0.61);

    const shares = miners.map(m => {
        const p = parseFloat(m.power) || 0;
        const pct = totalPower > 0 ? (p / totalPower) : 0;
        const estSats = Math.round(roundGrossSats * pct);
        const estNetSats = Math.round(roundEstNetSats * pct);
        return {
            name: m.name,
            power: p,
            efficiency: m.efficiency || null,
            pct: parseFloat((pct * 100).toFixed(2)),
            estBtc: estSats / 1e8,
            estSats,
            estNetSats
        };
    }).sort((a, b) => b.power - a.power);

    return {
        totalPower: parseFloat(totalPower.toFixed(2)),
        memberCount: miners.length,
        avgEfficiency,
        effectiveLeagueTH: Math.round(effectiveLeagueTH),
        dailySatsPerTH,
        roundMultiplier: mult,
        weeklyLeagueSats: Math.round(weeklyLeagueSats),
        roundGrossSats,
        roundEstNetSats,
        estBlockBtc,
        shares
    };
}

function getVipTierByTH(powerTH) {
    const th = parseFloat(powerTH) || 0;
    const tiers = [
        [1000000, 'Elite', 0.060],
        [750000, 'Legend V', 0.057],
        [400000, 'Legend IV', 0.054],
        [250000, 'Legend III', 0.051],
        [100000, 'Legend II', 0.048],
        [50000, 'Legend I', 0.045],
        [20000, 'Diamond V', 0.042],
        [12000, 'Diamond IV', 0.039],
        [9000, 'Diamond III', 0.036],
        [7000, 'Diamond II', 0.033],
        [5000, 'Diamond I', 0.030],
        [2500, 'Platinum III', 0.027],
        [1000, 'Platinum II', 0.024],
        [500, 'Platinum I', 0.021],
        [200, 'Gold II', 0.018],
        [100, 'Gold I', 0.015],
        [50, 'Silver III', 0.012],
        [25, 'Silver II', 0.009],
        [10, 'Silver I', 0.006],
        [5, 'Bronze II', 0.003],
        [0, 'Bronze I', 0.000]
    ];
    for (const [minTH, label, vipDisc] of tiers) {
        if (th >= minTH) return { label, vipDisc };
    }
    return { label: 'Bronze I', vipDisc: 0.000 };
}

function computeClanSoloEconomics(rosterObj, btcPriceUsd = 90000, dailySatsPerTH = 42) {
    const miners = Object.values(rosterObj || {}).filter(m => !m.status || String(m.status).toLowerCase() === 'active');
    const safeBtc = (btcPriceUsd && btcPriceUsd > 1000) ? btcPriceUsd : 90000;
    const satsPerUsd = 1e8 / safeBtc;
    let totalPower = 0;
    let totalNoDiscountDay = 0;
    let totalFullDiscountDay = 0;

    const members = miners.map(m => {
        const p = parseFloat(m.power) || 0;
        const effRaw = parseFloat(m.efficiency);
        const eff = (!isNaN(effRaw) && effRaw > 0) ? effRaw : 20;
        totalPower += p;

        const vip = getVipTierByTH(p);
        const memberMaxDisc = 0.20 + 0.03 + vip.vipDisc;
        const grossSatsDay = p * dailySatsPerTH;
        const elecUsdDay = (eff * p) * 0.05 * 24 / 1000;
        const serviceUsdDay = 0.0089 * p;
        const feeSatsNoDisc = (elecUsdDay + serviceUsdDay) * satsPerUsd;
        const feeSatsFullDisc = feeSatsNoDisc * (1 - memberMaxDisc);

        const netNoDiscDay = Math.max(0, Math.round(grossSatsDay - feeSatsNoDisc));
        const netFullDiscDay = Math.max(0, Math.round(grossSatsDay - feeSatsFullDisc));

        totalNoDiscountDay += netNoDiscDay;
        totalFullDiscountDay += netFullDiscDay;

        return {
            name: m.name || 'Unknown',
            power: p,
            efficiency: (!isNaN(effRaw) && effRaw > 0) ? effRaw : null,
            vipLabel: vip.label,
            maxDiscountPct: parseFloat((memberMaxDisc * 100).toFixed(1)),
            netNoDiscDay,
            netFullDiscDay,
            netNoDiscWeek: netNoDiscDay * 7,
            netFullDiscWeek: netFullDiscDay * 7
        };
    }).sort((a, b) => b.power - a.power);

    return {
        members,
        memberCount: members.length,
        totalPower: parseFloat(totalPower.toFixed(2)),
        dailySatsPerTH,
        btcPriceUsd: Math.round(safeBtc),
        totalNoDiscountDay,
        totalFullDiscountDay,
        totalNoDiscountWeek: totalNoDiscountDay * 7,
        totalFullDiscountWeek: totalFullDiscountDay * 7
    };
}

function formatBtcRangeWithSats(lowSats, highSats, unit) {
    const lowBtc = (lowSats / 1e8).toFixed(8);
    const highBtc = (highSats / 1e8).toFixed(8);
    return `~${lowBtc} – ${highBtc} BTC/${unit} (${lowSats.toLocaleString()} – ${highSats.toLocaleString()} sats)`;
}

function formatCompactMemberName(name, maxLen = 13) {
    const s = String(name || 'Miner').trim();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
        return `${s.slice(0, 4)}…${s.slice(-4)}`;
    }
    if (s.length > maxLen) {
        return `${s.slice(0, maxLen - 1)}…`;
    }
    return s;
}

function formatCompactSats(val) {
    const n = Math.round(Number(val) || 0);
    if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 10000) return `${(n / 1e3).toFixed(0)}K`;
    if (n >= 1000) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return String(n);
}

function buildCompactSoloTable(members, isWeekly = false) {
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const unitLabel = isWeekly ? 'Net Sats/wk' : 'Net Sats/day';
    const fmtRow = (m, idx) => {
        const rankStr = String(idx + 1).padEnd(2, ' ');
        const nm = esc(formatCompactMemberName(m.name, 13)).padEnd(13, ' ');
        const thStr = `${Math.round(m.power || 0).toLocaleString()}`.padStart(5, ' ');
        const low = isWeekly ? m.netNoDiscWeek : m.netNoDiscDay;
        const high = isWeekly ? m.netFullDiscWeek : m.netFullDiscDay;
        const rangeStr = `${formatCompactSats(low)}–${formatCompactSats(high)}`;
        return `${rankStr} ${nm} ${thStr}  ${rangeStr}`;
    };
    const header = `#  Miner            TH  ${unitLabel}`;
    const top5 = members.slice(0, 5).map((m, idx) => fmtRow(m, idx));
    const rest = members.slice(5).map((m, idx) => fmtRow(m, idx + 5));
    let out = `<pre>${[header, ...top5].join('\n')}</pre>`;
    if (rest.length > 0) {
        out += `\n<blockquote expandable>📋 <b>Ranks #6–${members.length} (${rest.length} miners)</b>\n<pre>${[header, ...rest].join('\n')}</pre></blockquote>`;
    }
    return out;
}

module.exports = {
    getDefaultLeagueTH,
    computeClanEconomics,
    getVipTierByTH,
    computeClanSoloEconomics,
    formatBtcRangeWithSats,
    formatCompactMemberName,
    formatCompactSats,
    buildCompactSoloTable
};
