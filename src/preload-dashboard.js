/**
 * Finding Freedom Desktop - Dashboard Preload Bridge
 * Secure contextBridge exposing typed APIs to the local Dashboard GUI.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Config
    getConfig: () => ipcRenderer.invoke('get-config'),
    saveConfig: (cfg) => ipcRenderer.invoke('save-config', cfg),
    getLicenseStatus: () => ipcRenderer.invoke('get-license-status'),
    getOtaStatus: () => ipcRenderer.invoke('get-ota-status'),
    checkOtaUpdates: () => ipcRenderer.invoke('check-ota-updates'),
    applyOtaUpdateNow: () => ipcRenderer.invoke('apply-ota-update-now'),
    setAutoUpdateAlways: (enabled) => ipcRenderer.invoke('set-auto-update-always', enabled),
    onOtaUpdateStatus: (cb) => ipcRenderer.on('ota-update-status', (_e, d) => cb(d)),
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

    // Two-Tier Raffle System
    getRaffles: () => ipcRenderer.invoke('get-raffles'),
    createRaffle: (opts) => ipcRenderer.invoke('create-raffle', opts),
    sendRaffleProgress: (raffleId, kind) => ipcRenderer.invoke('send-raffle-progress', { raffleId, kind }),
    drawRaffleWinners: (raffleId) => ipcRenderer.invoke('draw-raffle-winners', raffleId),
    cancelRaffle: (raffleId) => ipcRenderer.invoke('cancel-raffle', raffleId),

    // Real-Time Events
    onGameStatus: (callback) => ipcRenderer.on('dashboard-game-status', (event, data) => callback(data)),
    onMultiplierAlertFired: (callback) => ipcRenderer.on('dashboard-multiplier-alert-fired', (event, data) => callback(data)),
    onBlockCompleted: (callback) => ipcRenderer.on('dashboard-block-completed', (event, data) => callback(data)),
    onRosterUpdated: (callback) => ipcRenderer.on('dashboard-roster-updated', (event, data) => callback(data)),
    onDiagnosticEvent: (callback) => ipcRenderer.on('dashboard-diagnostic-event', (event, data) => callback(data)),
    onLogEntry: (callback) => ipcRenderer.on('dashboard-log-entry', (event, data) => callback(data)),
    onRafflesUpdated: (callback) => ipcRenderer.on('dashboard-raffles-updated', (event, data) => callback(data))
});
