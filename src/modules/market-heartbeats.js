/**
 * BTC Network Heartbeat, GMT Tokenomics Heartbeat & Solo Estimate Message Builders
 */

function getNextTuesdayNoonUtcCountdown(now = new Date()) {
    const day = now.getUTCDay(); // 0=Sun..2=Tue..6=Sat
    const daysUntil = (2 - day + 7) % 7;
    const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntil, 12, 0, 0, 0));
    if (target.getTime() <= now.getTime()) {
        target.setUTCDate(target.getUTCDate() + 7);
    }
    const diffMs = Math.max(0, target.getTime() - now.getTime());
    const totalHours = Math.floor(diffMs / 3600000);
    const d = Math.floor(totalHours / 24);
    const h = totalHours % 24;
    const m = Math.floor((diffMs % 3600000) / 60000);
    if (d === 0 && h === 0) return `Closes Tue 12:00 UTC (${m}m left)`;
    return `Closes Tue 12:00 UTC (${d}d ${h}h left)`;
}

function fetchLiveBtcPriceUsd({ db, https }) {
    return new Promise((resolve) => {
        const fallback = parseFloat(db.data?.config?.btcPriceUsd) || 90000;
        try {
            const req = https.get('https://api.coinbase.com/v2/prices/BTC-USD/spot', { timeout: 5000 }, (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        const parsed = JSON.parse(body);
                        const price = parseFloat(parsed?.data?.amount);
                        if (!isNaN(price) && price > 1000) {
                            if (db.data && db.data.config) {
                                db.data.config.btcPriceUsd = Math.round(price);
                            }
                            resolve(price);
                            return;
                        }
                    } catch (_) { /* intentionally ignored */ }
                    resolve(fallback);
                });
            });
            req.on('error', () => resolve(fallback));
            req.on('timeout', () => { req.destroy(); resolve(fallback); });
        } catch (_) {
            resolve(fallback);
        }
    });
}

async function fetchLiveDailySatsPerTH({ db, logger, fetchJsonWithTimeout }) {
    const fallback = parseFloat(db.data?.config?.dailySatsPerTH) || 42;
    try {
        const [hashData, rewardData] = await Promise.all([
            fetchJsonWithTimeout('https://mempool.space/api/v1/mining/hashrate/3d', 5000),
            fetchJsonWithTimeout('https://mempool.space/api/v1/mining/reward-stats/144', 5000)
        ]);
        const difficulty = parseFloat(hashData?.currentDifficulty);
        if (!isNaN(difficulty) && difficulty > 1e9) {
            const networkHashrateTH = (difficulty * Math.pow(2, 32) / 600) / 1e12;
            let avgBlockRewardBtc = 3.125 * 1.015; // default ~1.5% tx fee buffer
            const totalRewardSats = parseFloat(rewardData?.totalReward);
            if (!isNaN(totalRewardSats) && totalRewardSats > 0) {
                avgBlockRewardBtc = (totalRewardSats / 1e8) / 144;
            }
            // Apply ~0.995 GoMining pool factor
            const liveSatsPerTH = ((144 * avgBlockRewardBtc * 1e8) / networkHashrateTH) * 0.995;
            if (!isNaN(liveSatsPerTH) && liveSatsPerTH > 5 && liveSatsPerTH < 500) {
                const rounded = parseFloat(liveSatsPerTH.toFixed(2));
                if (db.data && db.data.config) {
                    db.data.config.dailySatsPerTH = rounded;
                }
                logger.log('Economics', `Live BTC network yield: ${rounded} gross sats/TH/day (Diff: ${(difficulty / 1e12).toFixed(2)}T, Avg Block: ${avgBlockRewardBtc.toFixed(4)} BTC).`);
                return rounded;
            }
        }
    } catch (e) {
        logger.log('Economics', `Live sats/TH fetch fallback (${fallback}): ${e.message}`);
    }
    return fallback;
}

