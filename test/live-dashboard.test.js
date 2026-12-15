const test = require('node:test');
const assert = require('node:assert/strict');
const { createLiveDashboardEngine } = require('../src/modules/live-dashboard');

test('live-dashboard formats arena dashboard and tactical edge HTML cleanly', () => {
    const hours = Array.from({ length: 24 }, (_, i) => ({ hour: i, tier: i < 6 ? 'quiet' : (i < 12 ? 'mid' : (i < 18 ? 'whale' : 'empty')) }));
    const mockSnap = {
        multiplier: 16,
        roundNumber: 980200,
        roundTimer: '08:10',
        timerMetaPlain: 'Med 11m • Early',
        leagueName: 'Horizon VI',
        clanRank: 12,
        clanPower: '8,384.73 TH/s',
        livePpsCompact: '262K',
        estPool: 5200000,
        estPoolCompact: '5.2M',
        poolScopeLabel: 'P75 • 5-15m',
        target50Compact: '3.6M',
        target80Compact: '8.4M',
        targetPpsCompact: '156K+',
        gameOddsCompact: '5.0%',
        learnedOddsCompact: '5.0%',
        progressBar: '🟨🟨🟨🟨🟨⬛⬛⬛⬛⬛',
        barLabelPct: '5.0%',
        poolPace: { htmlLine: '🟢 <b>Pool Pace:</b> Steady (+0/min)' },
        deltaOddsPct: 14.5,
        netEvGmt: 2.35,
        boostPlaybook: { signalEmoji: '🟢', signalLabel: '+EV Strike (+2.35 GMT/1M)', boostMixText: 'Target met' },
        tierHitRate: { totalSamples: 10, label: 'Sweet (2-5%)', wins: 3, total: 10, winRatePct: '30.0' },
        rivalSummary: 'Cycle Top:\n  RivalA (10W)\n  2h: Quiet',
        winnerSweetSpot: '3.0%–7.0% (Median 4.5%)',
        directive: 'Focus 16x',
        todayBlocks: 2,
        cycleBlocks: 14,
        tacticalEdge: {
            timingSplit: { phase: 'Mid Window', rec: '⚖️ Power or Instant' },
            pileOn: { count: 1, label: '⚡ 1 Clan Boost Active' },
            whaleHangover: { label: '✅ Normal Pool Cycle' },
            roi: {
                rows: [
                    { multLabel: '16x', boosted: { total: 4, wins: 2, pct: '50' }, conserve: { total: 6, wins: 0, pct: '0' } }
                ]
            },
            heatmap: {
                currentHour: 15,
                hours,
                quietLabel: '<3M',
                midLabel: '3M-8M',
                whaleLabel: '>8M',
                bestLabel: '03 UTC',
                peakLabel: '14 UTC',
                totalSamples: 50
            }
        }
    };

    const engine = createLiveDashboardEngine({
        buildArenaIntelligenceSnapshot: () => mockSnap,
        getConfiguredClanName: () => 'Finding Freedom',
        getLiveDashboardAffiliateAd: () => null
    });

    const dashHtml = engine.buildLiveTelegramDashboardText();
    assert.ok(dashHtml.includes('LIVE ARENA DASHBOARD'));
    assert.ok(dashHtml.includes('Recommended Level 2 Spells'));
    assert.ok(dashHtml.includes('Today 2 | Cycle 14'));

    const edgeHtml = engine.buildLiveTelegramTacticalEdgeText();
    assert.ok(edgeHtml.includes('TACTICAL EDGE &amp; TIMING'));
    assert.ok(edgeHtml.includes('00–05:</code> 🟩🟩🟩🟩🟩🟩'));
    assert.ok(edgeHtml.includes('Boosted 50% (2W/4R)'));
});
