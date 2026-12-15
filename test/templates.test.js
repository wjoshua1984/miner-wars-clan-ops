const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ClanDatabase = require('../src/database');
const templatesMod = require('../src/modules/templates');

test('templates module preserves all 20 default templates and destinations', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-tmpl-'));
    let db = null;
    try {
        db = new ClanDatabase(tmpDir);
        const cfg = db.data.config;
        const expectedKeys = [
            'multiplier', 'victory', 'roundCompleted', 'memberJoin', 'memberLeave',
            'memberRename', 'memberUpgrade', 'dailyBroadcast', 'weeklyLeaderboard',
            'lowestContributors', 'blockEquity', 'soloDailyEstimate', 'soloWeeklyEstimate',
            'btcNetworkHeartbeat', 'gmtTokenomicsHeartbeat', 'recruitmentPost',
            'raffleOpening', 'raffleDailyProgress', 'raffleWeeklyProgress', 'raffleWinners'
        ];
        for (const k of expectedKeys) {
            assert.equal(typeof cfg.templates[k], 'string', `Missing template ${k}`);
            assert.ok(cfg.templates[k].length > 10, `Empty template ${k}`);
            assert.equal(typeof cfg.templateDestinations[k], 'string', `Missing destination ${k}`);
        }
    } finally {
        if (db) db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('mergeWithDefaults preserves custom templates, destinations, and Telegram channel settings', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-tmpl-merge-'));
    try {
        const seed = {
            config: {
                clanName: 'Finding Freedom',
                telegramBotToken: '12345:ABC-DEF',
                telegramChatId: '@ff_main',
                channelMinerWars: '-100111',
                channelGeneralChat: '-100222',
                channelWarzone: '-100333',
                channelSoloEarnings: '-100444',
                channelRaffle: '-100555',
                adminChatId: '-100999',
                expirationMinutes: 60,
                templateDestinations: {
                    victory: 'warzone'
                },
                templates: {
                    victory: 'Custom win #{roundNumber} & more\\nLine 2',
                    multiplier: 'Alert {multiplier}x expires in 60 minutes'
                }
            }
        };
        fs.writeFileSync(path.join(tmpDir, 'clan_ledger.json'), JSON.stringify(seed), 'utf-8');

        db = new ClanDatabase(tmpDir);
        assert.equal(db.data.config.telegramBotToken, '12345:ABC-DEF');
        assert.equal(db.data.config.channelMinerWars, '-100111');
        assert.equal(db.data.config.channelWarzone, '-100333');
        assert.equal(db.data.config.adminChatId, '-100999');
        assert.equal(db.data.config.templateDestinations.victory, 'warzone');
        assert.equal(db.data.config.templateDestinations.multiplier, 'minerWarsUpdates');
        assert.equal(db.data.config.expirationMinutes, 15);
        assert.equal(
            db.data.config.templates.victory,
            'Custom win #{roundNumber} ({multiplier}x) &amp; more\nLine 2'
        );
        assert.equal(
            db.data.config.templates.multiplier,
            'Alert {multiplier}x expires in {expirationMinutes} minutes'
        );
    } finally {
        if (db) db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('renderTemplate interpolates context and strips unhandled placeholders', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-tmpl-render-'));
    let db = null;
    try {
        db = new ClanDatabase(tmpDir);
        db.data.config.clanName = 'Finding Freedom';
        const out = db.renderTemplate('victory', {
            roundNumber: 980001,
            multiplier: 16,
            winnerMemberName: 'Caspr',
            memberPower: '286.88 TH/s'
        });
        assert.ok(out.includes('Round:</b> #980001 (16x)'));
        assert.ok(out.includes('Finding Freedom'));
        assert.ok(out.includes('Caspr with 286.88 TH/s in power!!'));
        assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(out), 'Unhandled placeholder remained');
        assert.equal(typeof templatesMod.sanitizeTemplateString, 'function');
    } finally {
        if (db) db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