async function fetchBtcNetworkHeartbeatData(deps) {
    const { fetchJsonGet } = deps;
    const [btcPrice, dailySatsPerTH, diffAdj, hashrate1m, feesRec, blockRewards, tipHeightRaw] = await Promise.all([
        fetchLiveBtcPriceUsd(deps),
        fetchLiveDailySatsPerTH(deps),
        fetchJsonGet('https://mempool.space/api/v1/difficulty-adjustment'),
        fetchJsonGet('https://mempool.space/api/v1/mining/hashrate/1m'),
        fetchJsonGet('https://mempool.space/api/v1/fees/recommended'),
        fetchJsonGet('https://mempool.space/api/v1/mining/blocks/rewards/1w'),
        fetchJsonGet('https://mempool.space/api/blocks/tip/height')
    ]);

    const btcPriceUsd = `$${Math.round(Number(btcPrice) || 90000).toLocaleString()} USD`;
    const curSats = Number(dailySatsPerTH) || 42;
    let difficultySummary = 'Data temporarily unavailable';
    let satsImpactSummary = `${curSats.toFixed(1)} sats/TH/day`;
    let blockPaceSummary = '~10m 00s avg';

    if (diffAdj && typeof diffAdj.difficultyChange === 'number') {
        const pct = diffAdj.difficultyChange;
        const sign = pct >= 0 ? '+' : '';
        const remBlocks = parseInt(diffAdj.remainingBlocks, 10) || 0;
        const remDays = diffAdj.remainingTime ? (diffAdj.remainingTime / 86400000).toFixed(1) : (remBlocks / 144).toFixed(1);
        difficultySummary = `${sign}${pct.toFixed(2)}% est. in ${remDays}d (${remBlocks.toLocaleString()} blocks)`;

        const postSats = curSats / (1 + (pct / 100));
        satsImpactSummary = `${curSats.toFixed(1)} → ~${postSats.toFixed(1)} sats/TH post-retarget`;

        if (diffAdj.timeAvg && diffAdj.timeAvg > 0) {
            const avgSec = Math.round(diffAdj.timeAvg / 1000);
            const bm = Math.floor(avgSec / 60);
            const bs = avgSec % 60;
            const paceNote = avgSec < 580 ? 'Faster MW rounds' : (avgSec > 620 ? 'Slower MW rounds' : 'Steady MW rounds');
            blockPaceSummary = `~${bm}m ${String(bs).padStart(2, '0')}s avg (${paceNote})`;
        }
    }

    let hashrateCurrent = 'Unavailable';
    let hashrateRange = 'Unavailable';
    if (hashrate1m && hashrate1m.currentHashrate) {
        const curEh = hashrate1m.currentHashrate / 1e18;
        const arr = Array.isArray(hashrate1m.hashrates) ? hashrate1m.hashrates.map(h => (h.avgHashrate || 0) / 1e18).filter(v => v > 0) : [];
        if (arr.length > 0) {
            const minEh = Math.min(...arr);
            const maxEh = Math.max(...arr);
            const pos = (maxEh > minEh) ? (curEh - minEh) / (maxEh - minEh) : 0.5;
            const posLabel = pos >= 0.75 ? 'Near 30d peak' : (pos <= 0.25 ? 'Near 30d valley' : 'Mid-range');
            hashrateCurrent = `${Math.round(curEh).toLocaleString()} EH/s (${posLabel})`;
            hashrateRange = `${Math.round(minEh).toLocaleString()} EH/s valley – ${Math.round(maxEh).toLocaleString()} EH/s peak`;
        } else {
            hashrateCurrent = `${Math.round(curEh).toLocaleString()} EH/s`;
        }
    }

    let feeEarningsSummary = 'Normal subsidy baseline (3.125 BTC)';
    if (Array.isArray(blockRewards) && blockRewards.length > 0) {
        const latest = blockRewards[blockRewards.length - 1];
        const avgFeeSats = Number(latest?.avgFee || 0);
        if (avgFeeSats > 0) {
            const avgFeeBtc = avgFeeSats / 1e8;
            const bonusPct = (avgFeeBtc / 3.125) * 100;
            feeEarningsSummary = `+${avgFeeBtc.toFixed(3)} BTC/block (+${bonusPct.toFixed(1)}% over 3.125 subsidy)`;
        }
    }

    let mempoolFeeSummary = 'Unavailable';
    if (feesRec && feesRec.halfHourFee !== undefined) {
        const fast = feesRec.fastestFee || feesRec.halfHourFee;
        const label = fast >= 40 ? 'Elevated fee pressure' : (fast >= 15 ? 'Moderate fee pressure' : 'Low fee pressure');
        mempoolFeeSummary = `${fast} sat/vB (${label})`;
    }

    let halvingSummary = 'Block #1,050,000 (3.125 → 1.5625 BTC)';
    const tipHeight = parseInt(tipHeightRaw, 10);
    if (!isNaN(tipHeight) && tipHeight > 0 && tipHeight < 1050000) {
        const remHalvingBlocks = 1050000 - tipHeight;
        const remHalvingDays = Math.round(remHalvingBlocks / 144);
        halvingSummary = `~${remHalvingDays.toLocaleString()} days (${remHalvingBlocks.toLocaleString()} blocks to #1,050,000)`;
    }

    return {
        btcPriceUsd,
        difficultySummary,
        satsImpactSummary,
        hashrateCurrent,
        hashrateRange,
        blockPaceSummary,
        feeEarningsSummary,
        mempoolFeeSummary,
        halvingSummary
    };
}

