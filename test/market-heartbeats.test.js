const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ClanDatabase = require('../src/database');
const marketMod = require('../src/modules/market-heartbeats');

test('getNextTuesdayNoonUtcCountdown computes Tuesday 12:00 UTC rollover accurately', () => {
    // Monday 2026-12-07 12:00 UTC -> 1d 0h left
    assert.equal(
        marketMod.getNextTuesdayNoonUtcCountdown(new Date('2026-12-07T12:00:00Z')),
        'Closes Tue 12:00 UTC (1d 0h left)'
    );
    // Tuesday 2026-12-08 11:30 UTC -> 30m left
    assert.equal(
        marketMod.getNextTuesdayNoonUtcCountdown(new Date('2026-12-08T11:30:00Z')),
        'Closes Tue 12:00 UTC (30m left)'
    );
    // Tuesday 2026-12-08 12:00 UTC -> rolls to next Tuesday (7d 0h left)
    assert.equal(
        marketMod.getNextTuesdayNoonUtcCountdown(new Date('2026-12-08T12:00:00Z')),
        'Closes Tue 12:00 UTC (7d 0h left)'
    );
});

test('buildBtcNetworkHeartbeatMessage and buildGmtTokenomicsHeartbeatMessage render templates cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-mkt-'));
    let db = null;
    try {
        db = new ClanDatabase(tmpDir);
        const deps = { db, getConfiguredClanName: () => 'Finding Freedom' };

        const btcMsg = marketMod.buildBtcNetworkHeartbeatMessage(deps, {
            btcPriceUsd: '$95,000 USD',
            difficultySummary: '+2.10% est. in 4.0d (576 blocks)',
            satsImpactSummary: '45.0 → ~44.1 sats/TH post-retarget',
            hashrateCurrent: '780 EH/s (Mid-range)',
            hashrateRange: '720 EH/s valley – 840 EH/s peak',
            blockPaceSummary: '~9m 50s avg (Steady MW rounds)',
            feeEarningsSummary: '+0.045 BTC/block (+1.4% over 3.125 subsidy)',
            mempoolFeeSummary: '12 sat/vB (Low fee pressure)',
            halvingSummary: '~500 days (72,000 blocks to #1,050,000)'
        }, '2026-12-11', '15:00');
        assert.ok(btcMsg.includes('$95,000 USD'));
        assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(btcMsg));

        const gmtMsg = marketMod.buildGmtTokenomicsHeartbeatMessage(deps, {
            priceSummary: '$0.4200 (+3.2% 24h) | MCap: $168.0M',
            volumeSummary: '$12.4M',
            supplySummary: '402,276,363 GOMINING',
            burnedSummary: '34,638,877 (7.93% of 436.9M launch)',
            weeklyBurnSummary: '-201,389/wk avg | Target: 100M (10.3% to goal)',
            maintDemandSummary: '~300,000 GOMINING/day',
            lockedSummary: '33% (~132.8M GOMINING)',
            avgLockSummary: '2+ years (max 4y)',
            epochSummary: 'Epoch 7+ (Burn-Target Checkpoint)',
            cycleSummary: 'Closes Tue 12:00 UTC (4d 21h left)',
            mintSplitSummary: '65% Providers / 20% veGOMINING / 10% Gov / 5% Team',
            rewardSignalSummary: 'Neutral (Take GMT if Maint. Buffer Low, else BTC)',
            rewardRateSummary: '~442 sats/GMT (+1.2% vs BTC 30d)'
        }, '2026-12-11', '15:00');
        assert.ok(gmtMsg.includes('$0.4200'));
        assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(gmtMsg));
    } finally {
        if (db) db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('fetchGmtTokenomicsHeartbeatData falls back to CoinGecko simple and CoinPaprika when primary fails', async () => {
    const fakeHttps = {
        get: (_url, _opts, cb) => {
            const EventEmitter = require('events');
            const res = new EventEmitter();
            process.nextTick(() => {
                res.emit('data', JSON.stringify({ data: { amount: '100000' } }));
                res.emit('end');
            });
            cb(res);
            return { on: () => {} };
        }
    };
    const fakeDb = { data: { config: { btcPriceUsd: 100000 } } };

    // 1. Primary CoinGecko fails -> CoinGecko simple succeeds
    const resSimple = await marketMod.fetchGmtTokenomicsHeartbeatData({
        db: fakeDb,
        https: fakeHttps,
        fetchTextGet: async () => '',
        fetchJsonGet: async (url) => {
            if (url.includes('/coins/gmt-token')) return null;
            if (url.includes('/simple/price')) {
                return {
                    'gmt-token': {
                        usd: 0.34,
                        usd_market_cap: 136500000,
                        usd_24h_vol: 11200000,
                        usd_24h_change: 1.5,
                        btc: 0.0000034
                    }
                };
            }
            return null;
        }
    });
    assert.equal(resSimple.priceSummary, '$0.3400 (+1.5% 24h) | MCap: $136.5M');
    assert.equal(resSimple.volumeSummary, '$11.2M');
    assert.equal(resSimple.rewardRateSummary, '~340 sats/GMT');

    // 2. Both CoinGecko endpoints fail -> CoinPaprika succeeds + computes sats/GMT from BTC price
    const resPaprika = await marketMod.fetchGmtTokenomicsHeartbeatData({
        db: fakeDb,
        https: fakeHttps,
        fetchTextGet: async () => '',
        fetchJsonGet: async (url) => {
            if (url.includes('coingecko.com')) return null;
            if (url.includes('coinpaprika.com')) {
                return {
                    total_supply: 404266808,
                    quotes: {
                        USD: {
                            price: 0.35,
                            volume_24h: 3100000,
                            market_cap: 141500000,
                            percent_change_24h: -0.4
                        }
                    }
                };
            }
            return null;
        }
    });
    assert.equal(resPaprika.priceSummary, '$0.3500 (-0.4% 24h) | MCap: $141.5M');
    assert.equal(resPaprika.volumeSummary, '$3.1M');
    assert.equal(resPaprika.rewardRateSummary, '~350 sats/GMT');
});
