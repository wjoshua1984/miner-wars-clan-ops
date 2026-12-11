const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ClanDatabase = require('../src/database');
const { createArenaIntelEngine } = require('../src/modules/arena-intel');

test('arena-intel tracks pool velocity and builds tactical snapshot', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-arena-'));
    let db = null;
    try {
        db = new ClanDatabase(tmpDir);
        const liveGameState = {
            multiplier: 8,
            roundNumber: 980100,
            roundTimer: '06:15',
            leagueName: 'Horizon VI',
            clanRank: 12,
            clanPower: '8,384.73 TH/s',
            clanPps: 262000,
            gameOdds: 5.0,
            learnedOdds: 5.0,
            winnerSweetSpot: '3.0%–7.0%'
        };
        const engine = createArenaIntelEngine({
            db,
            logger: { log: () => {} },
            liveGameState,
            parseTimerToSeconds: () => 375,
            getConfiguredClanName: () => 'Finding Freedom',
            isConfiguredClan: () => false,
            getTacticalDirective: (m) => `Focus ${m}x`
        });

        const fmt = (n) => `${Math.round(n)}`;
        const t0 = 1700000000000;
        const p1 = engine.updateAndGetPoolVelocityData(980100, 262000, 5.0, 30, 8, fmt, t0);
        assert.equal(p1.color, 'muted');

        engine.updateAndGetPoolVelocityData(980100, 262000, 4.5, 45, 8, fmt, t0 + 15000);
        const p3 = engine.updateAndGetPoolVelocityData(980100, 262000, 4.0, 65, 8, fmt, t0 + 35000);
        assert.ok(p3.pacePerMin > 0);

        const snap = engine.buildArenaIntelligenceSnapshot();
        assert.equal(snap.multiplier, 8);
        assert.equal(snap.roundNumber, 980100);
        assert.ok(snap.target50 > 0 && snap.target80 > snap.target50);
        assert.equal(snap.tacticalEdge.timingSplit.phase, 'Mid Window');
    } finally {
        if (db) db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
