/**
 * Finding Freedom Desktop - Dashboard Preload Bridge
 * Secure contextBridge exposing typed APIs to the local Dashboard GUI.
 */

const { contextBridge, ipcRenderer } = require('electron');

function safeOn(channel, cb) {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, data) => cb(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('electronAPI', {
    // Config
    getConfig: () => ipcRenderer.invoke('get-config'),
    saveConfig: (cfg) => ipcRenderer.invoke('save-config', cfg),
    getLicenseStatus: () => ipcRenderer.invoke('get-license-status'),
    getOtaStatus: () => ipcRenderer.invoke('get-ota-status'),
    checkOtaUpdates: () => ipcRenderer.invoke('check-ota-updates'),
    applyOtaUpdateNow: () => ipcRenderer.invoke('apply-ota-update-now'),
    setAutoUpdateAlways: (enabled) => ipcRenderer.invoke('set-auto-update-always', enabled),
    onOtaUpdateStatus: (cb) => safeOn('ota-update-status', cb),
    verifyLicenseKey: (licenseKey) => ipcRenderer.invoke('verify-license-key', licenseKey),

    // Live Game State & Telemetry
    getLiveGameStatus: () => ipcRenderer.invoke('get-live-game-status'),
    getAlertStats: () => ipcRenderer.invoke('get-alert-stats'),
    reloadGameView: () => ipcRenderer.invoke('reload-game-view'),
    importGoMiningSession: (rawSession) => ipcRenderer.invoke('import-gomining-session', rawSession),

    // Roster & Ledgers
    getRoster: () => ipcRenderer.invoke('get-roster'),
    getUpgradeHistory: () => ipcRenderer.invoke('get-upgrade-history'),
    getDailyLedger: (dateStr) => ipcRenderer.invoke('get-daily-ledger', dateStr),
    getWeeklyLedger: () => ipcRenderer.invoke('get-weekly-ledger'),
    getLastWeeklyLedger: () => ipcRenderer.invoke('get-last-weekly-ledger'),
    getMultiplierHistory: () => ipcRenderer.invoke('get-multiplier-history'),
    getBlockHistory: () => ipcRenderer.invoke('get-block-history'),

    // Diagnostics & Self-Healing
    getDiagnostics: () => ipcRenderer.invoke('get-diagnostics'),
    generatePatchPrompt: () => ipcRenderer.invoke('generate-patch-prompt'),
    fetchGithubIssues: (force = false) => ipcRenderer.invoke('fetch-github-issues', force),
    submitBugReport: (payload) => ipcRenderer.invoke('submit-bug-report', payload),
    getRunningLogs: () => ipcRenderer.invoke('get-running-logs'),
    openLogFile: () => ipcRenderer.invoke('open-log-file'),
    openScreenshotsFolder: () => ipcRenderer.invoke('open-screenshots-folder'),
    testCaptureScreenshot: () => ipcRenderer.invoke('test-capture-screenshot'),

    // Actions & Tests
    testTelegramChannel: (targetKey) => ipcRenderer.invoke('test-telegram-channel', targetKey),
    testVictoryAlert: () => ipcRenderer.invoke('test-victory-alert'),
    testSendTemplate: (templateKey, customText, destination) => ipcRenderer.invoke('test-send-template', { templateKey, customText, destination }),
    triggerAdminAudit: () => ipcRenderer.invoke('trigger-admin-audit'),
    syncRosterNow: () => ipcRenderer.invoke('sync-roster-now'),
    syncHistoryNow: () => ipcRenderer.invoke('sync-history-now'),
    recoverMissedBlockWin: (payload) => ipcRenderer.invoke('recover-missed-block-win', payload),
    reassignBlockWinner: (payload) => ipcRenderer.invoke('reassign-block-winner', payload),
    getLiveTelegramDashboard: () => ipcRenderer.invoke('get-live-telegram-dashboard'),
    launchLiveTelegramDashboard: (destKey) => ipcRenderer.invoke('launch-live-telegram-dashboard', destKey),
    getLiveTelegramTacticalEdge: () => ipcRenderer.invoke('get-live-telegram-tactical-edge'),
    launchLiveTelegramTacticalEdge: (destKey) => ipcRenderer.invoke('launch-live-telegram-tactical-edge', destKey),
    toggleLiveTelegramTacticalEdge: (enabled, destKey) => ipcRenderer.invoke('toggle-live-telegram-tactical-edge', { enabled, destKey }),
    toggleLiveTelegramDashboard: (enabled, destKey) => ipcRenderer.invoke('toggle-live-telegram-dashboard', { enabled, destKey }),
    switchTab: (tabId) => ipcRenderer.send('switch-view-tab', tabId),
    openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),
    openSetupGuide: () => ipcRenderer.invoke('open-setup-guide'),
    generateSharedBotCode: (clanId) => ipcRenderer.invoke('generate-shared-bot-code', { clanId }),
    checkSharedBotPairing: (clanId, code) => ipcRenderer.invoke('check-shared-bot-pairing', { clanId, code }),

    // Two-Tier Raffle System
    getRaffles: () => ipcRenderer.invoke('get-raffles'),
    createRaffle: (opts) => ipcRenderer.invoke('create-raffle', opts),
    sendRaffleProgress: (raffleId, kind) => ipcRenderer.invoke('send-raffle-progress', { raffleId, kind }),
    drawRaffleWinners: (raffleId) => ipcRenderer.invoke('draw-raffle-winners', raffleId),
    cancelRaffle: (raffleId) => ipcRenderer.invoke('cancel-raffle', raffleId),

    // Real-Time Events
    onGameStatus: (callback) => safeOn('dashboard-game-status', callback),
    onMultiplierAlertFired: (callback) => safeOn('dashboard-multiplier-alert-fired', callback),
    onBlockCompleted: (callback) => safeOn('dashboard-block-completed', callback),
    onRosterUpdated: (callback) => safeOn('dashboard-roster-updated', callback),
    onDiagnosticEvent: (callback) => safeOn('dashboard-diagnostic-event', callback),
    onLogEntry: (callback) => safeOn('dashboard-log-entry', callback),
    onRafflesUpdated: (callback) => safeOn('dashboard-raffles-updated', callback)
});
