/**
 * Arena Intelligence, Pool Velocity & Rival Leaderboard Tracking
 */

function createArenaIntelEngine(deps = {}) {
    const impliedPoolTracker = { roundNumber: 0, samples: [], peakPacePerMin: 0, paceSum: 0, paceCount: 0 };
    const rivalBlockTracker = new Map();
    let hasLoggedRivalInit = false;

    function updateAndGetPoolVelocityData(roundNumber, livePps, gameOdds, elapsedSec, multiplier, fmtCompact, nowMs = Date.now()) {
        const rNum = parseInt(roundNumber, 10) || 0;
        if (rNum !== impliedPoolTracker.roundNumber) {
            if (impliedPoolTracker.roundNumber > 0 && impliedPoolTracker.paceCount > 0) {
                global._lastRoundPaceStats = {
                    round: impliedPoolTracker.roundNumber,
                    peakPacePerMin: impliedPoolTracker.peakPacePerMin || 0,
                    paceSum: impliedPoolTracker.paceSum || 0,
                    paceCount: impliedPoolTracker.paceCount || 0
                };
            }
            impliedPoolTracker.roundNumber = rNum;
            impliedPoolTracker.samples = [];
            impliedPoolTracker.peakPacePerMin = 0;
            impliedPoolTracker.paceSum = 0;
            impliedPoolTracker.paceCount = 0;
        }
        const now = nowMs;
        const odds = Number(gameOdds);
        let sampleAdded = false;
        if (rNum > 0 && livePps > 0 && odds > 0 && odds <= 100) {
            const impliedPool = Math.round(livePps / (odds / 100));
            const last = impliedPoolTracker.samples[impliedPoolTracker.samples.length - 1];
            if (!last || (now - last.ts) >= 5000) {
                impliedPoolTracker.samples.push({ ts: now, poolPps: impliedPool });
                sampleAdded = true;
            }
            while (impliedPoolTracker.samples.length > 0 && (now - impliedPoolTracker.samples[0].ts) > 120000) {
                impliedPoolTracker.samples.shift();
            }
        }
        const arr = impliedPoolTracker.samples;
        if (arr.length < 2 || (arr[arr.length - 1].ts - arr[0].ts) < 20000) {
            return {
                emoji: '⚪',
                color: 'muted',
                text: 'Sampling opening...',
                htmlLine: `⚪ <b>Pool Pace:</b> Sampling opening...`,
                pacePerMin: 0
            };
        }
        const newest = arr[arr.length - 1];
        let baseline = arr[0];
        for (let i = arr.length - 2; i >= 0; i--) {
            if ((newest.ts - arr[i].ts) >= 30000) {
                baseline = arr[i];
                break;
            }
        }
        const dtMin = Math.max(0.33, (newest.ts - baseline.ts) / 60000);
        const pacePerMin = Math.round((newest.poolPps - baseline.poolPps) / dtMin);

        if (sampleAdded && pacePerMin > 0) {
            impliedPoolTracker.peakPacePerMin = Math.max(impliedPoolTracker.peakPacePerMin, pacePerMin);
            impliedPoolTracker.paceSum += pacePerMin;
            impliedPoolTracker.paceCount += 1;
        }

        let positiveSteps = 0;
        const recentSlice = arr.slice(-4);
        for (let i = 1; i < recentSlice.length; i++) {
            if ((recentSlice[i].poolPps - recentSlice[i - 1].poolPps) >= 150000) {
                positiveSteps += 1;
            }
        }
        const isSustainedPush = positiveSteps >= 2;

        const thresh = deps.db.getLearnedPaceThresholds(multiplier);
        if (pacePerMin >= thresh.whaleThresh && (isSustainedPush || pacePerMin >= thresh.whaleThresh * 1.25)) {
            const text = `+${fmtCompact(pacePerMin)}/min — Whale war: Go big or hold`;
            return { emoji: '🔴', color: 'red', text, htmlLine: `🔴 <b>Pool Pace:</b> ${text}`, pacePerMin };
        }
        if (pacePerMin >= thresh.pushThresh && isSustainedPush) {
            const text = `+${fmtCompact(pacePerMin)}/min — Rivals pushing`;
            return { emoji: '🟡', color: 'gold', text, htmlLine: `🟡 <b>Pool Pace:</b> ${text}`, pacePerMin };
        }
        if (pacePerMin >= 900000 && !isSustainedPush) {
            const text = `+${fmtCompact(pacePerMin)}/min — Single boost, quiet ${multiplier}x`;
            return { emoji: '🟢', color: 'green', text, htmlLine: `🟢 <b>Pool Pace:</b> ${text}`, pacePerMin };
        }
        if (elapsedSec >= 120) {
            const sign = pacePerMin >= 0 ? '+' : '-';
            const text = `Flat (${sign}${fmtCompact(Math.abs(pacePerMin))}/min) — Quiet ${multiplier}x window`;
            return { emoji: '🟢', color: 'green', text, htmlLine: `🟢 <b>Pool Pace:</b> ${text}`, pacePerMin };
        }
        const sign = pacePerMin >= 0 ? '+' : '-';
        const text = `Steady (${sign}${fmtCompact(Math.abs(pacePerMin))}/min)`;
        return { emoji: '🟢', color: 'green', text, htmlLine: `🟢 <b>Pool Pace:</b> ${text}`, pacePerMin };
    }

    function updateAndGetPoolVelocity(roundNumber, livePps, gameOdds, elapsedSec, multiplier, fmtCompact, nowMs = Date.now()) {
        return updateAndGetPoolVelocityData(roundNumber, livePps, gameOdds, elapsedSec, multiplier, fmtCompact, nowMs).htmlLine;
    }

    function trackRivalLeaderboardActivity(arr) {
        if (!Array.isArray(arr) || arr.length === 0) return;
        const now = Date.now();
        const twoHoursMs = 2 * 60 * 60 * 1000;
        const sorted = arr
            .filter(e => e && typeof e === 'object' && (e.name || e.clanName || e.clanId || e.id) && !deps.isConfiguredClan(e.clanId ?? e.id, e.name || e.clanName || ''))
            .slice(0, 5);
        if (!hasLoggedRivalInit && sorted.length > 0) {
            hasLoggedRivalInit = true;
            deps.logger.log('Tactical', `[League Rivals] Tracking top ${sorted.length} division rivals: ${sorted.map(e => e.name || e.clanName || e.id).join(', ')}`);
        }
        for (const entry of sorted) {
            const key = String(entry.clanId ?? entry.id ?? entry.name ?? entry.clanName ?? '');
            if (!key) continue;
            const name = String(entry.name || entry.clanName || `Clan #${key}`).trim();
            const bWon = parseInt(entry.blocksWon || entry.blocksCount || entry.wonBlocks || entry.blocks || 0, 10);
            if (isNaN(bWon)) continue;
            let rec = rivalBlockTracker.get(key);
            if (!rec) {
                rec = { name, lastBlocks: bWon, wins: [] };
                rivalBlockTracker.set(key, rec);
            } else {
                rec.name = name;
                if (bWon > rec.lastBlocks) {
                    const delta = Math.min(5, bWon - rec.lastBlocks);
                    for (let k = 0; k < delta; k++) rec.wins.push(now);
                }
                rec.lastBlocks = bWon;
                rec.wins = rec.wins.filter(ts => (now - ts) <= twoHoursMs);
            }
        }
    }

    function getRivalActivitySummary() {
        const stats = deps.db.getWeeklyCycleRivalStats(deps.getConfiguredClanName());
        if (stats.weeklyLeaders.length > 0) {
            const topLines = stats.weeklyLeaders
                .slice(0, 2)
                .map(r => `  ${r.name} (${r.wins}W)`);
            const hotLine = (stats.total2hBlocks > 0 && stats.hot2h.length > 0)
                ? `  2h: ${stats.hot2h[0].name} (${stats.hot2h[0].wins}W)`
                : `  2h: Quiet`;
            return `Cycle Top:\n${topLines.join('\n')}\n${hotLine}`;
        }
        return 'Collecting weekly cycle block winners...';
    }

    function buildArenaIntelligenceSnapshot() {
        const { db, liveGameState, parseTimerToSeconds, getTacticalDirective } = deps;
        const m = liveGameState.multiplier || 1;
        const clanTH = parseFloat(String(liveGameState.clanPower || '8384.73').replace(/[^0-9.]/g, '')) || 8384.73;
        const livePps = (liveGameState.clanPps && liveGameState.clanPps > 50000) ? liveGameState.clanPps : Math.round(clanTH * 31.25);
        const elapsedSec = parseTimerToSeconds(liveGameState.roundTimer);
        const learnedStats = db.getLearnedPoolStats(m, elapsedSec);
        const estPool = Math.max(livePps * 2, liveGameState.estLeaguePoolPps || 0, learnedStats.poolPps);
        const poolScopeLabel = (learnedStats.isTimeStratified && learnedStats.timeBucketLabel) ? `P75 • ${learnedStats.timeBucketLabel}` : 'P75 + Live';
        const target50 = Math.ceil(estPool * Math.LN2);
        const target80 = Math.ceil(estPool * Math.log(5));
        const delta50 = Math.max(0, target50 - livePps);
        const delta80 = Math.max(0, target80 - livePps);
        const today = db.getDailyRecord();
        const week = db.getWeeklyRecord();
        const fmtCompactPps = (val) => {
            const n = Number(val) || 0;
            if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.00$/, '')}B`;
            if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
            if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
            return `${Math.round(n)}`;
        };

        const hasGameOdds = liveGameState.gameOdds !== null && liveGameState.gameOdds !== undefined;
        const hasLearnedOdds = liveGameState.learnedOdds !== null && liveGameState.learnedOdds !== undefined;
        const gameOddsPct = hasGameOdds ? Number(liveGameState.gameOdds) : null;
        const learnedOddsPct = hasLearnedOdds ? Number(liveGameState.learnedOdds) : null;
        const gameOddsCompact = hasGameOdds ? `${gameOddsPct.toFixed(1)}%` : '—';
        const learnedOddsCompact = hasLearnedOdds ? `${learnedOddsPct.toFixed(1)}%` : '—';

        const hasSweetSpot = learnedStats.winnerSampleCount > 0;
        const medNum = parseFloat(learnedStats.medianWinnerOddsPct || learnedStats.avgWinnerOddsPct || 0) || 0;
        const lowThresh = (hasSweetSpot && parseFloat(learnedStats.p25WinnerOddsPct) > 0) ? parseFloat(learnedStats.p25WinnerOddsPct) : 3;
        const highThresh = (hasSweetSpot && parseFloat(learnedStats.p75WinnerOddsPct) >= lowThresh) ? parseFloat(learnedStats.p75WinnerOddsPct) : Math.max(lowThresh, 7);
        const barCurrent = hasLearnedOdds ? learnedOddsPct : (hasGameOdds ? gameOddsPct : 0);
        const medAnchor = medNum > 0 ? medNum : 5;
        let filledCount = 0;
        if (barCurrent > 0) {
            if (barCurrent <= medAnchor) {
                filledCount = Math.max(1, Math.round((barCurrent / medAnchor) * 5));
            } else if (barCurrent <= medAnchor * 2) {
                filledCount = 5 + Math.round(((barCurrent - medAnchor) / medAnchor) * 3);
            } else {
                const topSpan = Math.max(1, 100 - (medAnchor * 2));
                filledCount = 8 + Math.round(Math.min(1, (barCurrent - (medAnchor * 2)) / topSpan) * 2);
            }
            filledCount = Math.max(1, Math.min(10, filledCount));
        }
        const fillColor = barCurrent < lowThresh ? 'red' : (barCurrent <= highThresh ? 'yellow' : 'green');
        const fillBlock = fillColor === 'red' ? '🟥' : (fillColor === 'yellow' ? '🟨' : '🟩');
        const progressBar = fillBlock.repeat(filledCount) + '⬛'.repeat(10 - filledCount);
        const barLabelPct = hasLearnedOdds ? learnedOddsCompact : gameOddsCompact;

        const minTargetPps = Math.ceil(estPool * (lowThresh / 100));
        const targetPpsCompact = fmtCompactPps(minTargetPps) + '+';

        const poolPace = updateAndGetPoolVelocityData(liveGameState.roundNumber, livePps, liveGameState.gameOdds, elapsedSec, m, fmtCompactPps);

        const evBlockGmt1x = parseFloat(db.data?.config?.evBlockGmt1x) || 10;
        const evGmtPer1mPps = parseFloat(db.data?.config?.evGmtPer1mPps) || 1.5;
        const baseShare = estPool > 0 ? (livePps / estPool) : 0;
        const boostedShare = (estPool + 1000000) > 0 ? ((livePps + 1000000) / (estPool + 1000000)) : 0;
        const deltaOddsPct = Math.max(0, (boostedShare - baseShare) * 100);
        const estRewardGmt = evBlockGmt1x * m;
        const netEvGmt = ((boostedShare - baseShare) * estRewardGmt) - evGmtPer1mPps;

        const cal = db.getWinRateCalibration();
        const activeCalKey = barCurrent < 2 ? 'low' : (barCurrent < 5 ? 'sweet' : (barCurrent < 10 ? 'strong' : 'high'));
        const activeCalBucket = cal.buckets[activeCalKey];

        const durStats = db.getRoundDurationStats();
        let timerMetaPlain = '';
        if (durStats.count >= 5) {
            const winPhase = elapsedSec >= durStats.p75Sec ? 'Overdue' : (elapsedSec >= durStats.medianSec ? 'Late window' : (elapsedSec >= 60 ? 'Early' : ''));
            timerMetaPlain = `Med ${durStats.medianStr}${winPhase ? ' • ' + winPhase : ''}`;
        }

        const rivalSummary = getRivalActivitySummary();
        const directive = getTacticalDirective(m);

        const ppsGap = Math.max(0, minTargetPps - livePps);
        const ppsGapCompact = fmtCompactPps(ppsGap);
        let signalEmoji = '🛡️';
        let signalLabel = 'Conserve';
        let signalColor = 'muted';
        if (poolPace.color === 'red') {
            signalEmoji = '🔴';
            signalLabel = 'Hold or Go Big (Whale War)';
            signalColor = 'red';
        } else if (m >= 8 && netEvGmt > 0) {
            signalEmoji = '🟢';
            signalLabel = `+EV Strike (+${netEvGmt.toFixed(2)} GMT/1M)`;
            signalColor = 'green';
        } else if (m === 4 && netEvGmt > 0) {
            signalEmoji = '🟡';
            signalLabel = `+EV Selective (+${netEvGmt.toFixed(2)} GMT/1M)`;
            signalColor = 'gold';
        } else if (livePps >= minTargetPps) {
            signalEmoji = '🟢';
            signalLabel = 'Sweet Spot Met';
            signalColor = 'green';
        } else if (m <= 2 && netEvGmt <= 0) {
            signalEmoji = '🛡️';
            signalLabel = `Conserve (${netEvGmt.toFixed(2)} GMT/1M)`;
            signalColor = 'muted';
        } else {
            signalEmoji = '🟡';
            signalLabel = `${ppsGapCompact} to Sweet Spot`;
            signalColor = 'gold';
        }

        const spellTierHint = m >= 32 ? 'Level 3 Ultra Power / Echo' : (m >= 8 ? 'Level 2 Super Power / Instant' : 'Level 1 Power / Echo');
        let timingHint = '';
        if (durStats.count >= 5) {
            if (elapsedSec < 180) timingHint = ' • Wait past 3m if pool stays quiet';
            else if (elapsedSec >= durStats.medianSec && poolPace.color !== 'red') timingHint = ' • Late window: ideal snipe timing';
        }
        const boostMixText = livePps >= minTargetPps
            ? `Target met (${lowThresh.toFixed(1)}%+ sweet spot) — hold & monitor${timingHint}`
            : `Add +${ppsGapCompact} PPS (${spellTierHint})${timingHint}`;

        const medSec = (durStats.count >= 5 && durStats.medianSec > 0) ? durStats.medianSec : 720;
        let timingPhase = 'Early (0–5m)';
        let timingRec = '⚡ Use Power / Echo (+PPS)';
        let timingColor = 'green';
        let timingDesc = 'Early window: +PPS spells compound across the remaining block time.';
        if (elapsedSec >= medSec) {
            timingPhase = 'Late / Overdue';
            timingRec = '🚀 Use Instant (Flat Score)';
            timingColor = 'gold';
            timingDesc = `Past ${Math.round(medSec / 60)}m median: Instant adds immediate score without waiting for ticks.`;
        } else if (elapsedSec >= 300) {
            timingPhase = 'Mid Window';
            timingRec = '⚖️ Power or Instant';
            timingColor = 'gold';
            timingDesc = 'Mid-round: cast Power if pool stays flat, or hold for a late Instant snipe.';
        }

        const activeBoostCount = (global._activeRoundPool && global._activeRoundPool.round === liveGameState.roundNumber)
            ? (global._activeRoundPool.boostCount || 0)
            : 0;
        const pileOnLabel = activeBoostCount >= 2
            ? `🔥 Clan Pushing Now (${activeBoostCount} Boosts)`
            : (activeBoostCount === 1 ? '⚡ 1 Clan Boost Active' : '🛡️ Conserve / Solo Risk');
        const pileOnColor = activeBoostCount >= 2 ? 'green' : (activeBoostCount === 1 ? 'gold' : 'muted');
        const pileOnDesc = activeBoostCount >= 2
            ? 'Multiple boosts detected this round—stacking now multiplies your collective share.'
            : (activeBoostCount === 1 ? '1 boost detected this round; coordinate before piling in.' : 'No clan boosts detected yet this round.');

        const currR = liveGameState.roundNumber || 0;
        const lastWhale = (db.data?.blockHistory || []).find(b => b && (parseInt(b.multiplier, 10) || 1) >= 16 && b.round && b.round < currR);
        const roundsSinceWhale = lastWhale ? Math.max(1, currR - lastWhale.round) : null;
        const isWhaleCooldown = roundsSinceWhale !== null && roundsSinceWhale <= 3;
        const whaleLabel = isWhaleCooldown
            ? `⏳ Post-${lastWhale.multiplier}x Cooldown (${roundsSinceWhale}R ago)`
            : '✅ Normal Pool Cycle';
        const whaleColor = isWhaleCooldown ? 'purple' : 'muted';
        const whaleDesc = lastWhale
            ? (isWhaleCooldown
                ? `Last whale war (#${lastWhale.round.toLocaleString()} • ${lastWhale.multiplier}x) just ended—big spenders often rest 1–3 rounds.`
                : `${roundsSinceWhale} rounds since last 16x+ war (#${lastWhale.round.toLocaleString()} • ${lastWhale.multiplier}x).`)
            : 'Monitoring for 16x+ whale wars to detect post-war cooldowns.';

        const roiData = db.getBoostedVsConserveRoi();
        const heatmapData = db.getUtcHourHeatmap();

        return {
            multiplier: m,
            roundNumber: liveGameState.roundNumber || 0,
            roundTimer: liveGameState.roundTimer || '—',
            timerMetaPlain,
            leagueName: liveGameState.leagueName || 'Horizon VI',
            clanRank: liveGameState.clanRank || '—',
            clanPower: liveGameState.clanPower || '—',
            clanTH,
            livePps,
            livePpsCompact: fmtCompactPps(livePps),
            estPool,
            estPoolCompact: fmtCompactPps(estPool),
            poolScopeLabel,
            target50,
            target50Compact: fmtCompactPps(target50),
            delta50,
            delta50Compact: delta50 > 0 ? `+${fmtCompactPps(delta50)}` : 'Met',
            target80,
            target80Compact: fmtCompactPps(target80),
            delta80,
            delta80Compact: delta80 > 0 ? `+${fmtCompactPps(delta80)}` : 'Met',
            minTargetPps,
            targetPpsCompact,
            gameOddsPct,
            learnedOddsPct,
            gameOddsCompact,
            learnedOddsCompact,
            barCurrent,
            filledCount,
            fillColor,
            progressBar,
            barLabelPct,
            poolPace,
            deltaOddsPct: Number(deltaOddsPct.toFixed(1)),
            netEvGmt: Number(netEvGmt.toFixed(2)),
            boostPlaybook: {
                signalEmoji,
                signalLabel,
                signalColor,
                ppsGap,
                ppsGapCompact,
                boostMixText
            },
            tierHitRate: {
                totalSamples: cal.totalSamples,
                label: activeCalBucket ? activeCalBucket.label : '',
                wins: activeCalBucket ? activeCalBucket.wins : 0,
                total: activeCalBucket ? activeCalBucket.total : 0,
                winRatePct: activeCalBucket ? activeCalBucket.winRatePct : '0.0'
            },
            rivalSummary,
            winnerSweetSpot: liveGameState.winnerSweetSpot || 'Collecting...',
            directive,
            tacticalEdge: {
                timingSplit: { phase: timingPhase, rec: timingRec, color: timingColor, desc: timingDesc },
                pileOn: { count: activeBoostCount, label: pileOnLabel, color: pileOnColor, desc: pileOnDesc },
                whaleHangover: { isCooldown: isWhaleCooldown, roundsAgo: roundsSinceWhale, label: whaleLabel, color: whaleColor, desc: whaleDesc },
                roi: roiData,
                heatmap: heatmapData
            },
            todayBlocks: today.blocksWon || 0,
            cycleBlocks: week.blocksWon || 0
        };
    }

    return {
        updateAndGetPoolVelocityData,
        updateAndGetPoolVelocity,
        trackRivalLeaderboardActivity,
        getRivalActivitySummary,
        buildArenaIntelligenceSnapshot,
        getImpliedPoolTracker: () => impliedPoolTracker
    };
}

module.exports = { createArenaIntelEngine };
