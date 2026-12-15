const test = require('node:test');
const assert = require('node:assert/strict');
const { registerIpcHandlers } = require('../src/modules/ipc-handlers');

test('ipc-handlers registers all expected IPC channels and serves config/diagnostics', async () => {
    const handlers = new Map();
    const mockIpcMain = {
        handle(ch, fn) { handlers.set(ch, fn); },
        on(ch, fn) { handlers.set(ch, fn); }
    };

    const mockDb = {
        data: {
            config: { clanName: 'Finding Freedom', templates: { victory: 'win' }, templateDestinations: { victory: 'warzone' }, expirationMinutes: 15 },
            roster: { caspr: { name: 'Caspr', power: 286.88 } },
            diagnostics: { totalAlertsSent: 5 },
            upgradeHistory: [],
            multiplierHistory: [],
            blockHistory: []
        },
        save: () => {},
        getRaffles: () => ({ active: [], scheduled: [], history: [] }),
        getEffectiveLicenseTier: () => 'pro'
    };

    registerIpcHandlers({
        ipcMain: mockIpcMain,
        db: mockDb,
        logger: { setClanId: () => {}, log: () => {}, getFullLog: () => '', getLogFilePath: () => '' },
        liveGameState: { roundNumber: 980300, multiplier: 4 },
        state: { gameView: null, mainWindow: null },
        buildArenaIntelligenceSnapshot: () => ({ roundNumber: 980300 }),
        registerTelegramBotCommands: () => {}
    });

    assert.ok(handlers.size >= 45, `Expected >=45 IPC handlers, got ${handlers.size}`);
    assert.ok(handlers.has('get-config'));
    assert.ok(handlers.has('save-config'));
    assert.ok(handlers.has('get-live-game-status'));
    assert.ok(handlers.has('get-raffles'));
    assert.ok(handlers.has('open-external-url'));

    const cfg = await handlers.get('get-config')();
    assert.equal(cfg.clanName, 'Finding Freedom');

    const saveRes = await handlers.get('save-config')(null, { clanId: '47806' });
    assert.equal(saveRes.ok, true);
    assert.equal(mockDb.data.config.clanId, '47806');
    assert.equal(mockDb.data.config.templates.victory, 'win');
    assert.equal(mockDb.data.config.templateDestinations.victory, 'warzone');
});