function buildBtcNetworkHeartbeatMessage({ db, getConfiguredClanName }, data, utcDate, utcTime) {
    return db.renderTemplate('btcNetworkHeartbeat', {
        utcDate,
        utcTime,
        clanName: getConfiguredClanName(),
        ...data
    });
}

async function fetchGmtMarketDataWithFallbacks(deps) {
    const { fetchJsonGet, logger } = deps;

    const cgFull = await fetchJsonGet(
        'https://api.coingecko.com/api/v3/coins/gmt-token?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false',
        10000
    );
    const md = cgFull?.market_data;
    if (md && typeof md.current_price?.usd === 'number') {
        return {
            price: md.current_price.usd,
            chg24: typeof md.price_change_percentage_24h === 'number' ? md.price_change_percentage_24h : null,
            mcap: typeof md.market_cap?.usd === 'number' ? md.market_cap.usd : null,
            vol24: typeof md.total_volume?.usd === 'number' ? md.total_volume.usd : null,
            cgCirc: typeof md.circulating_supply === 'number' ? Math.round(md.circulating_supply) : null,
            priceBtc: typeof md.current_price?.btc === 'number' ? md.current_price.btc : null,
            chg30dBtc: typeof md.price_change_percentage_30d_in_currency?.btc === 'number'
                ? md.price_change_percentage_30d_in_currency.btc
                : (typeof md.price_change_percentage_7d_in_currency?.btc === 'number' ? md.price_change_percentage_7d_in_currency.btc : null),
            ratioPeriodLabel: typeof md.price_change_percentage_30d_in_currency?.btc === 'number' ? '30d' : '7d'
        };
    }

    if (logger && typeof logger.log === 'function') {
        logger.log('Economics', 'GMT primary CoinGecko endpoint unavailable; trying fallback market feeds.');
    }

    const cgSimple = await fetchJsonGet(
        'https://api.coingecko.com/api/v3/simple/price?ids=gmt-token&vs_currencies=usd,btc&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true',
        8000
    );
    const simpleEntry = cgSimple?.['gmt-token'];
    if (simpleEntry && typeof simpleEntry.usd === 'number') {
        return {
            price: simpleEntry.usd,
            chg24: typeof simpleEntry.usd_24h_change === 'number' ? simpleEntry.usd_24h_change : null,
            mcap: typeof simpleEntry.usd_market_cap === 'number' ? simpleEntry.usd_market_cap : null,
            vol24: typeof simpleEntry.usd_24h_vol === 'number' ? simpleEntry.usd_24h_vol : null,
            cgCirc: null,
            priceBtc: typeof simpleEntry.btc === 'number' ? simpleEntry.btc : null,
            chg30dBtc: null,
            ratioPeriodLabel: '30d'
        };
    }

    const cpData = await fetchJsonGet('https://api.coinpaprika.com/v1/tickers/gmt-gomining-token', 8000);
    const cpUsd = cpData?.quotes?.USD;
    if (cpUsd && typeof cpUsd.price === 'number') {
        return {
            price: cpUsd.price,
            chg24: typeof cpUsd.percent_change_24h === 'number' ? cpUsd.percent_change_24h : null,
            mcap: typeof cpUsd.market_cap === 'number' ? cpUsd.market_cap : null,
            vol24: typeof cpUsd.volume_24h === 'number' ? cpUsd.volume_24h : null,
            cgCirc: typeof cpData.total_supply === 'number' ? Math.round(cpData.total_supply) : null,
            priceBtc: null,
            chg30dBtc: null,
            ratioPeriodLabel: '30d'
        };
    }

    const gateData = await fetchJsonGet('https://api.gateio.ws/api/v4/spot/tickers?currency_pair=GOMINING_USDT', 8000);
    const gateTicker = Array.isArray(gateData) ? gateData[0] : null;
    const gatePrice = gateTicker ? parseFloat(gateTicker.last) : NaN;
    if (!isNaN(gatePrice) && gatePrice > 0) {
        const gateChg = parseFloat(gateTicker.change_percentage);
        const gateVol = parseFloat(gateTicker.quote_volume);
        return {
            price: gatePrice,
            chg24: !isNaN(gateChg) ? gateChg : null,
            mcap: null,
            vol24: !isNaN(gateVol) ? gateVol : null,
            cgCirc: null,
            priceBtc: null,
            chg30dBtc: null,
            ratioPeriodLabel: '30d'
        };
    }

    if (logger && typeof logger.log === 'function') {
        logger.log('Economics', 'All GMT market data sources failed.');
    }
    return {
        price: null,
        chg24: null,
        mcap: null,
        vol24: null,
        cgCirc: null,
        priceBtc: null,
        chg30dBtc: null,
        ratioPeriodLabel: '30d'
    };
}

async function fetchGmtTokenomicsHeartbeatData(deps) {
    const { fetchTextGet } = deps;
    const [market, tokHtml, btcPriceFallback] = await Promise.all([
        fetchGmtMarketDataWithFallbacks(deps),
        fetchTextGet('https://gomining.com/tokenomics', 9000),
        fetchLiveBtcPriceUsd(deps)
    ]);

    const parseNum = (raw) => {
        if (!raw) return null;
        const n = parseFloat(String(raw).replace(/[^0-9.]/g, ''));
        return isNaN(n) ? null : n;
    };

    const plainTok = tokHtml ? tokHtml.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '';

    const initialSupply = parseNum(plainTok.match(/([\d,\s]{7,15})\s+Initial emission/i)?.[1]) || 436915240;
    const totalBurned = parseNum(plainTok.match(/([\d,\s]{6,15})\s+Permanently burned/i)?.[1]) || 34638877;
    const weeklyNetBurn = parseNum(plainTok.match(/([\d,\s]{4,12})\s+Average weekly decrease/i)?.[1]) || 201389;
    const dailyMaintTokens = parseNum(plainTok.match(/([\d,\s]{4,12})\s+tokens paid daily for maintenance/i)?.[1]) || 300000;
    const targetSupply = parseNum(plainTok.match(/target supply is set at\s*([\d,\s]{7,15})/i)?.[1]) || 100000000;
    const lockedPct = parseNum(plainTok.match(/(\d+(?:\.\d+)?)\s*%\s+Token supply locked/i)?.[1]) || 33;
    const avgLockMatch = plainTok.match(/(\d+\+?\s*years?(?:,\s*\d+\s*months?)?)\s+Average lock-up period/i);
    const avgLockSummary = avgLockMatch ? `${avgLockMatch[1].trim()} (max 4y)` : '2+ years (max 4y)';

    const { price, chg24, mcap, vol24, cgCirc } = market;

    const currentSupply = Math.max(0, Math.round(initialSupply - totalBurned)) || cgCirc || 402276363;
    const fmtCompactUsd = (v) => v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString()}`);

    const pricePart = price !== null ? `$${price.toFixed(4)}` : 'Unavailable';
    const chgPart = chg24 !== null ? ` (${chg24 >= 0 ? '+' : ''}${chg24.toFixed(1)}% 24h)` : '';
    const mcapPart = mcap !== null ? ` | MCap: ${fmtCompactUsd(mcap)}` : '';
    const priceSummary = `${pricePart}${chgPart}${mcapPart}`;
    const volumeSummary = vol24 !== null ? fmtCompactUsd(vol24) : 'Unavailable';

    const burnedPct = initialSupply > 0 ? ((totalBurned / initialSupply) * 100).toFixed(2) : '7.93';
    const progressDenom = Math.max(1, initialSupply - targetSupply);
    const progressPct = ((totalBurned / progressDenom) * 100).toFixed(1);
    const lockedTokensEst = Math.round(currentSupply * (lockedPct / 100));

    const priceBtc = typeof market.priceBtc === 'number'
        ? market.priceBtc
        : ((price !== null && btcPriceFallback > 0) ? (price / btcPriceFallback) : null);
    const chg30dBtc = market.chg30dBtc;
    const ratioPeriodLabel = market.ratioPeriodLabel || '30d';
    const satsPerGmt = priceBtc !== null ? Math.round(priceBtc * 1e8) : null;

    let rewardSignalSummary = 'Take GMT if 20% maint. buffer is low, else BTC';
    if (chg30dBtc !== null) {
        if (chg30dBtc <= -5) {
            rewardSignalSummary = 'Lean GMT (Cheap vs BTC + 20% Maint. Fuel)';
        } else if (chg30dBtc >= 5) {
            rewardSignalSummary = 'Lean BTC (GMT Strong vs BTC — Stack Sats if Maint. Funded)';
        } else {
            rewardSignalSummary = 'Neutral (Take GMT if Maint. Buffer Low, else BTC)';
        }
    }
    const rewardRateSummary = satsPerGmt !== null
        ? `~${satsPerGmt.toLocaleString()} sats/GMT${chg30dBtc !== null ? ` (${chg30dBtc >= 0 ? '+' : ''}${chg30dBtc.toFixed(1)}% vs BTC ${ratioPeriodLabel})` : ''}`
        : 'Unavailable';

    return {
        priceSummary,
        volumeSummary,
        supplySummary: `${currentSupply.toLocaleString()} GOMINING`,
        burnedSummary: `${Math.round(totalBurned).toLocaleString()} (${burnedPct}% of ${(initialSupply / 1e6).toFixed(1)}M launch)`,
        weeklyBurnSummary: `-${Math.round(weeklyNetBurn).toLocaleString()}/wk avg | Target: ${Math.round(targetSupply / 1e6)}M (${progressPct}% to goal)`,
        maintDemandSummary: `~${Math.round(dailyMaintTokens).toLocaleString()} GOMINING/day`,
        lockedSummary: `${lockedPct}% (~${(lockedTokensEst / 1e6).toFixed(1)}M GOMINING)`,
        avgLockSummary,
        epochSummary: 'Epoch 7+ (Burn-Target Checkpoint)',
        cycleSummary: getNextTuesdayNoonUtcCountdown(),
        mintSplitSummary: '65% Providers / 20% veGOMINING / 10% Gov / 5% Team',
        rewardSignalSummary,
        rewardRateSummary
    };
}

function buildGmtTokenomicsHeartbeatMessage({ db, getConfiguredClanName }, data, utcDate, utcTime) {
    return db.renderTemplate('gmtTokenomicsHeartbeat', {
        utcDate,
        utcTime,
        clanName: getConfiguredClanName(),
        ...data
    });
}

function buildSoloDailyMessage({ db, getConfiguredClanName, buildCompactSoloTable, formatBtcRangeWithSats }, solo, meta = {}) {
    const clanName = meta.clanName || getConfiguredClanName();
    const memberSoloLines = buildCompactSoloTable(solo.members || [], false);

    return db.renderTemplate('soloDailyEstimate', {
        clanName,
        utcDate: meta.utcDate,
        utcTime: meta.utcTime,
        dailySatsPerTH: String(solo.dailySatsPerTH),
        memberCount: String(solo.memberCount),
        clanPower: `${solo.totalPower.toLocaleString()} TH/s`,
        memberSoloLines,
        totalSoloRange: formatBtcRangeWithSats(solo.totalNoDiscountDay, solo.totalFullDiscountDay, 'day')
    });
}

function buildSoloWeeklyMessage({ db, getConfiguredClanName, buildCompactSoloTable, formatBtcRangeWithSats }, solo, meta = {}) {
    const clanName = meta.clanName || getConfiguredClanName();
    const memberSoloLines = buildCompactSoloTable(solo.members || [], true);

    return db.renderTemplate('soloWeeklyEstimate', {
        clanName,
        weekStartDate: meta.weekStartDate,
        weekEndDate: meta.weekEndDate,
        dailySatsPerTH: String(solo.dailySatsPerTH),
        memberCount: String(solo.memberCount),
        clanPower: `${solo.totalPower.toLocaleString()} TH/s`,
        memberSoloLines,
        totalSoloRange: formatBtcRangeWithSats(solo.totalNoDiscountWeek, solo.totalFullDiscountWeek, 'wk')
    });
}

module.exports = {
    getNextTuesdayNoonUtcCountdown,
    fetchLiveBtcPriceUsd,
    fetchLiveDailySatsPerTH,
    fetchBtcNetworkHeartbeatData,
    buildBtcNetworkHeartbeatMessage,
    fetchGmtTokenomicsHeartbeatData,
    buildGmtTokenomicsHeartbeatMessage,
    buildSoloDailyMessage,
    buildSoloWeeklyMessage
};
