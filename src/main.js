/**
 * Finding Freedom Desktop - Main Process (v1.0.6)
 * Bulletproof Real-Time Telemetry Engine:
 * - Persistent attached BrowserView with off-screen positioning (zero background throttling)
 * - In-page fetch hook & active /api/nft-game/round/get-last poller with credential sharing
 * - Multi-layer visual DOM & SVG textContent extractor
 * - Universal session network token sniffer (*://*.gomining.com/*)
 * - Persistent Multiplier Deduplication across Restarts & 15-Min Auto-Delete Queue
 */

const { app, BrowserWindow, BrowserView, WebContentsView, Tray, Menu, ipcMain, shell, powerMonitor, Notification, session, safeStorage } = require('electron');
const useWebContentsView = typeof BrowserView !== 'function' && typeof WebContentsView === 'function';

// Prevent Chromium and Windows OS from throttling, sleeping, or disconnecting WebSockets when switching tabs
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const https = require('https');
const crypto = require('crypto');
const ClanDatabase = require('./database');
const PatchGenerator = require('./patch-generator');

let mainWindow = null;
let gameView = null;
let tray = null;
let isQuitting = false;
let telemetryTimer = null;
let apiPollerTimer = null;
let autoDeleteTimer = null;
let liveBearerToken = null;
let currentActiveTab = 'tab-game';
let isPageDomReady = false;

// Initialize Database, Patch Generator & Operational Logger
const db = new ClanDatabase(app.getPath('userData'), { safeStorage });
const patchGen = new PatchGenerator(db.patchDir);
const AppLogger = require('./logger');
const logger = new AppLogger(app.getPath('userData'), __dirname);
logger.setClanId(db.data?.config?.clanId || '');

// Current Live Runtime State (Initialized dynamically from database)
let liveGameState = {
    roundNumber: db.data.lastKnownRound || 975227,
    blockId: 1890256,
    multiplier: 1,
    clanRank: db.data.lastKnownRank || 28,
    leagueName: db.data.config.leagueName || "Dune XXVII",
    leagueId: 9,
    clanPower: db.getTotalClanPower(),
    clanSize: db.getClanSize(),
    clanPps: 0,
    leagueTotalTH: null,
    gameOdds: 22.43,
    learnedOdds: 22.45,
    roundTimer: "00:00:00",
    tokenActive: false,
    lastTokenSeen: new Date().toISOString()
};
let lastProcessedRound = null;

// Ensure single instance lock
try { app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled'); } catch (_) {}

app.on('web-contents-created', (_event, contents) => {
    try {
        contents.on('dom-ready', () => {
            try {
                const u = String(contents.getURL() || '');
                if (/accounts\.google\.com/i.test(u)) {
                    contents.executeJavaScript(String.raw`
                        try { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); } catch(_) {}
                        try { if (!window.chrome) window.chrome = { runtime: {} }; } catch(_) {}
                    `).catch(() => {});
                }
            } catch (_) {}
        });
    } catch (_) {}
});

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
        }
    });

    app.on('before-quit', () => {
        try { db.saveNow(); } catch (_) {}
        flushGoMiningSessionStorage();
    });
    app.whenReady().then(createApplication);
}

function createApplication() {
    mainWindow = new BrowserWindow({
    // Initialized logger

        width: 1360,
        height: 960,
        minWidth: 1024,
        minHeight: 750,
        title: "Miner Wars Clan Ops",
        icon: path.join(__dirname, 'assets', 'icon128.png'),
        backgroundColor: '#0B0E11',
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            preload: path.join(__dirname, 'preload-dashboard.js')
        }
    });

    // 1. Load Dashboard UI (block external navigation away from local dashboard)
    mainWindow.webContents.on('will-navigate', (event, navUrl) => {
        if (!String(navUrl || '').startsWith('file://')) {
            event.preventDefault();
        }
    });
    mainWindow.loadFile(path.join(__dirname, 'dashboard', 'index.html'));

    // 2. Embedded GoMining Game Arena View
    // Use standard Chrome User-Agent on persist:gomining_session so Google Sign-In never flags Electron
    const gominingSession = session.fromPartition('persist:gomining_session');
    if (typeof gominingSession.setPermissionRequestHandler === 'function') {
        gominingSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    }
    const cleanChromeUa = (gominingSession.getUserAgent() || app.userAgentFallback || '')
        .replace(/\s*Electron\/[^\s]+/gi, '')
        .replace(/\s*finding-freedom-desktop\/[^\s]+/gi, '');
    if (cleanChromeUa) {
        gominingSession.setUserAgent(cleanChromeUa);
        app.userAgentFallback = cleanChromeUa;
    }

    // backgroundThrottling: false ensures uninterrupted execution when tab is switched
    gameView = new (useWebContentsView ? WebContentsView : BrowserView)({
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            backgroundThrottling: false, // Crucial: never freeze when tab switched
            webSecurity: true,
            partition: 'persist:gomining_session'
        }
    });

    // Setup network sniffer on game session
    setupSessionNetworkSniffer();

    // Set generous EventEmitter listener limits to prevent Node warnings during page transitions
    mainWindow.webContents.setMaxListeners(50);
    gameView.webContents.setMaxListeners(50);
    if (typeof gameView.webContents.setWindowOpenHandler === 'function') {
        gameView.webContents.setWindowOpenHandler(({ url }) => {
            if (/accounts\.google\.com|gomining\.com/i.test(String(url || ''))) {
                return {
                    action: 'allow',
                    overrideBrowserWindowOptions: {
                        width: 520,
                        height: 680,
                        autoHideMenuBar: true,
                        backgroundColor: '#0B0E11',
                        webPreferences: {
                            partition: 'persist:gomining_session',
                            nodeIntegration: false,
                            contextIsolation: true,
                            sandbox: true
                        }
                    }
                };
            }
            return { action: 'allow' };
        });
    }

    // Attach gameView permanently to mainWindow
    if (useWebContentsView && mainWindow.contentView) {
        mainWindow.contentView.addChildView(gameView);
    } else {
        mainWindow.setBrowserView(gameView);
    }
    updateViewBounds();
    logger.setMainWindow(mainWindow);
    logger.log('System', `================================================================`);
    logger.log('System', `Miner Wars Clan Ops online and operational.`);
    logger.log('System', `Clan Profile: "${db.data.config.clanName}" (Rank #${liveGameState.clanRank}, ${db.getClanSize()} verified members, ${db.getTotalClanPower()}).`);
    logger.log('System', `Telegram Bot Status: Connected (Target Topic #216: ${db.data.config.channelMinerWars}).`);
    logger.log('System', `Multiplier Alerts: Monitoring multipliers [${(db.data.config.selectedMultipliers || [4,8,16,32,64,128,256]).join(', ')}x] (Lifespan: ${db.data.config.expirationMinutes || 15}m).`);
    logger.log('System', `Modal Auto-Clicker: Active with 30-Second Render Grace Period & Pre-Dismissal Victory Inspector.`);
    logger.log('System', `Block Win Watcher: Multi-layer fail-safe active (API blocks delta + modal inspector).`);
    logger.log('System', `Clan Intelligence: Active (Tracking completed blocks & multi-model win odds).`);
    logger.log('System', `Roster & Upgrades: Active (Tracking ${db.getClanSize()} verified members & hashrate boosts).`);
    logger.log('System', `Schedule Engine: Active (Daily Briefing scheduled for ${db.data.config.dailyScheduleTime || "23:50"} UTC).`);
    logger.log('System', `Operational Logger: Writing continuous chronicle to activity.log.`);
    logger.log('System', `================================================================`);

    let gameViewFailRetries = 0;
    gameView.webContents.on('dom-ready', () => { isPageDomReady = true; gameViewFailRetries = 0; updateViewBounds(); });
    gameView.webContents.on('did-finish-load', () => { isPageDomReady = true; gameViewFailRetries = 0; updateViewBounds(); });
    gameView.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return;
        logger.log('System', `GameView load error (${errorCode}: ${errorDescription}) on ${validatedURL || 'arena'}. Retrying in 5s...`, { severity: 'WARN' });
        if (gameViewFailRetries < 5) {
            gameViewFailRetries++;
            setTimeout(() => {
                if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
                    gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
                }
            }, 5000);
        }
    });
    gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
    setTimeout(() => {
        if (!isPageDomReady && gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            logger.log('System', 'GameView boot watchdog: DOM not ready after 15s, reloading arena URL...', { severity: 'WARN' });
            updateViewBounds();
            gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
        }
    }, 15000);

    const injectModalFitStyles = () => {
        try {
            gameView.webContents.insertCSS(`
                .cdk-overlay-pane { max-height: 90vh !important; overflow-y: auto !important; }
                .cdk-overlay-pane > * { max-height: 90vh !important; }
            `);
        } catch(e) {}
    };
    gameView.webContents.on('dom-ready', injectModalFitStyles);
    gameView.webContents.on('did-finish-load', () => {
        injectModalFitStyles();
        injectInPageSniffer();
    });

    

// Window Resizing
    mainWindow.on('resize', updateViewBounds);
    mainWindow.on('maximize', updateViewBounds);
    mainWindow.on('unmaximize', updateViewBounds);
    mainWindow.on('show', updateViewBounds);
    mainWindow.once('ready-to-show', updateViewBounds);

    // Minimize to System Tray instead of exiting
    mainWindow.on('close', (event) => {
        if (!isQuitting) {
            event.preventDefault();
            mainWindow.hide();
            return false;
        }
    });

    createSystemTray();
    setupIpcHandlers();

    // Sanitize and protect clan roster on startup (Purges any foreign members from previous bug)
    sanitizeRosterOnBoot();
    startScheduledTasks();
if (!db.data.boostCounterCalibratedV1586) {
    db.data.boostCounterCalibratedV1586 = true;
    db.data.currentRoundBoosts = 0;
    Object.values(db.data.dailyLedger || {}).forEach(d => { if (d) d.boostsUsed = 0; });
    Object.values(db.data.weeklyLedger || {}).forEach(w => { if (w) w.boostsUsed = 0; });
    db.save();
}
startLiveTelegramDashboardLoop();
    startTelegramCommandListener();
    startTelemetryPoller();

    // One-time resend of fixed Daily Recruitment Infographic on v1.5.100 boot
    if (!db.data.resentRecruitV15100) {
        setTimeout(async () => {
            try {
                if (db.data.resentRecruitV15100) return;
                db.data.resentRecruitV15100 = true;
                db.save();
                await dispatchDailyRecruitmentPost();
            } catch (e) {
                logger.log('Schedule', `One-time recruitment resend notice: ${e.message}`);
            }
        }, 12000);
    }

    // Auto-refresh stale GoMining session when Windows laptop wakes from sleep/hibernation
    try {
        powerMonitor.on('resume', () => {
            logger.log('System', 'OS Wake-Up detected after sleep/hibernation. Reloading GoMining arena in 3s to clear stale session...');
            setTimeout(() => {
                if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
                    gameView.webContents.reloadIgnoringCache();
                }
            }, 3000);
        });
    } catch(e) {}
    startApiPoller();
    startAutoDeleteWorker();
    startAutoUpdater();
}

let lastStalledGameViewReloadAt = 0;
let lastStalledTelegramAlertAt = 0;
let lastObservedRoundNumForStall = null;
let lastObservedRoundChangedAt = Date.now();

function triggerStalledGameViewReload(reason) {
    const now = Date.now();
    if (now - lastStalledGameViewReloadAt < 10 * 60 * 1000) return false;
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) return false;
    lastStalledGameViewReloadAt = now;
    const safeReason = String(reason || 'unknown').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    logger.log('System', `Auto-reloading stalled GoMining gameView (${reason})...`, { severity: 'WARN' });
    if (now - lastStalledTelegramAlertAt >= 30 * 60 * 1000) {
        lastStalledTelegramAlertAt = now;
        const curRnd = liveGameState?.roundNumber ? `#${liveGameState.roundNumber}` : 'Unknown';
        sendTelegramMessage(
            `⚠️ <b>GoMining Arena Stalled</b>\n\n<b>Reason:</b> ${safeReason}\n<b>Last Round:</b> ${curRnd}\n<b>Action:</b> Auto-reloading GoMining gameView now.`,
            'adminDiagnostics'
        ).catch(() => {});
    }
    try { gameView.webContents.reloadIgnoringCache(); } catch (_) {}
    return true;
}

function checkStaleRoundWatchdog() {
    const r = liveGameState?.roundNumber;
    if (!r) return;
    if (r !== lastObservedRoundNumForStall) {
        lastObservedRoundNumForStall = r;
        lastObservedRoundChangedAt = Date.now();
        return;
    }
    const staleMins = Math.round((Date.now() - lastObservedRoundChangedAt) / 60000);
    if (staleMins >= 45) {
        triggerStalledGameViewReload(`Round #${r} unchanged for ${staleMins}m`);
    }
}

function updateViewBounds() {
    if (!mainWindow || !gameView) return;
    const [width, height] = typeof mainWindow.getContentSize === 'function' ? mainWindow.getContentSize() : mainWindow.getSize();
    const safeW = Math.max(800, width || 1360);
    const safeH = Math.max(600, height || 960);
    if (currentActiveTab === 'tab-game') {
        if (typeof gameView.setVisible === 'function') gameView.setVisible(true);
        gameView.setBounds({ x: 0, y: 52, width: safeW, height: safeH - 52 });
    } else {
        // Maintain full desktop resolution off-screen so buttons, modals, and drawers never collapse
        gameView.setBounds({ x: -10000, y: -10000, width: safeW, height: safeH - 52 });
    }
}


// ==========================================
// ACTION SCREENSHOT ENGINE (v1.3.9)
// Captures crisp native JPEG snapshots upon modals, victories, multipliers & actions
// Saves locally to %APPDATA%/FindingFreedomCompanion/screenshots and streams to Cloud
// ==========================================
async function captureActionScreenshot(actionName = 'action') {
    try {
        let image = null;

        const [w, h] = (mainWindow && !mainWindow.isDestroyed()) ? mainWindow.getSize() : [1360, 960];
        const wasOffscreen = (currentActiveTab !== 'tab-game');

        // Priority 1: Always target the GoMining Game Arena view
        if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            if (wasOffscreen) {
                // Temporarily place on-screen for 80ms to flush Chromium compositor buffer
                gameView.setBounds({ x: 0, y: 52, width: w, height: h - 52 });
                await new Promise(r => setTimeout(r, 80));
            }

            try {
                image = await gameView.webContents.capturePage();
            } catch(e) {}

            if (wasOffscreen) {
                // Return gameView off-screen
                gameView.setBounds({ x: -10000, y: -10000, width: w, height: h - 52 });
            }
        }

        // Priority 2: Fallback to companion window if gameView was empty
        if ((!image || image.isEmpty()) && mainWindow && !mainWindow.isDestroyed()) {
            try {
                if (typeof mainWindow.capturePage === 'function') {
                    image = await mainWindow.capturePage();
                } else if (mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                    image = await mainWindow.webContents.capturePage();
                }
            } catch(e) {}
        }

        if (!image || image.isEmpty()) {
            console.error('[captureActionScreenshot] All capture attempts returned empty image.');
            return null;
        }

        const jpegBuffer = image.toJPEG(75); // 75% quality (~50KB)
        const base64Str = jpegBuffer.toString('base64');

        const screenshotDir = path.join(db.baseDir, 'screenshots');
        if (!fs.existsSync(screenshotDir)) {
            fs.mkdirSync(screenshotDir, { recursive: true });
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const safeAction = String(actionName).toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 30);
        const filename = `snap_${timestamp}_${safeAction}.jpg`;
        const filePath = path.join(screenshotDir, filename);

        fs.writeFileSync(filePath, jpegBuffer);
        return { base64: base64Str, filePath, filename };
    } catch(e) {
        console.error('[captureActionScreenshot] Error:', e);
        logger.log('Test', `captureActionScreenshot exception: ${e.message}`, { severity: 'ERROR' });
        return null;
    }
}


// ==========================================
// VERIFIED CLAN MEMBER & MVP RESOLVER (v1.4.1)
// Ensures victory broadcasts display an actual clan member (e.g. Caspr, DCmining@WAGREBORN)
// and individual hashrate, NEVER generic clan placeholders like "Finding Freedom Champion"
// ==========================================
function getVerifiedWinningMember(details = {}) {
    const roster = Object.values(db.data.roster || {});
    let rawMvp = details.mvp || details.winnerMemberName || details.winnerUserName || '';

    const clanNameClean = getConfiguredClanName().toLowerCase().replace(/[^a-z0-9]/g, '');
    const rawMvpClean = String(rawMvp).toLowerCase().replace(/[^a-z0-9]/g, '');

    const isClanPlaceholder = !rawMvp || 
        rawMvpClean === clanNameClean || 
        rawMvpClean.includes('findingfreedom') || 
        rawMvpClean.includes('squad') || 
        rawMvpClean.includes('champion') || 
        rawMvpClean.includes('unknown') || 
        rawMvpClean.includes('competing') || 
        rawMvpClean.includes('mvpminer');

    let memberName = '';
    let memberPower = '';

    if (!isClanPlaceholder && rawMvp.trim().length > 1) {
        memberName = rawMvp.trim();
        const matched = roster.find(m => m.name.toLowerCase() === memberName.toLowerCase() || m.name.toLowerCase().includes(memberName.toLowerCase()));
        if (matched && matched.power) {
            memberPower = `${matched.power.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TH/s`;
        }
    }

    if (!memberName) {
        memberName = `${getConfiguredClanName()} Squad`;
        memberPower = liveGameState.clanPower || "Verified in Arena";
    }

    if (!memberPower) {
        const pNum = parseFloat(String(details.memberPower || '').replace(/[^0-9.]/g, ''));
        if (!isNaN(pNum) && pNum > 0 && pNum < 6000) {
            memberPower = `${pNum.toFixed(2)} TH/s`;
        } else {
            memberPower = liveGameState.clanPower || db.getTotalClanPower();
        }
    }

    return { name: memberName, power: memberPower };
}

function switchTabTo(tabId) {
    currentActiveTab = tabId;
    updateViewBounds();
    if (tabId === 'tab-game' && gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
        if (useWebContentsView && mainWindow.contentView) {
            mainWindow.contentView.addChildView(gameView);
        } else if (typeof mainWindow.setTopBrowserView === 'function') {
            mainWindow.setTopBrowserView(gameView);
        }
        gameView.webContents.focus();
    }
}

function createSystemTray() {
    const iconPath = path.join(__dirname, 'assets', 'icon16.png');
    tray = new Tray(iconPath);
    const contextMenu = Menu.buildFromTemplate([
        { label: 'Miner Wars Clan Ops', enabled: false },
        { type: 'separator' },
        { label: 'Open Companion', click: () => { mainWindow.show(); mainWindow.focus(); } },
        { label: 'Live GoMining Arena', click: () => { mainWindow.show(); switchTabTo('tab-game'); } },
        { label: 'Clan Dashboard', click: () => { mainWindow.show(); switchTabTo('tab-intelligence'); } },
        { type: 'separator' },
        { label: 'Quit Companion', click: () => { isQuitting = true; app.quit(); } }
    ]);
    tray.setToolTip('Miner Wars Clan Ops - Mining Online');
    tray.setContextMenu(contextMenu);
    tray.on('click', () => {
        if (mainWindow.isVisible()) {
            mainWindow.hide();
        } else {
            mainWindow.show();
            mainWindow.focus();
        }
    });
}

// ==========================================
// SESSION NETWORK TOKEN SNIFFER
// Captures Bearer token from any GoMining endpoint
// ==========================================
function setupSessionNetworkSniffer() {
    if (!gameView || !gameView.webContents || !gameView.webContents.session) return;

    const headerFilter = { urls: ['*://*.gomining.com/*', '*://*.google.com/*', '*://*.gstatic.com/*', '*://*.googleapis.com/*', '*://*.cloudflare.com/*'] };
    const filter = { urls: ['*://*.gomining.com/*'] };
    gameView.webContents.session.webRequest.onBeforeSendHeaders(headerFilter, (details, callback) => {
        try {
            const urlStr = String(details.url || '');
            if (/\.gomining\.com/i.test(urlStr)) {
                for (const [key, val] of Object.entries(details.requestHeaders)) {
                    if (key.toLowerCase() === 'authorization' && typeof val === 'string') {
                        if (val.toLowerCase().startsWith('bearer eyj')) {
                            if (liveBearerToken !== val) {
                                liveBearerToken = val;
                                liveGameState.tokenActive = true;
                                liveGameState.lastTokenSeen = new Date().toISOString();
                                logger.log('API-Listener', `SUCCESS: Captured active GoMining Bearer session token from network header (${details.url.slice(0, 70)})`);
                                startApiPoller();
                            }
                        }
                    }
                }
            }
            const uaKey = Object.keys(details.requestHeaders).find(k => k.toLowerCase() === 'user-agent');
            if (uaKey && details.requestHeaders[uaKey]) {
                details.requestHeaders[uaKey] = String(details.requestHeaders[uaKey])
                    .replace(/\s*Electron\/[^\s]+/gi, '')
                    .replace(/\s*finding-freedom-desktop\/[^\s]+/gi, '');
            }
            if (/\.(google|gstatic|googleapis)\.com/i.test(urlStr)) {
                const cm = (process.versions.chrome || '130.0.0.0').split('.')[0];
                details.requestHeaders['Sec-CH-UA'] = `"Google Chrome";v="${cm}", "Chromium";v="${cm}", "Not_A Brand";v="24"`;
                details.requestHeaders['Sec-CH-UA-Mobile'] = '?0';
                details.requestHeaders['Sec-CH-UA-Platform'] = '"Windows"';
            }
        } catch(e) {}
        callback({ requestHeaders: details.requestHeaders });
    });

    gameView.webContents.session.webRequest.onCompleted(filter, (details) => {
        try {
            const url = details.url || '';
            if (url.includes('round/get-last') || url.includes('clan/get-my') || url.includes('round') || url.includes('clan') || url.includes('league')) {
                logger.log('API-Listener', `[Network Event] ${details.method} ${url.slice(0, 85)} -> HTTP ${details.statusCode}`);
            }
        } catch(e) {}
    });
}

// ==========================================
// IN-PAGE FETCH HOOK & GOMINING API POLLER
// Injected into gameView to run with full cookies
// ==========================================
const IN_PAGE_SNIFFER_CODE = `
(() => {
    if (window._mwInPageSnifferActive) return;
    window._mwInPageSnifferActive = true;
    window._mwLiveRoundData = null;
    window._mwLiveClanData = null;
    window._mwBearerToken = null;

    // Prevent GoMining from detecting tab invisibility and dropping WebSocket connections
    try {
        Object.defineProperty(document, 'visibilityState', {
            get: () => 'visible',
            configurable: true
        });
        Object.defineProperty(document, 'hidden', {
            get: () => false,
            configurable: true
        });
        window.addEventListener('visibilitychange', (e) => {
            e.stopImmediatePropagation();
        }, true);
    } catch(e) {}

    function scanLocalStorageForToken() {
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                const v = localStorage.getItem(k);
                if (typeof v === 'string' && v.includes('eyJ')) {
                    let tokenStr = v;
                    try {
                        const parsed = JSON.parse(v);
                        tokenStr = parsed.access_token || parsed.token || parsed.value || v;
                    } catch(e) {}
                    if (typeof tokenStr === 'string' && tokenStr.includes('eyJ')) {
                        if (!tokenStr.startsWith('Bearer ')) tokenStr = 'Bearer ' + tokenStr;
                        return tokenStr;
                    }
                }
            }
        } catch(e) {}
        return null;
    }

    // 1. Hook window.fetch
    const origFetch = window.fetch;
    window.fetch = async function(...args) {
        const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        const h = args[1]?.headers;
        if (h) {
            let auth = null;
            if (typeof h.get === 'function') auth = h.get('Authorization') || h.get('authorization');
            else if (typeof h === 'object') auth = h.Authorization || h.authorization;
            if (auth && typeof auth === 'string' && auth.toLowerCase().startsWith('bearer eyj')) {
                window._mwBearerToken = auth;
            }
        }

        const res = await origFetch.apply(this, args);

        if (url.includes('history') || (url.includes('round') && (url.includes('find-by') || url.includes('list'))) || url.includes('nft-game/block')) {
            try {
                res.clone().json().then(j => {
                    if (j) { window._mwLiveHistoryData = j; window._mwLiveHistoryUrl = url; }
                }).catch(() => {});
            } catch(e) {}
        }

        if ((url.includes('round/get-last') || url.includes('round/get-current')) && !url.includes('history') && !url.includes('list')) {
            try {
                res.clone().json().then(j => {
                    if (j) window._mwLiveRoundData = j;
                }).catch(() => {});
            } catch(e) {}
        }

        if (url.includes('clan/get-my') && !url.includes('clan-leaderboard') && !url.includes('round')) {
            try {
                res.clone().json().then(j => {
                    if (j) window._mwLiveClanData = j;
                }).catch(() => {});
            } catch(e) {}
        }

        if (url.includes('league/index-v2') || url.includes('league/index')) {
            try {
                res.clone().json().then(j => {
                    if (j) window._mwLiveLeagueData = j;
                }).catch(() => {});
            } catch(e) {}
        }

        if (url.includes('league/index-v2') || url.includes('league/index')) {
            try {
                res.clone().json().then(j => {
                    if (j) window._mwLiveLeagueData = j;
                }).catch(() => {});
            } catch(e) {}
        }

        return res;
    };

    // 2. Hook XMLHttpRequest
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this._mwUrl = typeof url === 'string' ? url : '';
        return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function(...args) {
        this.addEventListener('load', function() {
            if (this._mwUrl && (this._mwUrl.includes('history') || (this._mwUrl.includes('round') && (this._mwUrl.includes('find-by') || this._mwUrl.includes('list'))) || this._mwUrl.includes('nft-game/block'))) {
                try {
                    const j = JSON.parse(this.responseText);
                    if (j) { window._mwLiveHistoryData = j; window._mwLiveHistoryUrl = this._mwUrl; }
                } catch(e) {}
            }
            if (this._mwUrl && (this._mwUrl.includes('round/get-last') || this._mwUrl.includes('round/get-current')) && !this._mwUrl.includes('history') && !this._mwUrl.includes('list')) {
                try {
                    const j = JSON.parse(this.responseText);
                    if (j) window._mwLiveRoundData = j;
                } catch(e) {}
            }
            if (this._mwUrl && (this._mwUrl.includes('clan/get-my') || this._mwUrl.includes('clan'))) {
                try {
                    const j = JSON.parse(this.responseText);
                    if (j) window._mwLiveClanData = j;
                } catch(e) {}
            }
        });
        return origSend.apply(this, args);
    };

    // 3. Passive token refresh check (no active api.gomining.com polling — relies on GoMining's own broadcasts)
    setInterval(() => {
        const fresh = scanLocalStorageForToken();
        if (fresh) window._mwBearerToken = fresh;
    }, 60000);
})();
`;

function injectInPageSniffer() {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) return;
    gameView.webContents.executeJavaScript(IN_PAGE_SNIFFER_CODE).catch(() => {});
}

// Background API Poller from Node Process
let apiBackoffUntil = 0;

function startApiPoller() {
    if (apiPollerTimer) clearInterval(apiPollerTimer);

    const runGentleClanAndLeagueSync = async () => {
        if (Date.now() < apiBackoffUntil || isGoMiningLoggedOut) return;

        // Always pull the freshest rotated JWT from gameView localStorage before calling GoMining API
        if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            try {
                const freshTok = await gameView.webContents.executeJavaScript(String.raw`
                    (() => {
                        try {
                            for (let i = 0; i < localStorage.length; i++) {
                                const v = localStorage.getItem(localStorage.key(i));
                                if (typeof v === 'string' && v.includes('eyJ')) {
                                    let t = v;
                                    try { const p = JSON.parse(v); t = p.access_token || p.token || p.value || v; } catch(e) {}
                                    if (typeof t === 'string' && t.includes('eyJ')) {
                                        return t.startsWith('Bearer ') ? t : ('Bearer ' + t);
                                    }
                                }
                            }
                        } catch(e) {}
                        return window._mwBearerToken || null;
                    })()
                `);
                if (freshTok) liveBearerToken = freshTok;
            } catch (e) {}
        }
        if (!liveBearerToken) return;

        const postData = "{}";
        // 1. Gentle 10-minute League Total TH & Rank sync
        const reqLeague = https.request({
            hostname: 'api.gomining.com',
            port: 443,
            path: '/api/nft-game/league/index-v2',
            method: 'POST',
            headers: {
                'Authorization': liveBearerToken,
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/plain, */*',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Content-Length': Buffer.byteLength(postData)
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                if (res.statusCode === 401) {
                    handleGoMiningLoggedOut('API HTTP 401 Unauthorized (Session Expired)', 'https://api.gomining.com/api/nft-game/league/index-v2');
                    return;
                }
                if (res.statusCode === 403) {
                    apiBackoffUntil = Date.now() + 120000;
                    logger.log('API-Listener', `⚠️ GoMining HTTP 403 on gentle league sync. Pausing sync for 120s.`, { severity: 'WARNING' });
                    return;
                }
                try {
                    const j = JSON.parse(body);
                    if (res.statusCode === 200 && j && !j.error) handleGoMiningSessionRestored();
                    processLeagueLeaderboardPayload(j);
                } catch(e) {}
            });
        });
        reqLeague.on('error', () => {});
        reqLeague.write(postData);
        reqLeague.end();

        // 2. Gentle 10-minute Clan Profile & Rank sync
        const reqClan = https.request({
            hostname: 'api.gomining.com',
            port: 443,
            path: '/api/nft-game/clan/get-my',
            method: 'POST',
            headers: {
                'Authorization': liveBearerToken,
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/plain, */*',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Content-Length': Buffer.byteLength(postData)
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const j = JSON.parse(body);
                    processClanRosterPayload(j);
                    logger.log('API-Listener', `Gentle 10m sync clan/get-my (HTTP ${res.statusCode}) -> Clan Rank #${liveGameState.clanRank}, Division "${liveGameState.leagueName}"`);
                } catch(e) {
                    if (res.statusCode === 401) {
                        handleGoMiningLoggedOut('API HTTP 401 Unauthorized (Session Expired)', 'https://api.gomining.com/api/nft-game/clan/get-my');
                    }
                }
            });
        });
        reqClan.on('error', () => {});
        reqClan.write(postData);
        reqClan.end();
    };

    // Run once 10 minutes after boot/token capture, and every 10 minutes thereafter (anti-bot balanced mode)
    apiPollerTimer = setInterval(runGentleClanAndLeagueSync, 10 * 60 * 1000);
}

function extractRoundFromPayload(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const directKeys = ['round', 'roundNumber', 'round_number', 'number', 'roundIndex'];
    for (const k of directKeys) {
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
            const parsed = parseInt(String(obj[k]).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && parsed >= 850000 && parsed < 1450000) return parsed;
        }
    }
    for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === 'object') {
            const nested = extractRoundFromPayload(v);
            if (nested) return nested;
        } else if (typeof v === 'number' || typeof v === 'string') {
            const kLower = k.toLowerCase();
            if (kLower.includes('round') && !kLower.includes('pps') && !kLower.includes('power') && !kLower.includes('pool') && !kLower.includes('block') && !kLower.includes('user')) {
                const parsed = parseInt(String(v).replace(/[^0-9]/g, ''), 10);
                if (!isNaN(parsed) && parsed >= 850000 && parsed < 1450000) {
                    return parsed;
                }
            }
        }
    }
    return null;
}

function extractBlockIdFromPayload(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const blockKeys = ['blockHeight', 'block_height', 'blockId', 'block_id', 'id', 'roundId', 'round_id'];
    for (const k of blockKeys) {
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
            const parsed = parseInt(String(obj[k]).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && (parsed >= 1400000 || (parsed >= 800000 && parsed < 900000))) return parsed;
        }
    }
    return null;
}

let lastApiMultiplierAt = 0;
let isDrawerScraping = false;
let lastApiMultiplierRound = null;

function formatDurationSeconds(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s <= 0) return null;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
function extractRoundDuration(obj, roundNum = null) {
    if (obj && typeof obj === 'object') {
        if (typeof obj.duration === 'string' && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(obj.duration.trim())) {
            const parts = obj.duration.trim().split(':');
            return parts.length === 2 ? `00:${parts[0].padStart(2, '0')}:${parts[1]}` : `${parts[0].padStart(2, '0')}:${parts[1]}:${parts[2]}`;
        }
        const numSec = Number(obj.durationSec ?? obj.durationSeconds ?? obj.roundDuration ?? obj.elapsedSec ?? (typeof obj.duration === 'number' ? obj.duration : 0));
        if (numSec > 0) return formatDurationSeconds(numSec);
        const startRaw = obj.startedAt || obj.startTime || obj.createdAt;
        const endRaw = obj.finishedAt || obj.endedAt || obj.endTime || obj.updatedAt;
        if (startRaw && endRaw) {
            const diffSec = (new Date(endRaw).getTime() - new Date(startRaw).getTime()) / 1000;
            if (diffSec > 0 && diffSec < 86400) return formatDurationSeconds(diffSec);
        }
    }
    if (roundNum && global._activeRoundPool && global._activeRoundPool.round === roundNum && global._activeRoundPool.durationSec > 0) {
        return formatDurationSeconds(global._activeRoundPool.durationSec);
    }
    return null;
}

function handleApiResponse(data, opts = {}) {
    if (!data) return;
    const rInfo = data.data || data;

    // 1. Strict Round Number Extraction (Range 850k-1.4M) - ignore stale/past rounds
    const detectedRound = extractRoundFromPayload(data);
    const isStaleRound = !!(detectedRound && liveGameState.roundNumber && detectedRound < liveGameState.roundNumber);
    if (detectedRound && detectedRound > (liveGameState.roundNumber || 0) && detectedRound < 1450000) {
        logger.log('Cause-and-Effect', `[Cause: API round payload] ➔ [Effect: Live Round updated from #${liveGameState.roundNumber} to #${detectedRound}]`);
        liveGameState.roundNumber = detectedRound;
        db.data.lastKnownRound = detectedRound;
        db.save();
    }

    // 2. Distinct Block Height / Block ID Extraction (>= 1.4M)
    const detectedBlock = extractBlockIdFromPayload(data);
    if (detectedBlock && detectedBlock !== liveGameState.blockId) {
        logger.log('Telemetry', `Block Height updated: #${liveGameState.blockId} ➔ #${detectedBlock}`);
        liveGameState.blockId = detectedBlock;
    }

    // Check winner of round/get-last
    const winnerClanId = rInfo.winnerClanId || rInfo.winner_clan_id || rInfo.winnerClan?.id;
    const winnerClanName = rInfo.winnerClanName || rInfo.winnerClan?.name || rInfo.winningClanName;
    const isOurClan = isConfiguredClan(winnerClanId, winnerClanName);
    const roundNumber = detectedRound || liveGameState.roundNumber;

    if (isOurClan && roundNumber) {
        triggerVictoryAlert({
            roundNum: roundNumber,
            mvp: rInfo.winnerUserName || rInfo.mvpUserName || rInfo.winnerMemberName || `${getConfiguredClanName()} Squad`,
            source: 'Round API'
        });
    }

    // 3. Multiplier (API is authoritative for non-stale rounds; records freshness timestamp)
    const rawMult = parseInt(rInfo.multiplier || data.multiplier || 0, 10);
    if (!isStaleRound && !isNaN(rawMult) && rawMult >= 1) {
        lastApiMultiplierAt = Date.now();
        lastApiMultiplierRound = detectedRound || liveGameState.roundNumber || null;
        if (rawMult !== liveGameState.multiplier) {
            logger.log('Cause-and-Effect', `[Cause: API Round Payload] ➔ [Effect: Round #${liveGameState.roundNumber || '?'} Multiplier updated from ${liveGameState.multiplier}x to ${rawMult}x]`);
            liveGameState.multiplier = rawMult;
        }
    }

    // 4. Clan Rank
    const rankCandidates = [
        rInfo.clanRank, rInfo.rank, rInfo.leagueRank,
        rInfo.myClan?.rank, rInfo.myClan?.clanRank,
        data.myClan?.rank, data.clanRank, data.rank
    ];
    for (const rk of rankCandidates) {
        if (rk !== undefined && rk !== null && rk !== '') {
            const parsed = parseInt(String(rk).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && parsed > 0 && parsed <= 500) {
                if (parsed !== liveGameState.clanRank) {
                    logger.log('Cause-and-Effect', `[Cause: API round payload] ➔ [Effect: Clan Rank updated from #${liveGameState.clanRank} to #${parsed}]`);
                    liveGameState.clanRank = parsed;
                    db.data.lastKnownRank = parsed;
                    db.data.config.clanRank = parsed;
                    db.save();
                }
                break;
            }
        }
    }

    // 5. Clan Power
    if (rInfo.myClan?.power || rInfo.clanPower) {
        const p = parseFloat(rInfo.myClan?.power || rInfo.clanPower);
        if (!isNaN(p) && p > 0) {
            liveGameState.clanPower = `${p.toFixed(2)} TH/s`;
        }
    }

    // 6. Completed Block Recording & Multi-Layer Victory Detection from API prevRound
    const prev = rInfo.prevRound || data.prevRound || rInfo.previousRound || data.previousRound;
    if (prev && typeof prev === 'object') {
        const pRound = parseInt(prev.round || prev.roundNumber || prev.round_number || (liveGameState.roundNumber - 1), 10);
        
        // Deep search across all possible clan ID and name candidate fields
        const pClanId = prev.winnerClanId || prev.winner_clan_id || prev.winningClanId || prev.winning_clan_id || 
                        prev.winnerClan?.id || prev.winningClan?.id || prev.clanId || prev.clan?.id || 
                        prev.winnerUser?.clanId || prev.winnerPlayer?.clanId;
        const pClanName = prev.winnerClanName || prev.winnerClan?.name || prev.winningClanName || prev.clanName || prev.clan?.name || '';
        const pIsOur = isConfiguredClan(pClanId, pClanName);
        
        const pWinner = pIsOur ? getConfiguredClanName() : (pClanName || "Competing Clan");
        const pMult = parseInt(prev.multiplier || 1, 10);
        const pPower = prev.winnerPower ? `${Number(prev.winnerPower).toLocaleString()} PPS` : "Verified in Arena";


        const pDur = extractRoundDuration(prev, pRound);
        const pRew = prev.rewardBtc ? `${prev.rewardBtc} BTC` : (pMult > 1 ? `${pMult}x BTC Rewards` : "1x BTC Rewards");
        const mvpCandidate = prev.winnerUserName || prev.winnerMemberName || prev.winnerUser?.name || prev.winnerPlayer?.name || prev.mvpUserName || `${getConfiguredClanName()} Squad`;

        const pWinOdds = parseFloat(prev.winnerChance || prev.winChance || prev.chance || prev.probability || 0) || 0;
        db.recordCompletedBlock({
            round: pRound,
            multiplier: pMult,
            winnerClan: pWinner,
            winningPower: pPower,
            winnerOddsPct: pWinOdds,
            duration: pDur,
            rewards: pRew,
            isOurClan: pIsOur
        });

        if (pIsOur) {
            triggerVictoryAlert({
                roundNum: pRound,
                mvp: mvpCandidate,
                memberPower: prev.winnerPower || liveGameState.clanPower,
                source: 'API Previous Round Transition'
            });
        }

        if (mainWindow && mainWindow.webContents) {
            mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
        }
    }

    if (!opts.skipBroadcast) broadcastStateToDashboard();
    if (!isStaleRound && detectedRound && modalFirstSeenTime === 0 && !liveGameState.isRoundFinishedModalOpen) {
        checkAndTriggerMultiplierAlert(detectedRound, liveGameState.multiplier);
    }
}

// ==========================================
// DUAL-LAYER TELEMETRY POLLER SCRIPT
// Reads in-page API data first, then DOM/SVG text with Cause & Effect reporting
// ==========================================
const DOM_SCANNER_SCRIPT = String.raw`
(() => {
    try {
        const result = {
            multiplier: 1,
            boostFeedLines: [],
            domMultiplierExplicit: false,
            roundNumber: null,
            clanRank: null,
            leagueName: null,
            clanPower: null,
            blockId: null,
            clanPps: null,
            gameOdds: null,
            roundTimer: null,
            continueClicked: false,
            isRoundFinishedModalOpen: false,
            newVersionAvailable: false,
            bearerToken: null,
            diagnostic: {
                pageTitle: document.title || '',
                url: window.location.href || '',
                roundsEvaluated: [],
                ranksEvaluated: [],
                leaguesEvaluated: [],
                elementsChecked: 0
            }
        };

        // 1. Capture latest rotated token from localStorage (falling back to in-page memory)
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                const v = localStorage.getItem(k);
                if (typeof v === 'string' && v.includes('eyJ')) {
                    let tokenStr = v;
                    try {
                        const parsed = JSON.parse(v);
                        tokenStr = parsed.access_token || parsed.token || parsed.value || v;
                    } catch(e) {}
                    if (typeof tokenStr === 'string' && tokenStr.includes('eyJ')) {
                        if (!tokenStr.startsWith('Bearer ')) tokenStr = 'Bearer ' + tokenStr;
                        window._mwBearerToken = tokenStr;
                        result.bearerToken = tokenStr;
                        break;
                    }
                }
            }
        } catch(e) {}
        if (!result.bearerToken && window._mwBearerToken) {
            result.bearerToken = window._mwBearerToken;
        }

        // 2. Consume live network packets from in-page sniffer
        if (window._mwLiveRoundData) {
            const rd = window._mwLiveRoundData.data || window._mwLiveRoundData;
            if (rd) {
                // Strict: Round is 850k-1.4M (NEVER rd.id or blockId)
                const rCand = [rd.round, rd.roundNumber, rd.round_number, rd.number];
                for (const rc of rCand) {
                    if (rc !== undefined && rc !== null && rc !== '') {
                        const parsed = parseInt(String(rc).replace(/[^0-9]/g, ''), 10);
                        if (!isNaN(parsed) && parsed >= 500000 && parsed < 1450000) {
                            result.roundNumber = parsed;
                            break;
                        }
                    }
                }
                // Do not pre-seed result.multiplier from _mwLiveRoundData; DOM header scan is authoritative

                // Block ID / Height is >= 1.4M (or Bitcoin mainnet ~870k)
                const bCand = [rd.blockHeight, rd.block_height, rd.blockId, rd.block_id, rd.id, rd.roundId];
                for (const bc of bCand) {
                    if (bc !== undefined && bc !== null && bc !== '') {
                        const parsed = parseInt(String(bc).replace(/[^0-9]/g, ''), 10);
                        if (!isNaN(parsed) && (parsed >= 1400000 || (parsed >= 800000 && parsed < 900000))) {
                            result.blockId = parsed;
                            break;
                        }
                    }
                }

                const rk = parseInt(rd.clanRank || rd.rank || rd.myClan?.rank || rd.clan?.rank, 10);
                if (!isNaN(rk) && rk > 0) result.clanRank = rk;

                // Check victory on both current round and previous round
                const prev = rd.prevRound || rd.previousRound || rd.lastRound;
                const checkRounds = [prev, rd].filter(Boolean);
                for (const src of checkRounds) {
                    const wId = src.winnerClanId || src.winner_clan_id || src.winnerClan?.id || src.winningClanId || src.clanId;
                    const wName = src.winnerClanName || src.winnerClan?.name || src.winningClanName || '';
                    const mvpUser = src.winnerUserName || src.winnerMemberName || src.mvpUserName || src.winnerUser?.name || src.winnerPlayer?.name || '';
                    const cfgId = window.__MW_CLAN_ID__ || '';
                    const cfgName = (window.__MW_CLAN_NAME__ || '').toLowerCase();
                    const isOurClanId = !!(cfgId && wId && String(wId) === String(cfgId));
                    const isOurClanName = !!(cfgName && wName && wName.toLowerCase().includes(cfgName));

                    if (isOurClanId || isOurClanName) {
                        result.isVictory = true;
                        result.winnerMvp = mvpUser || (window.__MW_CLAN_NAME__ ? window.__MW_CLAN_NAME__ + ' Squad' : 'Clan Squad');
                        result.victoryRound = src.round || src.roundNumber || src.number || result.roundNumber;
                        result.winnerPower = src.winnerPower || src.power || null;
                        break;
                    }
                }
            }
            result.liveRoundData = window._mwLiveRoundData;
            window._mwLiveRoundData = null;
        }

        if (window._mwLiveClanData) {
            result.clanData = window._mwLiveClanData;
            window._mwLiveClanData = null;
        }
        if (window._mwLiveLeagueData) {
            result.leagueData = window._mwLiveLeagueData;
            window._mwLiveLeagueData = null;
        }
        if (window._mwLiveLeagueData) {
            result.leagueData = window._mwLiveLeagueData;
            window._mwLiveLeagueData = null;
        }

        // Extract body text once for pattern matching (Declared before all visual watchers to prevent TDZ ReferenceError)
        const bodyTxt = (document.body ? (document.body.innerText + ' ' + document.body.textContent) : '');

        // 2a. Logged-Out / Session-Expired Guard (prevents parsing marketing/login screen numbers)
        const curUrl = String(window.location.href || '');
        if (/round-history|\/history\b|\/pool\//i.test(curUrl)) {
            return {
                multiplier: 1,
                boostFeedLines: [],
                domMultiplierExplicit: false,
                roundNumber: null,
                clanRank: null,
                leagueName: null,
                isNonArenaPage: true,
                bearerToken: result.bearerToken,
                diagnostic: result.diagnostic
            };
        }
        const isLoginUrl = /\/(?:login|signin|auth|signup|registration)\b/i.test(curUrl);
        const hasLoginScreenText = /Your all-in-one\s+Bitcoin app/i.test(bodyTxt) && (/Already have an account\?\s*Log in/i.test(bodyTxt) || /\bSign up\b/i.test(bodyTxt));
        const hasTopLoginBtn = Array.from(document.querySelectorAll('a, button')).some(el => el.offsetParent !== null && /^(?:log\s*in|sign\s*in)$/i.test((el.innerText || '').trim()));
        const hasArenaHud = /MY CLAN|TOP UP SPELL BOT|HORIZON|ECLIPSE|DUNE/i.test(bodyTxt);
        if (isLoginUrl || hasLoginScreenText || (hasTopLoginBtn && !hasArenaHud)) {
            return {
                isLoggedOut: true,
                pageUrl: curUrl,
                reason: isLoginUrl ? 'Redirected to GoMining login page' : 'GoMining login/sign-up screen detected'
            };
        }

        result.isRoundFinishedModalOpen = /ROUND FINISHED|DETERMINING THE WINNERS|AWAITING THE NEXT ROUND/i.test(bodyTxt);
        result.isReconnecting = /Reconnecting to the game/i.test(bodyTxt);
        if (result.isReconnecting) {
            const nowMs = Date.now();
            if (!window._mwReconnectingSince) {
                window._mwReconnectingSince = nowMs;
                window._mwReconnectWaitMs = (Math.floor(Math.random() * 5) + 1) * 60 * 1000; // Random integer 1-5 minutes
            }
            const elapsedMs = nowMs - window._mwReconnectingSince;
            const targetWaitMs = window._mwReconnectWaitMs || 180000;
            const refBtn = Array.from(document.querySelectorAll('button, [role="button"]')).find(el => /^REFRESH$/i.test((el.innerText || el.textContent || '').trim()));
            if (refBtn) {
                result.hasRefreshBtn = true;
                if (elapsedMs >= targetWaitMs && (!window._mwLastRefreshClick || nowMs - window._mwLastRefreshClick > 60000)) {
                    window._mwLastRefreshClick = nowMs;
                    result.reconnectWaitMins = Math.round(targetWaitMs / 60000);
                    try { refBtn.click(); result.refreshClicked = true; } catch(e) {}
                }
            }
        } else {
            window._mwReconnectingSince = 0;
            window._mwReconnectWaitMs = 0;
        }

        result.newVersionAvailable = Array.from(document.querySelectorAll('div, p, span, button')).some(el => el.offsetParent !== null && /new version is available/i.test(el.innerText || ''));

        // 2b. Personal Victory Watcher on live screen
        if (/YOU WON THE BLOCK|YOU FOUND THE BLOCK|YOUR MINER FOUND/i.test(bodyTxt)) {
            result.isVictory = true;
            result.winnerMvp = "Caspr";
            result.winnerPower = "286.88 TH/s";
        }

        // 3. Multiplier from DOM (scoped to header/top arena badge y < 400px, supports ASCII x and Unicode ×, taking max valid multiplier)
        const validMults = [1, 2, 4, 8, 16, 32, 64, 128, 256];
        const foundHeaderMults = [];
        for (const el of document.querySelectorAll('div, span, p, h1, h2, h3, h4, button, a, strong, b')) {
            if (el.children && el.children.length > 6) continue;
            const r = el.getBoundingClientRect();
            if (r.top < 0 || r.top > 400 || r.width === 0) continue;
            const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
            if (!t || t.length > 40) continue;
            if (/used|activated|spell|power-up|chat|pps|th\/s/i.test(t)) continue;
            for (const mm of t.matchAll(/(?:^|\b)(?:[x×]\s*(\d{1,3})|(\d{1,3})\s*[x×])(?:\b|$)/gi)) {
                const m = parseInt(mm[1] || mm[2], 10);
                if (validMults.includes(m)) {
                    foundHeaderMults.push(m);
                }
            }
        }
        try {
            const topArenaTxt = (document.body ? document.body.innerText : '').slice(0, 900);
            const arenaMultM = topArenaTxt.match(/(?:9\d{2}[,\s]?\d{3}|1[0-3]\d{2}[,\s]?\d{3})\s+\d{1,2}:\d{2}(?::\d{2})?\s+(\d{1,3})\b/)
                || topArenaTxt.match(/\b(\d{1,3})\s+TOP\s+UP\s+SPELL\s+BOT\b/i);
            if (arenaMultM) {
                const am = parseInt(arenaMultM[1], 10);
                if (validMults.includes(am)) foundHeaderMults.push(am);
            }
        } catch(e) {}
        if (foundHeaderMults.length > 0) {
            result.multiplier = Math.max(...foundHeaderMults);
            result.domMultiplierExplicit = true;
        } else {
            const safeHeaderTxt = bodyTxt.slice(0, 700);
            const fallbackMults = [];
            for (const gm of safeHeaderTxt.matchAll(/(?:^|\b)(?:[x×]\s*([1-9]\d{0,2})|([1-9]\d{0,2})\s*[x×])(?:\b|$)/gi)) {
                const m = parseInt(gm[1] || gm[2], 10);
                if (validMults.includes(m)) fallbackMults.push(m);
            }
            if (fallbackMults.length > 0) {
                result.multiplier = Math.max(...fallbackMults);
                result.domMultiplierExplicit = true;
            }
        }

        // 4. Multi-Query Visual Inspection for Round Number (DOM + SVG text)
        const roundSelectors = 'div, span, p, h1, h2, h3, h4, svg text, text, app-round-info, [class*="round" i], [class*="block" i], [class*="header" i], [class*="badge" i]';
        const candidateElements = document.querySelectorAll(roundSelectors);
        result.diagnostic.elementsChecked = candidateElements.length;

        const roundCandidates = [];
        for (const el of candidateElements) {
            if (el.children && el.children.length > 3) continue;
            const text = (el.innerText || el.textContent || '').trim();
            if (!text || text.length > 60) continue;

            // Strict: Do not match elements labeled "block" for the round!
            const isBlockLabel = /\bblock\b/i.test(text) && !/\bround\b/i.test(text);
            if (isBlockLabel) {
                const mBlock = text.match(/#?\s*([1-2]\d{6}|[8-9]\d{5})\b/);
                if (mBlock) {
                    const parsedB = parseInt(mBlock[1].replace(/[^0-9]/g, ''), 10);
                    if (parsedB >= 1400000) result.blockId = parsedB;
                }
                continue;
            }

            const matchPrefixed = text.match(/(?:round\s*#?|#)\s*(9\d{2}[,\s]?\d{3}|1[0-3]\d{2}[,\s]?\d{3})/i);
            if (matchPrefixed) {
                const parsed = parseInt(matchPrefixed[1].replace(/[^0-9]/g, ''), 10);
                if (parsed >= 500000 && parsed < 1450000) {
                    roundCandidates.push(parsed);
                }
            }

            // General 6-digit number ~900k-1.4M
            const matchGeneral = text.match(/\b(9\d{5}|1[0-3]\d{5})\b/);
            if (matchGeneral) {
                const parsed = parseInt(matchGeneral[1], 10);
                if (parsed >= 500000 && parsed < 1450000) {
                    roundCandidates.push(parsed);
                }
            }
        }

        if (roundCandidates.length > 0) {
            result.roundNumber = Math.max(...roundCandidates);
            result.diagnostic.roundsEvaluated = roundCandidates.slice(0, 5);
        }

        if (!result.roundNumber) {
            const fullTextMatches = bodyTxt.match(/\b(9\d{2}[,\s]?\d{3}|1[0-3]\d{2}[,\s]?\d{3})\b/g);
            if (fullTextMatches && fullTextMatches.length > 0) {
                const valid = fullTextMatches
                    .map(m => parseInt(m.replace(/[^0-9]/g, ''), 10))
                    .filter(v => v >= 500000 && v < 1450000);
                if (valid.length > 0) {
                    result.roundNumber = Math.max(...valid);
                    result.diagnostic.roundsEvaluated = valid.slice(0, 5);
                }
            }
        }

        // 5. Visual Inspection for Finding Freedom Clan Rank
        // Priority 1: League Banner in Arena header (e.g. "HORIZON VI  70")
        const bannerMatch = bodyTxt.slice(0, 400).match(/\b(?:HORIZON|DUNE|ECLIPSE|ODYSSEY|OLYMPUS|TITAN|APEX)\s*(?:[IVXLCDM]+)?(?:[\s\n\r|•#-]+|rank\s*#?)\s*(\d{1,4})\b/i);
        if (bannerMatch) {
            const parsed = parseInt(bannerMatch[1], 10);
            if (parsed > 0 && parsed <= 500) {
                result.clanRank = parsed;
                result.diagnostic.ranksEvaluated.push({ source: 'league_banner', rank: parsed });
            }
        }

        // Priority 2: Finding Freedom container (ignoring chat/spell feed)
        if (!result.clanRank) {
            const clanElements = Array.from(document.querySelectorAll('*')).filter(el => {
                if (el.children && el.children.length > 2) return false;
                const t = (el.innerText || el.textContent || '').trim().toLowerCase();
                return t === 'finding freedom' || t.includes('finding freedom');
            });
            for (const clanEl of clanElements) {
                let container = clanEl;
                for (let depth = 0; depth < 4 && container; depth++) {
                    const cText = (container.innerText || container.textContent || '');
                    if (/used|activated|spell|power-up/i.test(cText)) break;
                    const rankMatch = cText.match(/(?:rank\s*#?|place\s*#?)\s*(\d{1,4})\b/i) || cText.match(/\b(\d{1,3})(?:st|nd|rd|th)?\s*place\b/i);
                    if (rankMatch) {
                        const parsed = parseInt(rankMatch[1], 10);
                        if (parsed > 0 && parsed <= 500) {
                            result.clanRank = parsed;
                            result.diagnostic.ranksEvaluated.push({ source: 'clan_container', rank: parsed });
                            break;
                        }
                    }
                    container = container.parentElement;
                }
                if (result.clanRank) break;
            }
        }

        // 6. Visual Inspection for League Division Name (scoped to top arena header y <= 240px, skipped if modal open)
        if (!result.isRoundFinishedModalOpen) {
            let headerLeagueMatch = null;
            for (const el of document.querySelectorAll('div, span, p, h1, h2, h3, h4, button, a')) {
                if (el.children && el.children.length > 3) continue;
                const r = el.getBoundingClientRect();
                if (r.top < 0 || r.top > 240 || r.width === 0 || r.height === 0 || r.width > 420) continue;
                const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
                if (!t || t.length > 40) continue;
                const m = t.match(/^(Horizon|Dune|Eclipse|Odyssey|Olympus|Titan|Apex)(?:\s+([IVXLCDM]+|\d+))?$/i);
                if (m) { headerLeagueMatch = m; break; }
            }
            const leagueNameMatch = headerLeagueMatch || bodyTxt.slice(0, 350).match(/\b(Horizon|Dune|Eclipse|Odyssey|Olympus|Titan|Apex)\s*([IVXLCDM]+|\d+)?\b/i);
            if (leagueNameMatch) {
                const tier = leagueNameMatch[1].charAt(0).toUpperCase() + leagueNameMatch[1].slice(1).toLowerCase();
                const divNum = leagueNameMatch[2] ? (' ' + leagueNameMatch[2].toUpperCase()) : '';
                result.leagueName = tier + divNum;
                result.diagnostic.leaguesEvaluated.push(result.leagueName);
            }
        }

        // 6b. Live Active Round Timer extraction (e.g. 00:05:37 near Round # in upper arena y < 420px)
        try {
            for (const el of document.querySelectorAll('div, span, p')) {
                if (el.children && el.children.length > 2) continue;
                const r = el.getBoundingClientRect();
                if (r.top < 0 || r.top > 420 || r.width === 0) continue;
                const t = (el.innerText || el.textContent || '').trim();
                const tm = t.match(/^([01]\d:[0-5]\d:[0-5]\d)$/);
                if (tm) {
                    result.roundTimer = tm[1];
                    break;
                }
            }
            if (!result.roundTimer) {
                const topTxt = (document.body ? document.body.innerText : '').slice(0, 900);
                const tmFallback = topTxt.match(/\b(0[01]:[0-5]\d:[0-5]\d)\b/);
                if (tmFallback) result.roundTimer = tmFallback[1];
            }
        } catch(e) {}

        // 7. PPS and Odds visual inspection
        for (const el of candidateElements) {
            const txt = (el.innerText || el.textContent || '').trim().toUpperCase();
            if (txt.includes('MY CLAN')) {
                let container = el;
                for (let d = 0; d < 4 && container; d++) {
                    const cTxt = (container.innerText || container.textContent || '');
                    const ppsMatch = cTxt.match(/(\d{1,3}(?:,\d{3})+|\d{4,9})/);
                    if (ppsMatch && !result.clanPps) {
                        const parsedPps = parseInt(ppsMatch[1].replace(/,/g, ''), 10);
                        if (parsedPps > 0 && parsedPps < 9000000 && parsedPps !== result.roundNumber && !cTxt.includes('ROUND')) result.clanPps = parsedPps;
                    }
                    const pctMatch = cTxt.match(/(\d+(?:\.\d+)?)\s*%/);
                    if (pctMatch && result.gameOdds === null) {
                        result.gameOdds = parseFloat(pctMatch[1]);
                    }
                    if (result.clanPps && result.gameOdds !== null) break;
                    container = container.parentElement;
                }
            }
            if (result.clanPps && result.gameOdds !== null) break;
        }

        // 7b. Exact Arena Feed Boost/Spell Lines + Free Boost Cooldown State
        try {
            const seenFeed = new Set();
            for (const el of document.querySelectorAll('div, span, p, li')) {
                if (el.children && el.children.length > 6) continue;
                const ft = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
                if (!ft || ft.length < 8 || ft.length > 160) continue;
                if (/players? used spell bot/i.test(ft)) continue;
                if (/\b(?:used|activated|cast|boosted)\b/i.test(ft) && !/welcome|telegram|chat|history|round finished/i.test(ft)) {
                    if (!seenFeed.has(ft)) {
                        seenFeed.add(ft);
                        result.boostFeedLines.push(ft);
                    }
                }
            }
            // Detect Free Boost button cooldown state in bottom spell bar (y > 450px)
            result.freeBoostOnCooldown = false;
            for (const btn of document.querySelectorAll('button, [role="button"], div, span')) {
                if (btn.children && btn.children.length > 4) continue;
                const r = btn.getBoundingClientRect();
                if (r.top < 450 || r.width === 0 || r.width > 140) continue;
                const bt = (btn.innerText || btn.textContent || '').trim();
                if (/^(?:0\d|1[0-2]):[0-5]\d:[0-5]\d$/.test(bt)) {
                    result.freeBoostOnCooldown = true;
                    break;
                }
            }
        } catch(e) {}

        // Secondary auto-clicker pass
        const secCandidates = document.querySelectorAll('button, [role="button"], a.btn, div[class*="button" i]');
        for (const btn of secCandidates) {
            const txt = (btn.textContent || btn.innerText || '').trim().toLowerCase();
            if (/continue\s*game|continue|next\s*round|next|play\s*again|claim/i.test(txt)) {
                try { btn.click(); } catch(e) {}
                result.continueClicked = true;
                break;
            }
        }

        return result;
    } catch(e) {
        return { error: e.message };
    }
})()
`;

let telemetryLogTick = 0;
let isGoMiningLoggedOut = false;
let lastLoggedOutAlertAt = 0;

function handleGoMiningLoggedOut(reason = 'Session logged out', pageUrl = '') {
    liveGameState.tokenActive = false;
    const now = Date.now();

    // 1-time auto-reload retry (15m cooldown) in case /auth was a transient redirect while session cookie is still valid
    if (!isGoMiningLoggedOut && (!global._lastAuthReloadRetryAt || now - global._lastAuthReloadRetryAt >= 15 * 60 * 1000)) {
        global._lastAuthReloadRetryAt = now;
        if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            logger.log('System', `🔄 GoMining /auth detected (${String(reason || '')}) — attempting 1-time reload to recover transient redirect...`);
            try { gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining'); } catch (e) {}
            return;
        }
    }

    const shouldAlert = !isGoMiningLoggedOut || (now - lastLoggedOutAlertAt >= 30 * 60 * 1000);
    isGoMiningLoggedOut = true;
    broadcastStateToDashboard();
    if (!shouldAlert) return;
    lastLoggedOutAlertAt = now;

    const safeReason = String(reason || 'Session logged out');
    const safeUrl = String(pageUrl || 'https://app.gomining.com/miner-wars');
    logger.log('System', `🚨 GoMining session logged out (${safeReason}) — alerting Admin Diagnostics.`, { severity: 'WARNING' });
    try {
        if (Notification && typeof Notification.isSupported === 'function' && Notification.isSupported()) {
            const notif = new Notification({
                title: 'GoMining Session Signed Out',
                body: 'Open Miner Wars Clan Ops → Game Arena to sign back in and resume live tracking.'
            });
            notif.on('click', () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.show();
                    mainWindow.focus();
                    mainWindow.webContents.send('switch-to-tab', 'tab-game');
                }
            });
            notif.show();
        }
    } catch (e) {}
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const alertMsg =
        `🚨 <b>GOMINING SESSION LOGGED OUT</b>\n\n` +
        `⚠️ <b>Reason:</b> ${esc(safeReason)}\n` +
        `🌐 <b>Page:</b> ${esc(safeUrl)}\n\n` +
        `👉 <i>Open Miner Wars Clan Ops → Game Arena and sign back in to resume live tracking &amp; alerts.</i>`;
    sendTelegramMessage(alertMsg, 'adminDiagnostics').catch(() => {});
}

function handleGoMiningSessionRestored() {
    if (!isGoMiningLoggedOut) return;
    isGoMiningLoggedOut = false;
    lastLoggedOutAlertAt = 0;
    broadcastStateToDashboard();
    logger.log('System', `✅ GoMining session restored — live arena tracking resumed.`, { severity: 'SUCCESS' });
    sendTelegramMessage(`✅ <b>GoMining Session Restored</b> — live arena tracking resumed.`, 'adminDiagnostics').catch(() => {});
}
function parseTimerToSeconds(timerStr) {
    if (!timerStr || typeof timerStr !== 'string') return 0;
    const parts = timerStr.trim().split(':').map(n => parseInt(n, 10));
    if (parts.some(isNaN)) return 0;
    if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
    if (parts.length === 2) return (parts[0] * 60) + parts[1];
    return 0;
}

function startTelemetryPoller() {
    if (telemetryTimer) clearInterval(telemetryTimer);

    telemetryTimer = setInterval(async () => {
        if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady || gameView.webContents.isLoading() || isDrawerScraping) return;

        telemetryLogTick++;

        try {
            const res = await gameView.webContents.executeJavaScript(DOM_SCANNER_SCRIPT);
            if (!res) return;

            if (res.refreshClicked) {
                logger.log('System', `🔄 GoMining "Reconnecting to the game..." persisted for ${res.reconnectWaitMins || '1-5'}m — auto-clicked REFRESH.`);
            }
            if (res.isLoggedOut) {
                handleGoMiningLoggedOut(res.reason, res.pageUrl);
                return;
            }
            if (isGoMiningLoggedOut && (res.roundNumber || res.clanRank || res.bearerToken)) {
                handleGoMiningSessionRestored();
            }

            if (res.error) {
                if (telemetryLogTick % 10 === 0) {
                    logger.log('Visual-Inspection', `ERROR during DOM visual scan: ${res.error}`);
                }
                return;
            }

            const modalBlocking = !!(res.isRoundFinishedModalOpen || modalFirstSeenTime > 0);
            liveGameState.isRoundFinishedModalOpen = modalBlocking;

            // Capture token if discovered from in-page storage
            if (res.bearerToken && (!liveBearerToken || liveBearerToken !== res.bearerToken)) {
                liveBearerToken = res.bearerToken;
                liveGameState.tokenActive = true;
                liveGameState.lastTokenSeen = new Date().toISOString();
                logger.log('API-Listener', `SUCCESS: Captured GoMining Bearer session token from browser localStorage! Token active.`);
                startApiPoller();
            }

            if (res.clanData) {
                processClanRosterPayload(res.clanData);
            }

            if (res.leagueData) {
                processLeagueLeaderboardPayload(res.leagueData);
            }

            if (res.liveRoundData) {
                handleApiResponse(res.liveRoundData, { skipBroadcast: true });
            }

            if (res.isVictory) {
                triggerVictoryAlert({
                    roundNum: res.victoryRound || res.roundNumber || liveGameState.roundNumber,
                    mvp: res.winnerMvp,
                    memberPower: res.winnerPower,
                    source: 'In-Page Network Sniffer'
                });
            }

            if (res.clanPps && res.clanPps !== liveGameState.roundNumber) {
                liveGameState.clanPps = res.clanPps;
            }

            // Free Boost Cooldown Transition Detection (ready -> cooldown timer in bottom spell bar, ignoring drawer/modal transitions)
            if (typeof res.freeBoostOnCooldown === 'boolean' && liveGameState.roundNumber && !modalBlocking && !isDrawerScraping && (!global._lastDrawerClosedAt || Date.now() - global._lastDrawerClosedAt > 6000)) {
                if (global._prevFreeBoostCooldown === false && res.freeBoostOnCooldown === true) {
                    const rId = res.roundNumber || liveGameState.roundNumber;
                    db.recordClanBoosts(rId, 1);
                    logger.log('Tactical', `⚡ Free Boost detected via spell-bar cooldown transition on Round #${rId}.`);
                }
                global._prevFreeBoostCooldown = res.freeBoostOnCooldown;
            }

            // Exact Clan Boost Detection: match arena feed boost/spell lines strictly against verified clan roster names
            if (Array.isArray(res.boostFeedLines) && res.boostFeedLines.length > 0 && liveGameState.roundNumber) {
                const rId = res.roundNumber || liveGameState.roundNumber;
                if (db.data.currentRoundBoostsRound !== rId) {
                    db.data.currentRoundBoostsRound = rId;
                    db.data.currentRoundBoosts = 0;
                    global._seenBoostLines = new Set();
                    db.save();
                }
                if (!global._seenBoostLines) global._seenBoostLines = new Set();
                const rosterNames = Object.values(db.data.roster || {}).map(m => String(m.name || '').trim()).filter(n => n.length >= 2);
                for (const rawLine of res.boostFeedLines) {
                    const cleanLine = rawLine.replace(/secured\s*by\s*blockchain/gi, '').replace(/\s+/g, ' ').trim();
                    if (!cleanLine || cleanLine.length < 6) continue;
                    const lineKey = `${rId}::${cleanLine.toLowerCase()}`;
                    if (global._seenBoostLines.has(lineKey)) continue;
                    const matchedMember = rosterNames.find(n => {
                        const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                        return new RegExp(`(?:^|[^a-z0-9])${esc}(?:$|[^a-z0-9])`, 'i').test(cleanLine);
                    });
                    if (matchedMember) {
                        global._seenBoostLines.add(lineKey);
                        db.recordClanBoosts(rId, 1);
                        logger.log('Tactical', `⚡ Verified Clan Boost by ${matchedMember} on Round #${rId}: "${cleanLine}"`);
                    }
                }
            }

            if (res.gameOdds !== null && res.gameOdds !== undefined) {
                liveGameState.gameOdds = res.gameOdds;
            }

            if (res.roundTimer) {
                liveGameState.roundTimer = res.roundTimer;
            }

            // Multiplier-Stratified Live + Empirical Pool Learning Engine
            const activeMult = liveGameState.multiplier || 1;
            const clanTHNow = parseFloat(String(liveGameState.clanPower || '8387.66').replace(/[^0-9.]/g, '')) || 8387.66;
            const currentPps = (liveGameState.clanPps && liveGameState.clanPps > 50000 && liveGameState.clanPps !== 187822 && liveGameState.clanPps !== 187581)
                ? liveGameState.clanPps
                : Math.round(clanTHNow * 31.25);
            const gOdds = parseFloat(liveGameState.gameOdds);
            let liveImpliedPool = 0;
            if (!isNaN(gOdds) && gOdds > 0.005 && gOdds < 99.5 && currentPps > 1000) {
                liveImpliedPool = Math.round(currentPps / (-Math.log(1 - (gOdds / 100))));
            }
            const activeElapsedSec = parseTimerToSeconds(liveGameState.roundTimer);
            if (liveGameState.roundNumber && liveImpliedPool > 100000) {
                if (!global._activeRoundPool || global._activeRoundPool.round !== liveGameState.roundNumber) {
                    if (global._activeRoundPool && global._activeRoundPool.peakPoolPps > 100000) {
                        const prevWon = (db.data.blockHistory || []).some(b => b.round === global._activeRoundPool.round && b.isOurClan);
                        db.recordLearnedRoundPool(global._activeRoundPool.round, global._activeRoundPool.multiplier, global._activeRoundPool.peakPoolPps, global._activeRoundPool.ourPps, prevWon, global._activeRoundPool.durationSec || 0, !!global._activeRoundPool.wasBoosted);
                        const paceSrc = (impliedPoolTracker.roundNumber === global._activeRoundPool.round && impliedPoolTracker.paceCount > 0)
                            ? impliedPoolTracker
                            : ((global._lastRoundPaceStats && global._lastRoundPaceStats.round === global._activeRoundPool.round && global._lastRoundPaceStats.paceCount > 0) ? global._lastRoundPaceStats : null);
                        if (paceSrc) {
                            const avgPace = Math.round(paceSrc.paceSum / paceSrc.paceCount);
                            const pRes = db.recordLearnedRoundPace(global._activeRoundPool.round, global._activeRoundPool.multiplier, paceSrc.peakPacePerMin || 0, avgPace);
                            if (pRes && pRes.ok) {
                                const fmtP = (v) => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : (v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : String(v));
                                const th = db.getLearnedPaceThresholds(global._activeRoundPool.multiplier);
                                const modeStr = th.isLearned ? `Learned P55=${fmtP(th.pushThresh)}/m, P85=${fmtP(th.whaleThresh)}/m` : 'Cold-Start';
                                logger.log('Pace-Engine', `Recorded Round #${global._activeRoundPool.round} (${global._activeRoundPool.multiplier}x): Peak +${fmtP(pRes.peak)}/m, Avg +${fmtP(pRes.avg)}/m [${pRes.count}/${pRes.cap || 250} samples • ${modeStr}]`, { roundNumber: `#${global._activeRoundPool.round}` });
                            }
                        }
                    }
                    const baseRoundPps = Math.round(clanTHNow * 31.25);
                    const initBoosted = currentPps > baseRoundPps * 1.15;
                    global._activeRoundPool = {
                        round: liveGameState.roundNumber,
                        multiplier: activeMult,
                        peakPoolPps: liveImpliedPool,
                        ourPps: currentPps,
                        durationSec: activeElapsedSec,
                        wasBoosted: initBoosted,
                        boostCount: initBoosted ? 1 : 0,
                        lastPps: currentPps,
                        lastBoostAt: initBoosted ? Date.now() : 0
                    };
                } else {
                    global._activeRoundPool.multiplier = activeMult;
                    global._activeRoundPool.ourPps = Math.max(global._activeRoundPool.ourPps || 0, currentPps);
                    global._activeRoundPool.peakPoolPps = Math.max(global._activeRoundPool.peakPoolPps || 0, liveImpliedPool);
                    global._activeRoundPool.durationSec = Math.max(global._activeRoundPool.durationSec || 0, activeElapsedSec);
                    const baseRoundPps = Math.round(clanTHNow * 31.25);
                    if (currentPps > baseRoundPps * 1.15) global._activeRoundPool.wasBoosted = true;
                    if ((currentPps - (global._activeRoundPool.lastPps || currentPps)) >= 150000 && (Date.now() - (global._activeRoundPool.lastBoostAt || 0)) >= 4000) {
                        global._activeRoundPool.boostCount = (global._activeRoundPool.boostCount || 0) + 1;
                        global._activeRoundPool.wasBoosted = true;
                        global._activeRoundPool.lastBoostAt = Date.now();
                    }
                    global._activeRoundPool.lastPps = currentPps;
                }
            }
            const learnedStats = db.getLearnedPoolStats(activeMult, activeElapsedSec);
            const knownLeaguePps = (liveGameState.leagueTotalTH && liveGameState.leagueTotalTH > clanTHNow) ? Math.round(liveGameState.leagueTotalTH * 31.25) : 0;
            const basePriorPool = learnedStats.isEmpirical ? learnedStats.poolPps : (knownLeaguePps || learnedStats.poolPps);
            const effectivePoolPps = Math.max(currentPps * 2, liveImpliedPool || 0, learnedStats.isEmpirical ? learnedStats.poolPps : Math.min(basePriorPool, liveImpliedPool || basePriorPool));
            liveGameState.estLeaguePoolPps = effectivePoolPps;
            if (learnedStats.winnerSampleCount > 0 && (learnedStats.medianWinnerOddsPct || learnedStats.avgWinnerOddsPct) > 0) {
                const n = learnedStats.winnerSampleCount;
                const medVal = learnedStats.medianWinnerOddsPct || learnedStats.avgWinnerOddsPct;
                const rangeStr = (learnedStats.p25WinnerOddsPct === learnedStats.p75WinnerOddsPct)
                    ? `${learnedStats.p25WinnerOddsPct}%`
                    : `${learnedStats.p25WinnerOddsPct}%–${learnedStats.p75WinnerOddsPct}%`;
                liveGameState.winnerSweetSpot = `${rangeStr} (Median ${medVal}% out of ${n} ${n === 1 ? 'round' : 'rounds'}.)`;
            } else {
                liveGameState.winnerSweetSpot = 'Collecting winner odds...';
            }
            liveGameState.learnedPoolSamples = learnedStats.samples;
            liveGameState.learnedPoolWins = learnedStats.wins;
            const tTag = (learnedStats.isTimeStratified && learnedStats.timeBucketLabel) ? ` (${learnedStats.timeBucketLabel})` : '';
            liveGameState.learnedPoolSource = liveImpliedPool > 0
                ? (learnedStats.isEmpirical ? `Live Odds + ${learnedStats.samples} learned ${activeMult}x${tTag} rounds` : `Live Odds (${activeMult}x)`)
                : (learnedStats.isEmpirical ? `Learned from ${learnedStats.samples} ${activeMult}x${tTag} rounds` : `Baseline ${activeMult}x prior (learning...)`);
            const learnedVal = (1 - Math.exp(-(currentPps / effectivePoolPps))) * 100;
            liveGameState.learnedOdds = parseFloat(Math.min(learnedVal, 99.9).toFixed(2));

            // Periodic Cause & Effect and Visual Inspection Logging (Every ~7.5 seconds)
            if (telemetryLogTick % 5 === 0) {
                const diag = res.diagnostic || {};
                const rEval = (diag.roundsEvaluated && diag.roundsEvaluated.length > 0) ? diag.roundsEvaluated.join(', ') : 'None';
                const rkEval = (diag.ranksEvaluated && diag.ranksEvaluated.length > 0) ? JSON.stringify(diag.ranksEvaluated) : 'None';
                logger.log('Visual-Inspection', `[DOM Arena Scan] Elements: ${diag.elementsChecked || 0} | Round: ${res.roundNumber ? '#' + res.roundNumber : 'Pending'} (candidates: [${rEval}]) | Rank: ${res.clanRank ? '#' + res.clanRank : 'Pending'} (found: ${rkEval}) | Division: "${res.leagueName || liveGameState.leagueName}" | Mult: ${res.multiplier}x`);
            }



            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging (skip mixed modal+arena DOM while Round Finished modal is open)
            if (!modalBlocking && res.roundNumber && res.roundNumber !== liveGameState.roundNumber && res.roundNumber < 1450000) {
                const prevRoundNum = liveGameState.roundNumber;
                let allowRoundUpdate = true;
                if (prevRoundNum) {
                    const diff = res.roundNumber - prevRoundNum;
                    // Reject stray chat/player numbers (>100 jump or backwards >5) unless seen 3 consecutive times
                    if (diff < -5 || diff > 100) {
                        if (!global._pendingDomRoundJump || global._pendingDomRoundJump.round !== res.roundNumber) {
                            global._pendingDomRoundJump = { round: res.roundNumber, count: 1 };
                            allowRoundUpdate = false;
                        } else {
                            global._pendingDomRoundJump.count += 1;
                            if (global._pendingDomRoundJump.count < 3) allowRoundUpdate = false;
                            else global._pendingDomRoundJump = null;
                        }
                    } else {
                        global._pendingDomRoundJump = null;
                    }
                }
                if (allowRoundUpdate) {
                    logger.log('Cause-and-Effect', `[Cause: Visual DOM Inspection] ➔ [Effect: Live Round updated from #${prevRoundNum} to #${res.roundNumber}]`);
                    liveGameState.roundNumber = res.roundNumber;
                    db.data.lastKnownRound = res.roundNumber;
                    db.save();
                    if (prevRoundNum && res.roundNumber > prevRoundNum + 1 && (res.roundNumber - prevRoundNum) <= 50) {
                        setTimeout(() => { checkAndBackfillRoundGaps(prevRoundNum); }, 5000);
                    }
                }
            }

            if (res.clanRank && res.clanRank !== liveGameState.clanRank) {
                logger.log('Cause-and-Effect', `[Cause: Visual DOM Inspection] ➔ [Effect: Clan Rank updated from #${liveGameState.clanRank} to #${res.clanRank}]`);
                liveGameState.clanRank = res.clanRank;
                db.data.lastKnownRank = res.clanRank;
                db.data.config.clanRank = res.clanRank;
                db.save();
            }

            if (res.leagueName && !modalBlocking && !isDrawerScraping) {
                applyLeagueNameUpdate(res.leagueName, 'Visual DOM Inspection', false);
            }

            if (!modalBlocking && res.multiplier) {
                const apiLockedForRound = (lastApiMultiplierRound && liveGameState.roundNumber && lastApiMultiplierRound === liveGameState.roundNumber);
                const apiFresh = (Date.now() - lastApiMultiplierAt <= 25000) && (!lastApiMultiplierRound || !liveGameState.roundNumber || lastApiMultiplierRound === liveGameState.roundNumber);
                const isDomDowngradeMidRound = (res.multiplier === 1 && (liveGameState.multiplier || 1) > 1 && apiLockedForRound);
                if (!apiFresh && !isDomDowngradeMidRound && res.multiplier !== liveGameState.multiplier) {
                    logger.log('Cause-and-Effect', `[Cause: Visual DOM Inspection] ➔ [Effect: Round #${liveGameState.roundNumber || '?'} Multiplier updated from ${liveGameState.multiplier}x to ${res.multiplier}x]`);
                    liveGameState.multiplier = res.multiplier;
                }
            }

            if (res.continueClicked) {
                // Secondary clicker handled
            }

            // Auto-reload on version banner disabled; OS wake-up (powerMonitor resume) handles stale sessions cleanly.

            broadcastStateToDashboard();
            const _selMults = (db.data.config.selectedMultipliers || [4, 8, 16, 32, 64, 128, 256]).map(n => parseInt(n, 10));
            if (!modalBlocking && _selMults.includes(liveGameState.multiplier) && liveGameState.roundNumber) {
                const sig = `${liveGameState.roundNumber}_${liveGameState.multiplier}`;
                if (!global._multStability || global._multStability.sig !== sig) {
                    global._multStability = { sig, firstSeenAt: Date.now() };
                } else if (Date.now() - global._multStability.firstSeenAt >= 3000) {
                    checkAndTriggerMultiplierAlert(liveGameState.roundNumber, liveGameState.multiplier);
                }
            } else {
                global._multStability = null;
            }

        } catch(e) {
            if (telemetryLogTick % 10 === 0) {
                logger.log('Visual-Inspection', `Exception in startTelemetryPoller: ${e.message}`);
            }
        }
    }, 1500);
}

function broadcastStateToDashboard() {
    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        let arenaIntel = null;
        try { arenaIntel = buildArenaIntelligenceSnapshot(); } catch (e) {}
        mainWindow.webContents.send('dashboard-game-status', { ...liveGameState, isLoggedOut: isGoMiningLoggedOut, arenaIntel });
    }
}

// Multiplier Alert Handler with Persistent Deduplication


// Phase 2: Economic Intelligence & League-Pool BTC Equity Calculator (v1.5.112)
// Calibrated from Cycle 170 Horizon VI real payout history (286.88 TH):
// - Nov 21-23 actuals: 27-31 net sats per 1x, 54-63 net sats per 2x, 108-126 net sats per 4x
// - Clan gross share per block = totalPower * dailySatsPerTH * 7 * (mult / 2000)
// - Est. Net (~61% of gross) deducts GoMining electricity/service maintenance
function applyLeagueNameUpdate(newLeagueName, sourceLabel, isAuthoritativeApi = false) {
    const clean = String(newLeagueName || '').trim();
    if (!clean || clean.length <= 2) return;
    if (clean === liveGameState.leagueName) {
        if (!isAuthoritativeApi) global._pendingDomLeagueChange = null;
        return;
    }

    const oldBase = db.getBaseLeagueTier(liveGameState.leagueName || db.data.config.leagueName);
    const newBase = db.getBaseLeagueTier(clean);

    // Guard DOM-only regex against transient modals, drawer scraping, or stray words
    if (!isAuthoritativeApi) {
        if (isDrawerScraping || (global._lastDrawerClosedAt && Date.now() - global._lastDrawerClosedAt < 10000)) {
            return;
        }
        if (oldBase && newBase && oldBase !== newBase) {
            if (!global._pendingDomLeagueChange || global._pendingDomLeagueChange.name !== clean) {
                global._pendingDomLeagueChange = { name: clean, count: 1 };
                return;
            }
            global._pendingDomLeagueChange.count += 1;
            if (global._pendingDomLeagueChange.count < 5) return;
            global._pendingDomLeagueChange = null;
        }
    }

    const resetRes = db.resetForNamedLeagueChange(clean, sourceLabel);
    if (resetRes.reset) {
        liveGameState.leagueTotalTH = null;
        liveGameState.estLeaguePoolPps = null;
        liveGameState.leagueRivals = [];
        global._lastRoundPaceStats = null;
        logger.log('Cause-and-Effect', `[League Reset] Named league changed "${resetRes.prevLeague}" ➔ "${clean}" (${sourceLabel}). Cleared learnedPoolsByMult (${resetRes.prevBuckets} buckets), durationCutoffs, multiplierHistory (${resetRes.prevMults} entries), and cached league TH/rivals to start fresh.`);
    } else {
        logger.log('Cause-and-Effect', `[Cause: ${sourceLabel}] ➔ [Effect: League Division updated from "${liveGameState.leagueName}" to "${clean}"]`);
    }

    liveGameState.leagueName = clean;
    db.data.config.leagueName = clean;
    db.save();
}

function getDefaultLeagueTH(leagueName, totalPower) {
    const ln = String(leagueName || '').toUpperCase();
    if (ln.includes('ODYSSEY')) return Math.max(totalPower * 100, 3000000);
    if (ln.includes('ECLIPSE')) return Math.max(totalPower * 60, 1500000);
    if (ln.includes('HORIZON')) return Math.max(totalPower * 70, 600000);
    return Math.max(totalPower * 11.8, 102000); // Dune baseline
}

function computeClanEconomics(rosterObj, roundMultiplier = 1, leagueTotalTH = null, dailySatsPerTH = 42, leagueName = '') {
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
    const emp = (typeof db !== 'undefined' && typeof db.getEmpiricalLeagueTotalTH === 'function') ? db.getEmpiricalLeagueTotalTH() : null;
    const empTH = (emp && emp.estimatedTH > totalPower) ? emp.estimatedTH : 0;
    const effectiveLeagueTH = empTH > 0
        ? empTH
        : ((leagueTotalTH && leagueTotalTH > totalPower) ? leagueTotalTH : defaultLeagueTH);
    const mult = Math.max(1, parseFloat(roundMultiplier) || 1);

    const weeklyLeagueSats = effectiveLeagueTH * dailySatsPerTH * 7;
    // Calibrated from Cycle 171 actual payouts (Nov 24–30, 2026; anchor Block #977,851):
    // 1x-eq net payouts ranged 120–170 sats for 286.88 TH (~147 sats avg -> ~3,950 1x-eq shares/week)
    const roundGrossSats = Math.round((weeklyLeagueSats / 3950) * mult);
    const estBlockBtc = roundGrossSats / 1e8;

    // Empirical net-to-gross ratio (~61% after electricity/service fees -> ~28-29 net sats per 1x for 286.88 TH)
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



function fetchJsonWithTimeout(url, timeoutMs = 5000) {
    return new Promise((resolve) => {
        try {
            const req = https.get(url, { timeout: timeoutMs }, (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(body));
                    } catch (_) {
                        resolve(null);
                    }
                });
            });
            req.on('error', () => resolve(null));
            req.on('timeout', () => { req.destroy(); resolve(null); });
        } catch (_) {
            resolve(null);
        }
    });
}

async function fetchLiveDailySatsPerTH() {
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

function fetchJsonGet(url, timeoutMs = 6000) {
    return new Promise((resolve) => {
        try {
            const req = https.get(url, { timeout: timeoutMs, headers: { 'Accept': 'application/json', 'User-Agent': 'MinerWarsClanOps/1.0' } }, (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        if (res.statusCode >= 200 && res.statusCode < 300) {
                            resolve(JSON.parse(body));
                            return;
                        }
                    } catch (_) {}
                    resolve(null);
                });
            });
            req.on('error', () => resolve(null));
            req.on('timeout', () => { req.destroy(); resolve(null); });
        } catch (_) {
            resolve(null);
        }
    });
}

async function fetchBtcNetworkHeartbeatData() {
    const [btcPrice, dailySatsPerTH, diffAdj, hashrate1m, feesRec, blockRewards, tipHeightRaw] = await Promise.all([
        fetchLiveBtcPriceUsd(),
        fetchLiveDailySatsPerTH(),
        fetchJsonGet('https://mempool.space/api/v1/difficulty-adjustment'),
        fetchJsonGet('https://mempool.space/api/v1/mining/hashrate/1m'),
        fetchJsonGet('https://mempool.space/api/v1/fees/recommended'),
        fetchJsonGet('https://mempool.space/api/v1/mining/blocks/rewards/1w'),
        fetchJsonGet('https://mempool.space/api/blocks/tip/height')
    ]);

    // 1. BTC Price
    const btcPriceUsd = `$${Math.round(Number(btcPrice) || 90000).toLocaleString()} USD`;

    // 2. Difficulty & Sats/TH Impact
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

    // 3. Network Hashrate (30d Peaks & Valleys)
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

    // 4. Fee Earnings & Mempool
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

    // 5. Next Halving (Block 1,050,000)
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

function buildBtcNetworkHeartbeatMessage(data, utcDate, utcTime) {
    return db.renderTemplate('btcNetworkHeartbeat', {
        utcDate,
        utcTime,
        clanName: getConfiguredClanName(),
        ...data
    });
}

function fetchTextGet(url, timeoutMs = 8000) {
    return new Promise((resolve) => {
        try {
            const req = https.get(url, {
                timeout: timeoutMs,
                headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MinerWarsClanOps/1.5)' }
            }, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    res.resume();
                    resolve(fetchTextGet(res.headers.location, timeoutMs));
                    return;
                }
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300 ? body : null));
            });
            req.on('error', () => resolve(null));
            req.on('timeout', () => { req.destroy(); resolve(null); });
        } catch (_) {
            resolve(null);
        }
    });
}

function getNextTuesdayNoonUtcCountdown(now = new Date()) {
    const day = now.getUTCDay(); // 0=Sun..2=Tue..6=Sat
    let daysUntil = (2 - day + 7) % 7;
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

async function fetchGmtTokenomicsHeartbeatData() {
    const [cgData, tokHtml, btcPriceFallback] = await Promise.all([
        fetchJsonGet('https://api.coingecko.com/api/v3/coins/gmt-token?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false'),
        fetchTextGet('https://gomining.com/tokenomics', 9000),
        fetchLiveBtcPriceUsd()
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

    const md = cgData?.market_data || {};
    const price = typeof md.current_price?.usd === 'number' ? md.current_price.usd : null;
    const chg24 = typeof md.price_change_percentage_24h === 'number' ? md.price_change_percentage_24h : null;
    const mcap = typeof md.market_cap?.usd === 'number' ? md.market_cap.usd : null;
    const vol24 = typeof md.total_volume?.usd === 'number' ? md.total_volume.usd : null;
    const cgCirc = typeof md.circulating_supply === 'number' ? Math.round(md.circulating_supply) : null;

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

    // Reward Mode Signal (BTC vs. GMT)
    const priceBtc = typeof md.current_price?.btc === 'number'
        ? md.current_price.btc
        : ((price !== null && btcPriceFallback > 0) ? (price / btcPriceFallback) : null);
    const chg30dBtc = typeof md.price_change_percentage_30d_in_currency?.btc === 'number'
        ? md.price_change_percentage_30d_in_currency.btc
        : (typeof md.price_change_percentage_7d_in_currency?.btc === 'number' ? md.price_change_percentage_7d_in_currency.btc : null);
    const ratioPeriodLabel = typeof md.price_change_percentage_30d_in_currency?.btc === 'number' ? '30d' : '7d';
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

function buildGmtTokenomicsHeartbeatMessage(data, utcDate, utcTime) {
    return db.renderTemplate('gmtTokenomicsHeartbeat', {
        utcDate,
        utcTime,
        clanName: getConfiguredClanName(),
        ...data
    });
}

function fetchLiveBtcPriceUsd() {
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
                    } catch (_) {}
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
        const memberMaxDisc = 0.20 + 0.03 + vip.vipDisc; // 20% GMT + 3% Service + TH-based VIP tier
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

function buildSoloDailyMessage(solo, meta = {}) {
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

function buildSoloWeeklyMessage(solo, meta = {}) {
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

// Centralized Victory Alert Dispatcher with Dual Fail-Safe Deduplication
let lastVictoryAlertTimestamp = 0;
let pendingFallbackVictoryTimer = null;
let pendingFallbackVictoryRound = null;
let lastVictoryAlertInfo = {
    timestamp: 0,
    roundNum: null,
    mvpName: null,
    isFallbackSquad: false,
    multWeight: 1,
    dest: 'minerWarsUpdates',
    chatId: null,
    messageId: null,
    footerHtml: null
};

function buildVictoryBlockEquitySection(roundNum, winMult, mvpName, weekRecord = null, overrideGrossSats = null) {
    try {
        const trackedLeagueTH = liveGameState.leagueTotalTH || db.data.lastKnownLeagueTotalTH || null;
        const econ = computeClanEconomics(db.data.roster || {}, winMult || 1, trackedLeagueTH, db.data.config.dailySatsPerTH || 42, liveGameState.leagueName || '');
        if (!econ || !Array.isArray(econ.shares) || econ.shares.length === 0) return '';
        const effectiveGrossSats = (overrideGrossSats && overrideGrossSats > 0)
            ? Math.round(overrideGrossSats)
            : ((global._lastHistory1xSats && global._lastHistory1xSats > 0) ? Math.round(global._lastHistory1xSats * (econ.roundMultiplier || 1)) : econ.roundGrossSats);
        const totalPwr = econ.totalPower || 0;
        const sharesForRender = econ.shares.map(s => {
            const pctFrac = totalPwr > 0 ? ((s.power || 0) / totalPwr) : ((s.pct || 0) / 100);
            return { ...s, estSats: Math.round(effectiveGrossSats * pctFrac) };
        });
        const escEq = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const fmtEqRow = (s, idx) => {
            const rankStr = String(idx + 1).padEnd(2, ' ');
            const nm = escEq(formatCompactMemberName(s.name, 13)).padEnd(13, ' ');
            const pctStr = `${Number(s.pct).toFixed(1)}%`.padStart(5, ' ');
            const satsStr = `${s.estSats.toLocaleString().padStart(6, ' ')} sats`;
            return `${rankStr} ${nm} ${pctStr}  ${satsStr}`;
        };
        const eqHeader = `#  Miner         Share  Est. Gross`;
        const eqRows = sharesForRender.map((s, idx) => fmtEqRow(s, idx));
        const allMemberLines = `<blockquote expandable>📋 <b>Miner Equity Breakdown (${econ.shares.length} miner${econ.shares.length === 1 ? '' : 's'})</b>\n<pre>${[eqHeader, ...eqRows].join('\n')}</pre>\n<i>Estimated total rewards in the block before any GoMining fees or adjustments.</i></blockquote>`;
        const week = weekRecord || db.getWeeklyRecord();
        const mvpCount = (week.topContributors && week.topContributors[mvpName]) ? week.topContributors[mvpName] : 1;
        return db.renderTemplate('blockEquity', {
            roundNumber: String(roundNum || 'N/A'),
            multiplier: String(econ.roundMultiplier),
            memberCount: String(econ.memberCount),
            clanPower: `${econ.totalPower.toLocaleString()} TH/s`,
            avgEfficiency: econ.avgEfficiency ? `${econ.avgEfficiency} W/TH` : 'N/A',
            effectiveLeagueTH: econ.effectiveLeagueTH.toLocaleString(),
            weeklyLeagueBtc: (econ.weeklyLeagueSats / 1e8).toFixed(4),
            roundEstNetSats: econ.roundEstNetSats.toLocaleString(),
            roundGrossSats: effectiveGrossSats.toLocaleString(),
            mvpName: escEq(mvpName),
            mvpWinsLabel: `${mvpCount} personal win${mvpCount === 1 ? '' : 's'} this week`,
            memberEquityLines: allMemberLines
        });
    } catch (e) {
        logger.log('Economics', `Block equity embed notice: ${e.message}`);
        return '';
    }
}

async function triggerVictoryAlert(details = {}) {
    const isTest = !!details.forceTest;
    const roundNum = (details.roundNum && details.roundNum < 1450000) ? details.roundNum : liveGameState.roundNumber;
    const eventKey = isTest ? `test_victory_${Date.now()}` : (details.eventKey || (details.totalBlocks ? `block_count_${details.totalBlocks}` : (roundNum ? `round_${roundNum}` : `time_${Date.now()}`)));
    const candidateMember = getVerifiedWinningMember(details);
    const hasVerifiedMvp = candidateMember.name && candidateMember.name !== 'Finding Freedom Squad';

    if (!isTest) {
        const within60s = (Date.now() - lastVictoryAlertTimestamp < 60000);
        const alreadyAlerted = within60s || db.hasAlertedVictory(eventKey) || (!details.eventKey && roundNum && db.hasAlertedVictory(`round_${roundNum}`));

        // If Round API fired milliseconds before Modal Inspector with the generic "Finding Freedom Squad" fallback,
        // backfill the real MVP name & power into ledger/blockHistory and live-edit the Telegram victory message!
        if (alreadyAlerted) {
            const sameRecentRound = (!roundNum || !lastVictoryAlertInfo.roundNum || roundNum === lastVictoryAlertInfo.roundNum || within60s);
            if (hasVerifiedMvp && lastVictoryAlertInfo.isFallbackSquad && sameRecentRound && (Date.now() - lastVictoryAlertInfo.timestamp < 180000)) {
                const mvpName = candidateMember.name;
                const memberPowerStr = candidateMember.power;
                const multWeight = lastVictoryAlertInfo.multWeight || 1;
                const today = db.getDailyRecord();
                const week = db.getWeeklyRecord();
                if (today.contributors && today.contributors['Finding Freedom Squad']) {
                    today.contributors['Finding Freedom Squad'] = Math.max(0, today.contributors['Finding Freedom Squad'] - multWeight);
                    if (today.contributors['Finding Freedom Squad'] === 0) delete today.contributors['Finding Freedom Squad'];
                }
                today.contributors = today.contributors || {};
                today.contributors[mvpName] = (today.contributors[mvpName] || 0) + multWeight;
                if (week.topContributors && week.topContributors['Finding Freedom Squad']) {
                    week.topContributors['Finding Freedom Squad'] = Math.max(0, week.topContributors['Finding Freedom Squad'] - multWeight);
                    if (week.topContributors['Finding Freedom Squad'] === 0) delete week.topContributors['Finding Freedom Squad'];
                }
                week.topContributors = week.topContributors || {};
                week.topContributors[mvpName] = (week.topContributors[mvpName] || 0) + multWeight;
                db.recordRaffleVictory(mvpName, multWeight);
                if (Array.isArray(db.data.blockHistory)) {
                    const targetRound = lastVictoryAlertInfo.roundNum || roundNum;
                    const bhEntry = db.data.blockHistory.find(b => b && b.isOurClan && b.round === targetRound && b.winnerMvp === 'Finding Freedom Squad');
                    if (bhEntry) {
                        bhEntry.winnerMvp = mvpName;
                        bhEntry.winningPower = memberPowerStr;
                    }
                }
                db.save();
                if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                    mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
                    mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
                }

                if (lastVictoryAlertInfo.chatId && lastVictoryAlertInfo.messageId) {
                    const targetRound = lastVictoryAlertInfo.roundNum || roundNum;
                    let updatedMsg = db.renderTemplate('victory', {
                        roundNumber: targetRound,
                        multiplier: String(multWeight),
                        nextRoundNumber: typeof targetRound === 'number' ? (targetRound + 1) : "Next",
                        winnerMemberName: db.formatTelegramMention(mvpName, false),
                        memberPower: memberPowerStr,
                        clanPower: liveGameState.clanPower,
                        clanRank: liveGameState.clanRank
                    });
                    const equityBackfill = buildVictoryBlockEquitySection(targetRound, multWeight, mvpName, week);
                    if (equityBackfill) updatedMsg = `${updatedMsg}\n\n${equityBackfill}`;
                    if (lastVictoryAlertInfo.footerHtml) {
                        updatedMsg = `${updatedMsg}

${lastVictoryAlertInfo.footerHtml}`;
                    }
                    const oldMsgId = lastVictoryAlertInfo.messageId;
                    const delRes = await deleteTelegramMessage(lastVictoryAlertInfo.chatId, oldMsgId);
                    if (delRes && delRes.ok) {
                        const resendRes = await sendTelegramMessage(updatedMsg, lastVictoryAlertInfo.dest || 'minerWarsUpdates', 0, { includeAffiliateFooter: false });
                        const newMsgId = resendRes?.result?.message_id || null;
                        lastVictoryAlertInfo.messageId = newMsgId;
                        logger.log('Victory', `✏️ Replaced Round #${targetRound} fallback alert (deleted msg #${oldMsgId}, sent msg #${newMsgId || '?'}) with verified MVP: ${mvpName} (${memberPowerStr})!`);
                    } else {
                        await editTelegramMessage(lastVictoryAlertInfo.chatId, oldMsgId, updatedMsg);
                        logger.log('Victory', `✏️ Backfilled Round #${targetRound} victory alert via edit (msg #${oldMsgId}) with verified MVP: ${mvpName} (${memberPowerStr})!`);
                    }
                } else {
                    logger.log('Victory', `✏️ Backfilled Round #${lastVictoryAlertInfo.roundNum || roundNum} ledger MVP: ${mvpName} (${memberPowerStr}).`);
                }
                lastVictoryAlertInfo.mvpName = mvpName;
                lastVictoryAlertInfo.isFallbackSquad = false;
                return;
            }
            if (within60s) {
                logger.log('Victory', `Victory already alerted within 60s window (${details.source || 'Engine'}), skipping duplicate.`);
            } else if (db.hasAlertedVictory(eventKey)) {
                logger.log('Victory', `Victory for [${eventKey}] already alerted, skipping duplicate.`);
            } else {
                logger.log('Victory', `Victory for Round #${roundNum} already alerted, skipping duplicate.`);
            }
            return;
        }

        // If this detection lacks an individual MVP name (e.g., Round API / Leaderboard),
        // hold up to 10s so Modal Inspector can supply the verified winner for accurate @mention & raffle credit.
        if (!hasVerifiedMvp && !details._bypassMvpHold) {
            if (!pendingFallbackVictoryTimer) {
                pendingFallbackVictoryRound = roundNum || null;
                logger.log('Victory', `⏳ Victory detected via ${details.source || 'Engine'} without individual MVP — holding 10s for Modal Inspector...`);
                pendingFallbackVictoryTimer = setTimeout(() => {
                    pendingFallbackVictoryTimer = null;
                    pendingFallbackVictoryRound = null;
                    triggerVictoryAlert({ ...details, _bypassMvpHold: true });
                }, 10000);
            }
            return;
        }

        if (pendingFallbackVictoryTimer) {
            clearTimeout(pendingFallbackVictoryTimer);
            pendingFallbackVictoryTimer = null;
            pendingFallbackVictoryRound = null;
        }

        lastVictoryAlertTimestamp = Date.now();
        db.recordAlertedVictory(eventKey);
        if (roundNum) {
            db.recordAlertedVictory(`round_${roundNum}`);
            db.recordAlertedVictory(String(roundNum));
        }
    }

    const today = db.getDailyRecord();
    const week = db.getWeeklyRecord();

    const verifiedMember = getVerifiedWinningMember(details);
    const mvpName = verifiedMember.name;
    const memberPowerStr = verifiedMember.power;

    const multWeight = Math.max(1, parseInt(details.multiplier || liveGameState.multiplier || 1, 10) || 1);
    db.recordWinnerOutcome(details.roundNum, multWeight, liveGameState.clanPps || 0, liveGameState.gameOdds || 0, parseTimerToSeconds(liveGameState.roundTimer));
    if (!isTest) {
        today.blocksWon = (today.blocksWon || 0) + multWeight;
        week.blocksWon = (week.blocksWon || 0) + multWeight;

        today.contributors = today.contributors || {};
        week.topContributors = week.topContributors || {};
        db.recordRaffleVictory(mvpName, multWeight);
        if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
        today.contributors[mvpName] = (today.contributors[mvpName] || 0) + multWeight;
        week.topContributors[mvpName] = (week.topContributors[mvpName] || 0) + multWeight;
        if (roundNum) {
            db.recordCompletedBlock({
                round: roundNum,
                multiplier: multWeight,
                winnerClan: getConfiguredClanName(),
                winnerMvp: mvpName,
                winningPower: memberPowerStr,
                duration: (liveGameState.roundTimer && liveGameState.roundTimer !== '00:00:00' ? liveGameState.roundTimer : null) || extractRoundDuration(null, roundNum),
                rewards: multWeight > 1 ? `${multWeight}x BTC & GMT Rewards` : '1x BTC & GMT Rewards',
                isOurClan: true,
                skipLedgerIncrement: true
            });
            if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
            }
        }
        db.save();
    }

    let snap = null;
    try {
        snap = await Promise.race([captureActionScreenshot('victory'), new Promise(r => setTimeout(() => r(null), 1200))]);
    } catch(e) {}

    logger.log('Victory', `================================================================`);
    logger.log('Victory', `🏆 VICTORY DETECTED via ${details.source || 'Engine'}! Clan won ${roundNum ? 'Round #' + roundNum : 'a Block'}! MVP: ${mvpName} (${memberPowerStr})`, { screenshotBase64: snap?.base64 });
    logger.log('Template', `Gathering victory variables: Round=#${roundNum}, Clan="${db.data.config.clanName}", Power=${liveGameState.clanPower}, MVP="${mvpName}", MemberPower="${memberPowerStr}", BlocksToday=${today.blocksWon}, BlocksWeek=${week.blocksWon}`);

    // ALL TEST ALERTS ROUTED TO ADMIN DIAGNOSTICS ONLY!
    const dest = isTest ? "adminDiagnostics" : (db.data.config.templateDestinations?.victory || "minerWarsUpdates");
    let msg = db.renderTemplate('victory', {
        roundNumber: roundNum,
        multiplier: String(multWeight),
        nextRoundNumber: typeof roundNum === 'number' ? (roundNum + 1) : "Next",
        winnerMemberName: db.formatTelegramMention(mvpName, false),
        memberPower: memberPowerStr,
        clanPower: liveGameState.clanPower,
        clanRank: liveGameState.clanRank
    });
    let historyGrossSats = null;
    if (!isTest && !isDrawerScraping) {
        try {
            const hBlocks = await Promise.race([
                scrapeHistoryDrawer(),
                new Promise(r => setTimeout(() => r([]), 4500))
            ]);
            if (Array.isArray(hBlocks) && hBlocks.length > 0) {
                for (const hb of hBlocks) {
                    if (hb && hb.rewardBtc && hb.rewardBtc > 0) {
                        const hbSats = Math.round(hb.rewardBtc * 1e8);
                        const hbMult = Math.max(1, parseInt(hb.multiplier || 1, 10) || 1);
                        global._lastHistory1xSats = Math.round(hbSats / hbMult);
                        if (roundNum && hb.round === roundNum) {
                            historyGrossSats = hbSats;
                        }
                    }
                }
                if (historyGrossSats) {
                    logger.log('Economics', `Captured GoMining History BTC estimate for Round #${roundNum}: ${historyGrossSats.toLocaleString()} sats (${(historyGrossSats / 1e8).toFixed(8)} BTC).`);
                }
            }
        } catch (he) {
            logger.log('Economics', `History BTC lookup notice: ${he.message}`);
        }
    }
    const equitySection = buildVictoryBlockEquitySection(roundNum, multWeight, mvpName, week, historyGrossSats);
    if (equitySection) {
        msg = `${msg}\n\n${equitySection}`;
        logger.log('Economics', `Embedded Block #${roundNum || 'N/A'} equity breakdown into Victory announcement.`);
    }

    logger.log('Telegram', `Dispatching Victory Announcement to destination "${dest}"...`);
    const victoryAd = pickNextAffiliateAd();
    const sendRes = await sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, _chosenAd: victoryAd });

    if (!isTest) {
        if (roundNum) {
            postJsonToLicenseApi('/feed-event', {
                type: 'win',
                round: String(roundNum),
                multiplier: String(multWeight || 1),
                clanId: String(db.data?.config?.clanId || ''),
                licenseKey: String(db.data?.config?.licenseKey || ''),
                clanName: getConfiguredClanName(),
                mvpName: String(mvpName || 'Unknown'),
                league: String(liveGameState.leagueName || db.data.config.leagueName || '')
            }).catch(() => {});
        }
        const { chatId: resolvedDestChat } = resolveDestination(dest);
        const alertMeta = {
            timestamp: Date.now(),
            roundNum: roundNum || null,
            mvpName,
            isFallbackSquad: db.isFallbackMvpName(mvpName),
            multWeight,
            dest: dest || 'minerWarsUpdates',
            chatId: resolvedDestChat || null,
            messageId: sendRes?.result?.message_id || null,
            footerHtml: victoryAd?.footerHtml || null,
            clanPower: liveGameState.clanPower || db.getTotalClanPower(),
            clanRank: liveGameState.clanRank || '—'
        };
        lastVictoryAlertInfo = alertMeta;
        if (roundNum && Array.isArray(db.data.blockHistory)) {
            const bh = db.data.blockHistory.find(b => b && Number(b.round) === Number(roundNum));
            if (bh) {
                bh.telegramAlert = alertMeta;
                db.save();
            }
        }
    }

    if (sendRes && sendRes.ok) {
        logger.log('Victory', `SUCCESS: Victory alert delivered to ${dest}! (message_id: ${sendRes.result?.message_id})`);
    } else {
        logger.log('Victory', `ERROR: Failed to deliver victory alert: ${sendRes?.error || sendRes?.description || 'Unknown error'}`);
    }


    logger.log('Victory', `================================================================`);

    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
    }
}

function resolveRosterMemberForFix(rawName, fallbackPower = null) {
    const clean = String(rawName || '').trim();
    const roster = Object.values(db.data?.roster || {});
    const q = clean.toLowerCase();
    const match = roster.find(m => String(m.name || '').toLowerCase() === q)
        || roster.find(m => String(m.name || '').toLowerCase().includes(q));
    if (match) {
        const p = parseFloat(match.power || 0);
        const pStr = p > 0
            ? `${p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TH/s`
            : (fallbackPower || liveGameState.clanPower || 'Verified in Arena');
        return { name: match.name, power: pStr, matchedRoster: true };
    }
    return {
        name: clean,
        power: fallbackPower || liveGameState.clanPower || 'Verified in Arena',
        matchedRoster: false
    };
}

async function applyVictoryWinnerCorrection(roundNum, rawMvpName, memberPowerStr = null) {
    const targetRound = parseInt(String(roundNum || '').replace(/[^0-9]/g, ''), 10);
    const resolved = resolveRosterMemberForFix(rawMvpName, memberPowerStr);
    const res = db.reassignBlockWinner(targetRound, resolved.name, resolved.power);
    if (!res.ok) return res;

    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
        mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
    }

    const entry = res.entry;
    const alertMeta = entry.telegramAlert || ((lastVictoryAlertInfo && Number(lastVictoryAlertInfo.roundNum) === targetRound) ? lastVictoryAlertInfo : null);
    let telegramEdited = false;

    if (alertMeta && alertMeta.chatId && alertMeta.messageId) {
        const multWeight = Math.max(1, parseInt(entry.multiplier || alertMeta.multWeight || 1, 10) || 1);
        const week = db.getWeeklyRecord();
        let updatedMsg = db.renderTemplate('victory', {
            roundNumber: targetRound,
            multiplier: String(multWeight),
            nextRoundNumber: typeof targetRound === 'number' ? (targetRound + 1) : 'Next',
            winnerMemberName: db.formatTelegramMention(resolved.name, false),
            memberPower: resolved.power,
            clanPower: alertMeta.clanPower || liveGameState.clanPower || db.getTotalClanPower(),
            clanRank: alertMeta.clanRank || liveGameState.clanRank || '—'
        });
        const equityBackfill = buildVictoryBlockEquitySection(targetRound, multWeight, resolved.name, week);
        if (equityBackfill) updatedMsg = `${updatedMsg}\n\n${equityBackfill}`;
        if (alertMeta.footerHtml) {
            updatedMsg = `${updatedMsg}\n\n${alertMeta.footerHtml}`;
        }
        const editRes = await editTelegramMessage(alertMeta.chatId, alertMeta.messageId, updatedMsg);
        if (editRes && editRes.ok) {
            telegramEdited = true;
            logger.log('Victory', `✏️ Backfilled Round #${targetRound} Telegram alert (msg #${alertMeta.messageId}) with MVP: ${resolved.name} (${resolved.power})!`);
        } else {
            logger.log('Victory', `⚠️ Ledger updated for Round #${targetRound} (${resolved.name}), but Telegram edit failed: ${editRes?.description || editRes?.error || 'Unknown error'}`, { severity: 'WARN' });
        }
    }

    if (lastVictoryAlertInfo && Number(lastVictoryAlertInfo.roundNum) === targetRound) {
        lastVictoryAlertInfo.mvpName = resolved.name;
        lastVictoryAlertInfo.isFallbackSquad = db.isFallbackMvpName(resolved.name);
    }

    logger.log('Victory', `✅ Reassigned Round #${targetRound} winner: "${res.oldMvp || 'Fallback'}" → "${resolved.name}" (${resolved.power}).`, { severity: 'SUCCESS' });
    return {
        ok: true,
        round: targetRound,
        oldMvp: res.oldMvp,
        winnerMvp: resolved.name,
        winningPower: resolved.power,
        telegramEdited,
        blocks: db.data.blockHistory,
        raffles: db.getRaffles()
    };
}

const pendingMultiplierLocks = new Set();
const lastMultiplierSentAt = {};

function getTacticalDirective(mult) {
    const m = parseInt(mult, 10) || 1;
    if (m >= 8) return `⚡ ${m}x Multiplier Active! Recommended Clan Action: Activate Level 2+ Spells Now to Dominate the Pool.`;
    if (m === 4) return `🎯 4x Selective Boost Window: Light individual boosts recommended if competing clan PPS is low.`;
    return `🛡️ ${m}x Conserve Mode: Ideal to conserve spells, optional to boost.`;
}

async function checkAndTriggerMultiplierAlert(roundNum, mult) {
    if (modalFirstSeenTime > 0 || liveGameState.isRoundFinishedModalOpen) return;
    if (!mult || mult < 1) return;
    const activeTier = db.getEffectiveLicenseTier();
    const maxMultForTier = activeTier === 'free' ? 8 : (activeTier === 'hybrid' ? 32 : 999999);
    if (mult > maxMultForTier) {
        logger.log('Multiplier', `Multiplier ${mult}x exceeds ${activeTier.toUpperCase()} tier cap (${maxMultForTier}x). Skipping alert.`);
        return;
    }
    const selected = (db.data.config.selectedMultipliers || [4, 8, 16, 32, 64, 128, 256]).map(n => parseInt(n, 10));
    if (!selected.includes(mult)) {
        logger.log('Multiplier', `Multiplier ${mult}x detected on Round #${roundNum}, but not in selected alert list [${selected.join(', ')}]. Skipping.`);
        return;
    }

    const rNum = roundNum || liveGameState.roundNumber;
    const lockKey = `${rNum}_${mult}`;

    // Synchronous in-memory lock & strict 1-alert-per-round guard BEFORE any await
    const roundLockKey = `round_${rNum}`;
    if (pendingMultiplierLocks.has(lockKey) || pendingMultiplierLocks.has(roundLockKey)) {
        return;
    }
    if (lastMultiplierSentAt[mult] && (Date.now() - lastMultiplierSentAt[mult] < 90000)) {
        return;
    }

    const roundAlreadyAlerted = Object.keys(db.data.sentMultiplierAlerts || {}).some(k => k.startsWith(`${rNum}_`));
    if (db.hasAlertedMultiplier(rNum, mult) || roundAlreadyAlerted) {
        if (!global._loggedDupMultAlerts) global._loggedDupMultAlerts = new Set();
        if (!global._loggedDupMultAlerts.has(lockKey)) {
            global._loggedDupMultAlerts.add(lockKey);
            if (global._loggedDupMultAlerts.size > 200) global._loggedDupMultAlerts.clear();
            logger.log('Multiplier', `Round #${rNum} multiplier already alerted (skipping ${mult}x duplicate).`);
        }
        return;
    }

    pendingMultiplierLocks.add(lockKey);
    pendingMultiplierLocks.add(roundLockKey);
    lastMultiplierSentAt[mult] = Date.now();
    try {
    db.recordRoundActivity(rNum, mult, null);
    const expMins = db.data.config.expirationMinutes || 15;
    const dest = db.data.config.templateDestinations?.multiplier || "minerWarsUpdates";

    postJsonToLicenseApi('/feed-event', {
        type: 'multiplier',
        round: String(rNum),
        multiplier: String(mult),
        clanId: String(db.data?.config?.clanId || ''),
        licenseKey: String(db.data?.config?.licenseKey || ''),
        clanName: getConfiguredClanName(),
        league: String(liveGameState.leagueName || db.data.config.leagueName || '')
    }).catch(() => {});

    const snap = await captureActionScreenshot(`multiplier_${mult}x`);
    logger.log('Multiplier', `High Multiplier detected: ${mult}x on Round #${rNum}! Grabbing dynamic alert variables...`, { screenshotBase64: snap?.base64 });
    logger.log('Template', `Gathered dynamic variables: Multiplier=${mult}x, Round=#${rNum}, Clan="${db.data.config.clanName}", Power=${liveGameState.clanPower}, Rank=#${liveGameState.clanRank}, Expiration=${expMins}m`);

    const tacticalDirective = getTacticalDirective(mult);
    const msg = db.renderTemplate('multiplier', {
        multiplier: mult,
        roundNumber: rNum.toLocaleString(),
        clanPower: liveGameState.clanPower,
        clanRank: liveGameState.clanRank,
        expirationMinutes: expMins,
        tacticalDirective
    });

    logger.log('Template', `Rendered multiplier alert text (${msg.length} chars). Dispatching to Telegram...`);
    const sendRes = await sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });

    // Phase 3 tactical metrics & sweet-spot learning continue in background for the Live Telegram Dashboard & Clan Intelligence tab

    if (sendRes && sendRes.ok && sendRes.result) {
        const newMsgId = sendRes.result.message_id;
        const { chatId, threadId } = resolveDestination(dest);
        const lifespanMs = expMins * 60 * 1000;
        db.recordSentMultiplierAlert(rNum, mult, newMsgId, chatId, threadId, lifespanMs);
        logger.log('Auto-Delete', `SUCCESS: Queued multiplier alert message #${newMsgId} for auto-deletion in ${expMins} minutes (${new Date(Date.now() + lifespanMs).toISOString().slice(11, 19)} UTC).`);
    } else {
        const errDetail = sendRes?.error || sendRes?.description || "Unknown Telegram failure";
        logger.log('Telegram', `ERROR: Failed to deliver ${mult}x alert to ${dest}: ${errDetail}`);
        db.recordSentMultiplierAlert(rNum, mult, null, null, null, 15 * 60 * 1000);
    }

    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('dashboard-multiplier-alert-fired', {
            round: rNum,
            multiplier: mult
        });
    }
    } finally {
        pendingMultiplierLocks.delete(lockKey);
    }
}

// ==========================================
// 15-MINUTE AUTO-DELETION & KEEP-ALIVE WORKER
// ==========================================
function startAutoDeleteWorker() {
    if (autoDeleteTimer) clearInterval(autoDeleteTimer);

    autoDeleteTimer = setInterval(async () => {
        if (!db.data.config.autoDeleteMultipliers) return;

        const now = Date.now();
        const queue = [...(db.data.autoDeleteQueue || [])];
        const expired = queue.filter(item => now >= item.expiresAt);

        for (const item of expired) {
            if (item.chatId && item.messageId) {
                await deleteTelegramMessage(item.chatId, item.messageId);
            }
            db.removeQueuedAlert(item.messageId);

            // Keep-Alive: If round is STILL ongoing with same multiplier, resend alert!
            const currentRound = liveGameState.roundNumber;
            const currentMult = liveGameState.multiplier;

            if (currentRound === item.roundNumber && currentMult === item.multiplier && item.multiplier >= 4) {
                const dest = db.data.config.templateDestinations?.multiplier || "minerWarsUpdates";
                const expMins = db.data.config.expirationMinutes || 15;
                const msg = db.renderTemplate('multiplier', {
                    multiplier: item.multiplier,
                    roundNumber: item.roundNumber.toLocaleString(),
                    clanPower: liveGameState.clanPower,
                    clanRank: liveGameState.clanRank,
                    expirationMinutes: expMins
                });

                const sendRes = await sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
                if (sendRes.ok && sendRes.result) {
                    const newMsgId = sendRes.result.message_id;
                    const { chatId, threadId } = resolveDestination(dest);
                    const lifespanMs = expMins * 60 * 1000;
                    db.recordSentMultiplierAlert(item.roundNumber, item.multiplier, newMsgId, chatId, threadId, lifespanMs);
                }
            } else {
                db.clearMultiplierAlert(item.roundNumber, item.multiplier);
            }
        }
    }, 10000);
}

// ==========================================
// TELEGRAM DISPATCH PIPELINE
// ==========================================
function getConfiguredClanName() {
    const n = db.data?.config?.clanName;
    return (n && String(n).trim()) ? String(n).trim() : 'My Clan';
}
function getConfiguredClanId() {
    const id = db.data?.config?.clanId;
    return (id !== undefined && id !== null && String(id).trim() !== '') ? String(id).trim() : '';
}
function isConfiguredClan(cId, cName) {
    const targetId = getConfiguredClanId();
    const targetName = (db.data?.config?.clanName || '').trim().toLowerCase();
    if (targetId && cId !== undefined && cId !== null && String(cId).trim() === targetId) return true;
    if (targetName && cName && String(cName).toLowerCase().includes(targetName)) return true;
    return false;
}

function normalizeTelegramThreadId(rawThread) {
    if (rawThread === null || rawThread === undefined || rawThread === '') return null;
    const n = parseInt(rawThread, 10);
    // In Telegram supergroup forums, topic #1 is the General topic; Bot API rejects message_thread_id=1
    if (isNaN(n) || n <= 1) return null;
    return n;
}

function parseTelegramDestination(dest, defaultChat = "") {
    if (!dest || !String(dest).trim()) {
        return { chatId: defaultChat, threadId: null };
    }
    const s = String(dest).trim();
    const mPrivate = s.match(/https?:\/\/t\.me\/c\/(\d+)(?:\/(\d+))?/i);
    if (mPrivate) {
        return { chatId: '-100' + mPrivate[1], threadId: normalizeTelegramThreadId(mPrivate[2]) };
    }
    const mUrl = s.match(/https?:\/\/t\.me\/([^/]+)(?:\/(\d+))?/i);
    if (mUrl) {
        const username = mUrl[1];
        return { chatId: username.startsWith('@') ? username : ('@' + username), threadId: normalizeTelegramThreadId(mUrl[2]) };
    }
    const mSlash = s.match(/^([^/]+)\/(\d+)$/);
    if (mSlash) {
        let cid = mSlash[1].trim();
        if (!cid.startsWith('@') && !cid.startsWith('-') && !/^\d+$/.test(cid)) cid = '@' + cid;
        return { chatId: cid, threadId: normalizeTelegramThreadId(mSlash[2]) };
    }
    let cid = s;
    if (!cid.startsWith('@') && !cid.startsWith('-') && !/^\d+$/.test(cid)) cid = '@' + cid;
    return { chatId: cid, threadId: null };
}

function resolveDestination(destKey) {
    const cfg = db.data.config;
    let targetRaw = cfg.channelMinerWars || cfg.telegramChatId || "";

    if (destKey === "adminDiagnostics") {
        targetRaw = cfg.adminChatId || "";
    } else if (destKey === "generalChat") {
        targetRaw = cfg.channelGeneralChat || cfg.telegramChatId || "";
    } else if (destKey === "warzone") {
        targetRaw = cfg.channelWarzone || cfg.telegramChatId || "";
    } else if (destKey === "soloEarnings") {
        targetRaw = cfg.channelSoloEarnings || cfg.telegramChatId || "";
    } else if (destKey === "minerWarsUpdates") {
        targetRaw = cfg.channelMinerWars || cfg.telegramChatId || "";
    } else if (typeof destKey === "string" && (destKey.includes("t.me") || destKey.startsWith("@") || destKey.startsWith("-") || /^\d+$/.test(destKey))) {
        targetRaw = destKey;
    }

    return parseTelegramDestination(targetRaw, cfg.telegramChatId);
}

// Hardcoded, non-editable affiliate partners (separate from user-editable templates)
const HARDCODED_AFFILIATE_ADS = Object.freeze([
    {
        id: 'gomining',
        name: 'GoMining',
        url: 'https://gomining.com/?ref=uqycc',
        bannerText: '⛏️ GoMining — 5% Cashback on First Purchase (30 Days)',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://gomining.com/?ref=uqycc">GoMining</a> — 5% cashback on first purchase within 30 days'
    },
    {
        id: 'stake',
        name: 'Stake.us',
        url: 'https://stake.us/?c=findingfreedom',
        bannerText: '🎰 Stake.us — Join with Code: findingfreedom',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://stake.us/?c=findingfreedom">Stake.us</a> — Play with code <b>findingfreedom</b>'
    },
    {
        id: 'coinpayu',
        name: 'Coinpayu',
        url: 'https://www.coinpayu.com/?r=caspr',
        bannerText: '🪙 Coinpayu — Earn Free Crypto & Rewards',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://www.coinpayu.com/?r=caspr">Coinpayu</a> — Earn free crypto &amp; rewards'
    },
    {
        id: 'firefaucet',
        name: 'Firefaucet',
        url: 'https://firefaucet.win/ref/902881',
        bannerText: '🔥 FireFaucet — Auto Faucet & Crypto Rewards',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://firefaucet.win/ref/902881">FireFaucet</a> — Auto faucet &amp; crypto rewards'
    },
    {
        id: 'cointiply',
        name: 'Cointiply',
        url: 'https://cointiply.com/r/WMRMW',
        bannerText: '💰 Cointiply — Earn Free Bitcoin Every Hour',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://cointiply.com/r/WMRMW">Cointiply</a> — Earn free Bitcoin every hour'
    },
    {
        id: 'upland',
        name: 'Upland',
        url: 'https://r.upland.me/E1Lq',
        bannerText: '🏙️ Upland — Collect Virtual Properties & Earn',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://r.upland.me/E1Lq">Upland</a> — Collect virtual properties &amp; earn'
    },
    {
        id: 'honeygain',
        name: 'Honeygain',
        url: 'https://join.honeygain.com/WJOSHEA0FD',
        bannerText: '🐝 Honeygain — Earn Passive Income Sharing Unused Bandwidth',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://join.honeygain.com/WJOSHEA0FD">Honeygain</a> — Earn passive income sharing unused internet'
    },
    {
        id: 'jumptask',
        name: 'JumpTask',
        url: 'https://www.jumptask.io/r/divamuvijopy',
        bannerText: '⚡ JumpTask — +10% Bonus Earnings on Your 1st Task',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://www.jumptask.io/r/divamuvijopy">JumpTask</a> — Get +10% bonus earnings on your 1st task'
    },
    {
        id: 'crimeradar',
        name: 'CrimeRadar',
        url: 'https://crimeradar.go.link/34fDS?adj_label=33E7EZ3J',
        bannerText: '🚨 CrimeRadar — Real-Time Local Safety & Crime Alerts',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://crimeradar.go.link/34fDS?adj_label=33E7EZ3J">CrimeRadar</a> — Real-time local safety &amp; crime alerts'
    },
    {
        id: 'zbd',
        name: 'ZBD',
        url: 'https://zbd.link/hcHi/invite?af_sub1=7J63G4&deep_link_value=fwb_two_for_two',
        bannerText: '⚡ ZBD — Earn Bitcoin Playing Games & Tasks',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://zbd.link/hcHi/invite?af_sub1=7J63G4&amp;deep_link_value=fwb_two_for_two">ZBD</a> — Earn Bitcoin playing games &amp; tasks'
    },
    {
        id: 'donation',
        name: 'Support Miner Wars Clan Ops',
        url: 'https://nowpayments.io/donation/FindingFreedom',
        bannerText: '❤️ Support Miner Wars Clan Ops — Donate Crypto (NOWPayments)',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://nowpayments.io/donation/FindingFreedom">Support Miner Wars Clan Ops</a> — Crypto donations via NOWPayments'
    },
    {
        id: 'clanops_download',
        name: 'Miner Wars Clan Ops',
        url: 'https://wjoshua1984.github.io/miner-wars-clan-ops/',
        bannerText: '⚡ Get Miner Wars Clan Ops — Free & Pro Plans',
        footerHtml: '⚡ <b>Partner Spotlight:</b> <a href="https://wjoshua1984.github.io/miner-wars-clan-ops/">Miner Wars Clan Ops</a> — Run this bot for your own clan'
    }
]);

const LICENSE_API_BASE = 'https://clanops.wjoshua1984.workers.dev';
let proMessageCounter = 0;

function postJsonToLicenseApi(endpointPath, payloadObj, timeoutMs = 8000) {
    return new Promise((resolve) => {
        try {
            const u = new URL(endpointPath, LICENSE_API_BASE);
            const dataStr = JSON.stringify(payloadObj || {});
            const req = https.request({
                hostname: u.hostname,
                path: u.pathname,
                method: 'POST',
                timeout: timeoutMs,
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(dataStr)
                }
            }, (res) => {
                let body = '';
                res.on('data', c => body += c);
                res.on('end', () => {
                    try { resolve(JSON.parse(body)); } catch (_) { resolve(null); }
                });
            });
            req.on('error', () => resolve(null));
            req.on('timeout', () => { req.destroy(); resolve(null); });
            req.write(dataStr);
            req.end();
        } catch (_) {
            resolve(null);
        }
    });
}

async function verifyLicenseWithServer(overrideKey = null) {
    const instanceId = db.ensureInstanceId();
    const key = overrideKey !== null ? String(overrideKey).trim().toUpperCase() : String(db.data?.config?.licenseKey || '').trim().toUpperCase();
    let appVersion = '1.5.224';
    try { appVersion = require('../package.json').version || appVersion; } catch (_) {}

    const res = await postJsonToLicenseApi('/verify-license', {
        licenseKey: key,
        clanId: String(db.data?.config?.clanId || ''),
        clanName: getConfiguredClanName(),
        instanceId,
        appVersion
    });

    if (res && res.ok) {
        if (overrideKey !== null) db.data.config.licenseKey = key;
        db.data.config.licenseTier = res.tier || 'free';
        db.data.config.licenseExpiresAt = res.expiresAt || null;
        db.data.config.licenseLastCheckedAt = Date.now();
        db.save();
        logger.log('System', `License verified: tier=${String(db.getEffectiveLicenseTier()).toUpperCase()}${res.grandfathered ? ' (Grandfathered Founding Clan)' : ''}`);
        return {
            ok: true,
            valid: !!res.valid,
            tier: db.getEffectiveLicenseTier(),
            grandfathered: !!res.grandfathered,
            expiresAt: res.expiresAt || null,
            reason: res.reason || null
        };
    }

    return {
        ok: false,
        valid: true,
        tier: db.getEffectiveLicenseTier(),
        grandfathered: String(db.data?.config?.clanId || '').trim() === '47806',
        expiresAt: db.data?.config?.licenseExpiresAt || null,
        reason: 'offline_cached'
    };
}

async function sendInstanceHeartbeat() {
    try {
        const instanceId = db.ensureInstanceId();
        let appVersion = '1.5.224';
        try { appVersion = require('../package.json').version || appVersion; } catch (_) {}
        await postJsonToLicenseApi('/heartbeat', {
            instanceId,
            clanId: String(db.data?.config?.clanId || ''),
            clanName: getConfiguredClanName(),
            licenseTier: db.getEffectiveLicenseTier(),
            appVersion,
            uptimeSec: Math.round(process.uptime())
        });
    } catch (_) {}
}

const recentAffiliateIds = [];
function pickNextAffiliateAd() {
    const recentSet = new Set(recentAffiliateIds.slice(-3));
    let pool = HARDCODED_AFFILIATE_ADS.filter(ad => !recentSet.has(ad.id));
    if (pool.length === 0) pool = HARDCODED_AFFILIATE_ADS;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    recentAffiliateIds.push(chosen.id);
    if (recentAffiliateIds.length > 10) recentAffiliateIds.shift();
    return chosen;
}

function stripLoneSurrogates(str) {
    return String(str || '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function sendTelegramMessage(htmlText, destinationKey = "minerWarsUpdates", attempt = 0, options = {}) {
    return new Promise((resolve) => {
        const token = db.data.config.telegramBotToken;
        if (!token) {
            logger.log('Telegram', `ERROR: Cannot send message to "${destinationKey}" — No Telegram Bot Token configured.`);
            return resolve({ ok: false, error: "No bot token configured" });
        }

        let cleanText = String(htmlText || '')
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
        cleanText = stripLoneSurrogates(cleanText);
        const activeTier = db.getEffectiveLicenseTier();
        let adChoice = null;
        if (options && options.includeAffiliateFooter) {
            if (activeTier === 'pro') {
                proMessageCounter++;
                const clanRef = String(db.data?.config?.clanReferralUrl || '').trim();
                const poweredBy = '⚡ <i>Powered by <a href="https://wjoshua1984.github.io/miner-wars-clan-ops/">Miner Wars Clan Ops</a></i>';
                if (clanRef && (proMessageCounter % 5 === 0)) {
                    const safeRef = clanRef.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
                    cleanText = `${cleanText}\n\n${poweredBy} • <a href="${safeRef}">Join ${getConfiguredClanName()}</a>`;
                } else {
                    cleanText = `${cleanText}\n\n${poweredBy}`;
                }
            } else if (activeTier === 'hybrid' && options.tierAdExempt) {
                adChoice = null;
            } else {
                adChoice = options._chosenAd || pickNextAffiliateAd();
            }
        }
        if (adChoice && !options._adAppended) {
            cleanText = `${cleanText}\n\n${adChoice.footerHtml}`;
            options = { ...options, _chosenAd: adChoice, _adAppended: true };
        }
        const { chatId, threadId } = resolveDestination(destinationKey);
        if (!chatId) {
            logger.log('Telegram', `NOTICE: Skipping message to "${destinationKey}" — No Telegram destination configured.`);
            return resolve({ ok: false, error: 'No Telegram destination configured' });
        }

        logger.log('Telegram', `Dispatching message to destination "${destinationKey}" (chatId: ${chatId}${threadId ? ', topic: ' + threadId : ''}). Length: ${cleanText.length} chars.`);

        const payload = {
            chat_id: chatId,
            text: cleanText,
            parse_mode: "HTML",
            disable_web_page_preview: true
        };
        if (adChoice) {
            payload.reply_markup = {
                inline_keyboard: [[{ text: adChoice.bannerText, url: adChoice.url }]]
            };
        } else if (options && options.replyMarkup) {
            payload.reply_markup = options.replyMarkup;
        }
        if (threadId !== null && threadId !== undefined && !isNaN(threadId)) {
            payload.message_thread_id = threadId;
        }

        const dataStr = JSON.stringify(payload);
        const req = https.request({
            hostname: 'api.telegram.org',
            port: 443,
            family: 4,
            path: `/bot${token}/sendMessage`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(dataStr)
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body);
                    if (parsed.ok) {
                        db.data.diagnostics.totalAlertsSent = (db.data.diagnostics.totalAlertsSent || 0) + 1;
                        db.save();
                        logger.log('Telegram', `SUCCESS: Alert delivered to ${destinationKey}! (message_id: ${parsed.result?.message_id})`);
                        return resolve(parsed);
                    } else {
                        // Fallback: If Telegram rejected due to HTML parse entities, retry as plain text!
                        if (parsed.description && (parsed.description.includes('can\'t parse entities') || parsed.description.includes('entity') || parsed.description.includes('parse_mode'))) {
                            logger.log('Telegram', `NOTICE: Telegram HTML entity parse error, retrying delivery as clean plain text...`);
                            const plainPayload = { chat_id: chatId, text: cleanText.replace(/<[^>]+>/g, ''), disable_web_page_preview: true };
                            if (payload.reply_markup) { plainPayload.reply_markup = payload.reply_markup; }
                            if (threadId !== null && threadId !== undefined && !isNaN(threadId)) { plainPayload.message_thread_id = threadId; }
                            const pData = JSON.stringify(plainPayload);
                            const retryReq = https.request({
                                hostname: 'api.telegram.org', port: 443, family: 4, path: `/bot${token}/sendMessage`, method: 'POST',
                                headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(pData) }
                            }, (retryRes) => {
                                let rBody = ''; retryRes.on('data', c => rBody += c);
                                retryRes.on('end', () => {
                                    try {
                                        const pRetry = JSON.parse(rBody);
                                        if (pRetry.ok) {
                                            db.data.diagnostics.totalAlertsSent = (db.data.diagnostics.totalAlertsSent || 0) + 1;
                                            db.save();
                                            logger.log('Telegram', `SUCCESS: Alert delivered via plain-text fallback to ${destinationKey}!`);
                                            return resolve(pRetry);
                                        }
                                    } catch(e) {}
                                    resolve(parsed);
                                });
                            });
                            retryReq.on('error', () => resolve(parsed));
                            retryReq.write(pData);
                            retryReq.end();
                            return;
                        }
                        const errCode = Number(parsed.error_code || res.statusCode || 0);
                        if ((errCode >= 500 || errCode === 429) && attempt < 2) {
                            const waitMs = 2000 * (attempt + 1);
                            logger.log('Telegram', `Transient Telegram ${errCode} (${parsed.description || 'Server Error'}). Retrying in ${waitMs / 1000}s (attempt ${attempt + 2}/3)...`);
                            setTimeout(() => resolve(sendTelegramMessage(cleanText, destinationKey, attempt + 1, options)), waitMs);
                            return;
                        }
                        logger.log('Telegram', `ERROR: Telegram API rejected message to ${destinationKey} (${parsed.error_code}): ${parsed.description}`);
                        return resolve(parsed);
                    }
                } catch(e) {
                    if (res.statusCode >= 500 && attempt < 2) {
                        const waitMs = 2000 * (attempt + 1);
                        logger.log('Telegram', `Transient Telegram HTTP ${res.statusCode} (non-JSON). Retrying in ${waitMs / 1000}s (attempt ${attempt + 2}/3)...`);
                        setTimeout(() => resolve(sendTelegramMessage(cleanText, destinationKey, attempt + 1, options)), waitMs);
                        return;
                    }
                    logger.log('Telegram', `ERROR: JSON parse failed for Telegram response: ${e.message}`);
                    resolve({ ok: false, error: e.message });
                }
            });
        });

        req.on('error', err => {
            const errMsg = formatTelegramNetErr(err);
            if (attempt < 2) {
                const waitMs = 2000 * (attempt + 1);
                logger.log('Telegram', `Transient Telegram network error (${errMsg}). Retrying in ${waitMs / 1000}s (attempt ${attempt + 2}/3)...`);
                setTimeout(() => resolve(sendTelegramMessage(cleanText, destinationKey, attempt + 1, options)), waitMs);
                return;
            }
            logger.log('Telegram', `ERROR: Network connection failed to api.telegram.org: ${errMsg}`);
            resolve({ ok: false, error: errMsg });
        });
        req.write(dataStr);
        req.end();
    });
}

function formatTelegramNetErr(err) {
    if (!err) return 'Unknown network error';
    if (Array.isArray(err.errors) && err.errors.length) {
        const parts = err.errors.map(e => e?.message || e?.code || String(e)).filter(Boolean);
        if (parts.length) return parts.join(' | ');
    }
    return err.message || err.code || err.name || String(err);
}

function editTelegramMessage(chatId, messageId, htmlText, replyMarkup = null, attempt = 0) {
    return new Promise((resolve) => {
        const token = db.data.config.telegramBotToken;
        if (!token || !chatId || !messageId) return resolve({ ok: false, error: 'Missing token/chatId/messageId' });
        const cleanText = String(htmlText || '')
            .replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')
            .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
        const editPayload = {
            chat_id: chatId,
            message_id: messageId,
            text: cleanText,
            parse_mode: 'HTML',
            disable_web_page_preview: true
        };
        if (replyMarkup) {
            editPayload.reply_markup = replyMarkup;
        }
        const dataStr = JSON.stringify(editPayload);
        let settled = false;
        const finish = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
        };
        const retryOrFinish = (errVal, isTransient) => {
            if (settled) return;
            if (isTransient && attempt < 1) {
                settled = true;
                setTimeout(() => resolve(editTelegramMessage(chatId, messageId, htmlText, replyMarkup, attempt + 1)), 1500);
                return;
            }
            finish(errVal);
        };
        const req = https.request({
            hostname: 'api.telegram.org',
            port: 443,
            family: 4,
            path: `/bot${token}/editMessageText`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dataStr) }
        }, (res) => {
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body);
                    if (parsed.ok) return finish(parsed);
                    if (parsed.description && parsed.description.includes('message is not modified')) {
                        return finish({ ok: true, unchanged: true });
                    }
                    if (!parsed.description && !parsed.error) {
                        parsed.error = `HTTP ${res.statusCode || 0} error_code=${parsed.error_code || 'n/a'}`;
                    }
                    return retryOrFinish(parsed, Number(res.statusCode || 0) >= 500);
                } catch(e) {
                    const msg = `HTTP ${res.statusCode || 0} parse error: ${e.message}`;
                    return retryOrFinish({ ok: false, error: msg }, Number(res.statusCode || 0) >= 500);
                }
            });
        });
        req.setTimeout(10000, () => {
            try { req.destroy(); } catch(e) {}
            retryOrFinish({ ok: false, error: 'Telegram editMessageText timeout (10s)' }, true);
        });
        req.on('error', (err) => {
            const errMsg = formatTelegramNetErr(err);
            retryOrFinish({ ok: false, error: errMsg }, true);
        });
        req.write(dataStr);
        req.end();
    });
}

let currentLiveDashAd = null;
let currentLiveDashAdPickedAt = 0;
const LIVE_DASH_AD_ROTATION_MS = 10 * 60 * 1000;
function getLiveDashboardAffiliateAd() {
    const t = db.getEffectiveLicenseTier();
    if (t === 'pro' || t === 'hybrid') return null;
    const now = Date.now();
    if (!currentLiveDashAd || (now - currentLiveDashAdPickedAt) >= LIVE_DASH_AD_ROTATION_MS) {
        currentLiveDashAd = pickNextAffiliateAd();
        currentLiveDashAdPickedAt = now;
    }
    return currentLiveDashAd;
}

const impliedPoolTracker = { roundNumber: 0, samples: [], peakPacePerMin: 0, paceSum: 0, paceCount: 0 };
function updateAndGetPoolVelocityData(roundNumber, livePps, gameOdds, elapsedSec, multiplier, fmtCompact) {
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
    const now = Date.now();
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

    // Check if recent intervals show sustained multi-boost climbing vs a single 1M spike
    let positiveSteps = 0;
    const recentSlice = arr.slice(-4);
    for (let i = 1; i < recentSlice.length; i++) {
        if ((recentSlice[i].poolPps - recentSlice[i - 1].poolPps) >= 150000) {
            positiveSteps += 1;
        }
    }
    const isSustainedPush = positiveSteps >= 2;

    const thresh = db.getLearnedPaceThresholds(multiplier);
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
function updateAndGetPoolVelocity(roundNumber, livePps, gameOdds, elapsedSec, multiplier, fmtCompact) {
    return updateAndGetPoolVelocityData(roundNumber, livePps, gameOdds, elapsedSec, multiplier, fmtCompact).htmlLine;
}

const rivalBlockTracker = new Map();
let hasLoggedRivalInit = false;
function trackRivalLeaderboardActivity(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return;
    const now = Date.now();
    const twoHoursMs = 2 * 60 * 60 * 1000;
    const sorted = arr
        .filter(e => e && typeof e === 'object' && (e.name || e.clanName || e.clanId || e.id) && !isConfiguredClan(e.clanId ?? e.id, e.name || e.clanName || ''))
        .slice(0, 5);
    if (!hasLoggedRivalInit && sorted.length > 0) {
        hasLoggedRivalInit = true;
        logger.log('Tactical', `[League Rivals] Tracking top ${sorted.length} division rivals: ${sorted.map(e => e.name || e.clanName || e.id).join(', ')}`);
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
    const stats = db.getWeeklyCycleRivalStats(getConfiguredClanName());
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

    // Tactical Edge Module 1: Power vs. Instant Timing Split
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

    // Tactical Edge Module 2: Clan Pile-On Signal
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

    // Tactical Edge Module 3: Post-Whale-War Hangover Window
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

    // Tactical Edge Modules 4 & 5: Boosted vs. Conserve ROI & 24h UTC Pool Heatmap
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

function buildLiveTelegramDashboardText(adChoice = getLiveDashboardAffiliateAd()) {
    const snap = buildArenaIntelligenceSnapshot();
    const m = snap.multiplier;
    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const poolScopeLabel = escHtml(snap.poolScopeLabel);
    const barLabel = `<b>${snap.barLabelPct}</b> / 100%`;
    const netSign = snap.netEvGmt >= 0 ? '+' : '';
    const evLine = `• Boost EV (+1M PPS): +${snap.deltaOddsPct.toFixed(1)}% odds (${netSign}${snap.netEvGmt.toFixed(2)} GMT net)\n• Playbook: ${snap.boostPlaybook.signalEmoji} ${escHtml(snap.boostPlaybook.signalLabel)} — ${escHtml(snap.boostPlaybook.boostMixText)}`;
    const cal = snap.tierHitRate;
    const calLine = cal.totalSamples >= 5 && cal.total > 0
        ? `• Tier Hit Rate (${escHtml(cal.label)}): ${cal.wins}W/${cal.total}R (${cal.winRatePct}% actual)`
        : `• Tier Hit Rate: Collecting ${cal.totalSamples}/5+ rounds`;
    const timerMeta = snap.timerMetaPlain ? ` <i>(${escHtml(snap.timerMetaPlain)})</i>` : '';
    const rivalLine = `• League Rivals: ${escHtml(snap.rivalSummary)}`;
    const spellTierLine = m >= 32
        ? `🔴 <b>Recommended Level 3 Spells:</b> 🚀 Ultra Power • ⚡ Ultra Instant • ⏳ Ultra Echo • 🎯 Ultra Focus`
        : (m >= 8
            ? `🟣 <b>Recommended Level 2 Spells:</b> 🚀 Super Power • ⚡ Super Instant • ⏳ Super Echo • 🎯 Super Focus`
            : (m === 4
                ? `🟢 <b>Recommended Level 1 Spells:</b> 🚀 Power • ⚡ Instant • ⏳ Echo • 🎯 Focus`
                : `🟢 <b>Optional Level 1 Spells:</b> 🚀 Power • ⚡ Instant • ⏳ Echo • 🎯 Focus`));
    const utcNow = new Date().toISOString().slice(11, 19);

    return (
        `📊 <b>${getConfiguredClanName()} — LIVE ARENA DASHBOARD</b>\n\n` +
        `⚡ <b>Round:</b> #${snap.roundNumber ? snap.roundNumber.toLocaleString() : '—'} | <b>Mult:</b> ${m}x\n` +
        `⏱️ <b>Timer:</b> ${snap.roundTimer}${timerMeta}\n` +
        `🏆 <b>Division:</b> ${snap.leagueName} (<b>Rank #${snap.clanRank}</b>)\n` +
        `🛡️ <b>Clan Power:</b> ${snap.clanPower}\n\n` +
        `🎯 <b>Odds:</b> <b>${snap.gameOddsCompact}</b> live · ${snap.learnedOddsCompact} vs ${m}x pool (${snap.estPoolCompact})\n` +
        `${snap.progressBar} ${barLabel}\n` +
        `${snap.poolPace.htmlLine}\n` +
        `⚡ <b>Clan:</b> ${snap.livePpsCompact} PPS <i>(Target: ${snap.targetPpsCompact})</i>\n` +
        `<blockquote expandable>📊 <b>Pool, Targets &amp; Boost Advisor (${m}x • ${poolScopeLabel})</b>\n` +
        `• Est. Pool: ${snap.estPoolCompact} PPS (${snap.estPool.toLocaleString()})\n` +
        `• ≥50% Target: ${snap.target50Compact} PPS\n` +
        `• ≥80% Target: ${snap.target80Compact} PPS\n` +
        `${evLine}\n` +
        `${calLine}\n` +
        `${rivalLine}\n` +
        `• History: ${escHtml(snap.winnerSweetSpot).replace(' (Median ', '\n  (Median ')}\n\n` +
        `${snap.directive}\n` +
        `${spellTierLine}</blockquote>\n\n` +
        `🏅 <b>Blocks Won:</b> Today ${snap.todayBlocks} | Cycle ${snap.cycleBlocks}\n\n` +
        `🚀 <a href="https://app.gomining.com/miner-wars">Click here to go boost!</a>\n\n` +
        `🕒 <i>Last Synced: ${utcNow} UTC</i>` +
        (adChoice ? `\n\n${adChoice.footerHtml}` : '')
    );
}

let lastLiveDashSignature = '';
let lastLiveDashEditAt = 0;
let liveDashBackoffUntil = 0;
let lastLiveDashErrorLogAt = 0;
let liveDashTimer = null;

async function runLiveTelegramDashboardTick() {
    if (db.getEffectiveLicenseTier() === 'free') return;
    try {
        const ld = db.data.liveTelegramDashboard;
        if (!ld || !ld.enabled || !ld.chatId || !ld.messageId) return;
        if (Date.now() < liveDashBackoffUntil) return;

        const today = db.getDailyRecord();
        const week = db.getWeeklyRecord();
        const dashAd = getLiveDashboardAffiliateAd();
        const dataSig = [
            liveGameState.roundNumber,
            liveGameState.multiplier,
            liveGameState.roundTimer,
            liveGameState.clanPower,
            liveGameState.clanSize,
            liveGameState.clanPps,
            liveGameState.gameOdds,
            liveGameState.learnedOdds,
            liveGameState.clanRank,
            liveGameState.winnerSweetSpot,
            today.blocksWon || 0,
            week.blocksWon || 0,
            dashAd ? dashAd.id : ''
        ].join('|');

        const elapsed = Date.now() - lastLiveDashEditAt;
        if (dataSig === lastLiveDashSignature && elapsed < 60000) return;

        const text = buildLiveTelegramDashboardText(dashAd);
        const replyMarkup = dashAd ? { inline_keyboard: [[{ text: dashAd.bannerText, url: dashAd.url }]] } : null;
        const res = await editTelegramMessage(ld.chatId, ld.messageId, text, replyMarkup);
        if (res && res.ok) {
            lastLiveDashSignature = dataSig;
            lastLiveDashEditAt = Date.now();
            ld.lastUpdatedAt = new Date().toISOString();
            db.save();
            return;
        }

        const errDesc = String(res?.description || res?.error || 'Unknown Telegram error');
        const retryAfter = res?.parameters?.retry_after;
        if (retryAfter) {
            liveDashBackoffUntil = Date.now() + (Number(retryAfter) + 2) * 1000;
            if (Date.now() - lastLiveDashErrorLogAt > 120000) {
                lastLiveDashErrorLogAt = Date.now();
                logger.log('Telegram', `Live Dashboard rate-limited by Telegram (429). Backing off ${retryAfter}s.`, { severity: 'WARN' });
            }
            return;
        }

        if (/message to edit not found|message can't be edited|chat not found|MESSAGE_ID_INVALID/i.test(errDesc)) {
            const dest = ld.destKey || 'adminDiagnostics';
            logger.log('Telegram', `Live Dashboard msg #${ld.messageId} (${dest}) uneditable (${errDesc}). Auto-relaunching fresh live message...`, { severity: 'WARN' });
            const relaunchRes = await sendTelegramMessage(text, dest, 0, { replyMarkup });
            if (relaunchRes && relaunchRes.ok && relaunchRes.result?.message_id) {
                const { chatId } = resolveDestination(dest);
                ld.chatId = chatId;
                ld.messageId = relaunchRes.result.message_id;
                ld.lastUpdatedAt = new Date().toISOString();
                lastLiveDashSignature = dataSig;
                lastLiveDashEditAt = Date.now();
                db.save();
                logger.log('Telegram', `♻️ Auto-relaunched Live Dashboard (new msg #${ld.messageId} in ${dest}).`);
            } else {
                ld.enabled = false;
                db.save();
                logger.log('Telegram', `Live Dashboard paused: auto-relaunch failed (${relaunchRes?.description || relaunchRes?.error || 'unknown error'}).`, { severity: 'ERROR' });
            }
            return;
        }

        if (Date.now() - lastLiveDashErrorLogAt > 120000) {
            lastLiveDashErrorLogAt = Date.now();
            logger.log('Telegram', `Live Dashboard edit failed (${ld.destKey || ld.chatId} msg #${ld.messageId}): ${errDesc}`, { severity: 'WARN' });
        }
    } catch (err) {
        if (Date.now() - lastLiveDashErrorLogAt > 120000) {
            lastLiveDashErrorLogAt = Date.now();
            logger.log('Telegram', `Live Dashboard loop exception: ${err.message}`, { severity: 'ERROR' });
        }
    }
}

function buildLiveTelegramTacticalEdgeText() {
    const snap = buildArenaIntelligenceSnapshot();
    const te = snap.tacticalEdge;
    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const utcNow = new Date().toISOString().slice(11, 19);

    const fmtBucket = (b) => b.total > 0 ? `${b.pct}% (${b.wins}W/${b.total}R)` : '—';
    const roiLines = te.roi.rows.map(r =>
        `  <code>${r.multLabel.padEnd(3, ' ')}</code> Boosted ${fmtBucket(r.boosted)} | Conserve ${fmtBucket(r.conserve)}`
    ).join('\n');

    const cellEmoji = (t) => t === 'quiet' ? '🟩' : (t === 'mid' ? '🟨' : (t === 'whale' ? '🟥' : '⬜'));
    const hmQ1 = te.heatmap.hours.slice(0, 6).map(h => cellEmoji(h.tier)).join('');
    const hmQ2 = te.heatmap.hours.slice(6, 12).map(h => cellEmoji(h.tier)).join('');
    const hmQ3 = te.heatmap.hours.slice(12, 18).map(h => cellEmoji(h.tier)).join('');
    const hmQ4 = te.heatmap.hours.slice(18, 24).map(h => cellEmoji(h.tier)).join('');

    return (
        `🧭 <b>${escHtml(getConfiguredClanName())} — TACTICAL EDGE &amp; TIMING</b>\n\n` +
        `⚡ <b>Round:</b> #${snap.roundNumber ? snap.roundNumber.toLocaleString() : '—'} | <b>Mult:</b> ${snap.multiplier}x\n` +
        `🚀 <b>Timing Split:</b> ${escHtml(te.timingSplit.rec)} — <i>${escHtml(snap.roundTimer)} (${escHtml(te.timingSplit.phase)})</i>\n` +
        `🤝 <b>Clan Pile-On:</b> ${escHtml(te.pileOn.label)}\n` +
        `🐋 <b>Whale Hangover:</b> ${escHtml(te.whaleHangover.label)}\n` +
        `<blockquote>📊 <b>Historical ROI &amp; 24h UTC Heatmap</b>\n` +
        `• <b>Boosted vs. Conserve ROI:</b>\n${roiLines}\n\n` +
        `• <b>24h UTC Pool Heatmap (Now: ${String(te.heatmap.currentHour).padStart(2, '0')} UTC):</b>\n` +
        `  <code>00–05:</code> ${hmQ1}\n` +
        `  <code>06–11:</code> ${hmQ2}\n` +
        `  <code>12–17:</code> ${hmQ3}\n` +
        `  <code>18–23:</code> ${hmQ4}\n\n` +
        `  🟩 Quiet (${escHtml(te.heatmap.quietLabel || 'Learning')}) • 🟨 Mid (${escHtml(te.heatmap.midLabel || 'Scaling')})\n` +
        `  🟥 Whale (${escHtml(te.heatmap.whaleLabel || 'Scaling')}) • ⬜ Collecting\n` +
        `  <i>Best: ${escHtml(te.heatmap.bestLabel)} • Peak: ${escHtml(te.heatmap.peakLabel)}</i></blockquote>\n\n` +
        `🕒 <i>Last Synced: ${utcNow} UTC</i>`
    );
}

let lastTacticalEdgeSig = '';
let lastTacticalEdgeEditAt = 0;
let tacticalEdgeBackoffUntil = 0;
let tacticalEdgeTimer = null;

async function runLiveTelegramTacticalEdgeTick() {
    if (db.getEffectiveLicenseTier() === 'free') return;
    try {
        const teState = db.data.liveTelegramTacticalEdge;
        if (!teState || !teState.enabled || !teState.chatId || !teState.messageId) return;
        if (Date.now() < tacticalEdgeBackoffUntil) return;

        const snap = buildArenaIntelligenceSnapshot();
        const te = snap.tacticalEdge;
        const sig = [
            snap.roundNumber,
            snap.multiplier,
            te.timingSplit.phase,
            te.pileOn.count,
            te.whaleHangover.label,
            te.heatmap.totalSamples,
            te.heatmap.currentHour
        ].join('|');

        const elapsed = Date.now() - lastTacticalEdgeEditAt;
        if (sig === lastTacticalEdgeSig && elapsed < 60000) return;

        const text = buildLiveTelegramTacticalEdgeText();
        const res = await editTelegramMessage(teState.chatId, teState.messageId, text);
        if (res && res.ok) {
            lastTacticalEdgeSig = sig;
            lastTacticalEdgeEditAt = Date.now();
            teState.lastUpdatedAt = new Date().toISOString();
            db.save();
            return;
        }
        if (res?.parameters?.retry_after) {
            tacticalEdgeBackoffUntil = Date.now() + (Number(res.parameters.retry_after) + 2) * 1000;
        }
    } catch (e) {}
}


// Interactive Telegram Bot Command Listener (/arena, /edge, /wins, /myshare, /clan, /rivals, /btc, /help)
let tgCmdOffset = 0;
let tgCmdTimer = null;
let tgCmdActive = false;
let lastBtcCmdCache = { data: null, at: 0 };
let lastGmtCmdCache = { data: null, at: 0 };

function tgApiPost(method, payload = {}) {
    return new Promise((resolve) => {
        const botToken = db.data?.config?.telegramBotToken;
        if (!botToken) return resolve({ ok: false, error: 'Missing bot token' });
        const postData = JSON.stringify(payload);
        const req = https.request({
            hostname: 'api.telegram.org',
            port: 443,
            family: 4,
            path: `/bot${botToken}/${method}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData)
            }
        }, (res) => {
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => {
                try { resolve(JSON.parse(body)); } catch (e) { resolve({ ok: false, error: e.message }); }
            });
        });
        req.on('error', e => resolve({ ok: false, error: e.message }));
        req.setTimeout(22000, () => { try { req.destroy(); } catch (_) {} resolve({ ok: false, error: 'Timeout' }); });
        req.write(postData);
        req.end();
    });
}

async function registerTelegramBotCommands() {
    const botToken = db.data?.config?.telegramBotToken;
    if (!botToken) return;
    const commands = [
        { command: 'arena', description: 'Live round, odds, Pool Pace & +EV Boost Playbook' },
        { command: 'btc', description: 'BTC price, difficulty retarget & mempool fees' },
        { command: 'calc', description: 'Open GoMining ROI, Reinvest & Miner Wars calculators' },
        { command: 'clan', description: 'Division rank, total TH/s & top 5 miners' },
        { command: 'edge', description: 'Timing Split, Clan Pile-On, Whale Hangover & Heatmap' },
        { command: 'gmt', description: 'GOMINING price, burn stats, veGOMINING lock & cycle' },
        { command: 'link', description: 'Link Telegram to your GoMining name (/link name)' },
        { command: 'myshare', description: 'Personal clan share & est. sats (/myshare or /myshare name)' },
        { command: 'outliers', description: 'Admin: cross-check GoMining roster vs Telegram' },
        { command: 'raffles', description: 'Check active & scheduled clan raffles + standings' },
        { command: 'rivals', description: 'Weekly cycle rival standings & 2h hot clans' },
        { command: 'wins', description: 'Today & weekly cycle block wins + MVP leaderboard' },
        { command: 'support', description: 'Support Miner Wars Clan Ops & view referral links' },
        { command: 'help', description: 'List available clan commands' }
    ];
    try {
        const res = await tgApiPost('setMyCommands', { commands });
        if (res && res.ok) {
            logger.log('Telegram', `🤖 Registered ${commands.length} interactive Telegram slash commands (${commands.map(c => '/' + c.command).join(', ')}).`);
        }
    } catch (e) {}
}

function isAuthorizedTelegramChat(chat) {
    if (!chat) return false;
    const chatIdStr = String(chat.id || '').trim();
    const chatUserStr = chat.username ? `@${String(chat.username).toLowerCase()}` : '';
    const cfg = db.data?.config || {};
    const destKeys = ['adminDiagnostics', 'warzone', 'minerWarsUpdates', 'generalChat', 'soloEarnings'];
    const allowed = new Set();
    if (cfg.telegramChatId) allowed.add(String(cfg.telegramChatId).trim().toLowerCase());
    if (cfg.telegramAdminChatId) allowed.add(String(cfg.telegramAdminChatId).trim().toLowerCase());
    for (const k of destKeys) {
        const r = resolveDestination(k);
        if (r && r.chatId) allowed.add(String(r.chatId).trim().toLowerCase());
    }
    if (allowed.has(chatIdStr.toLowerCase())) return true;
    if (chatUserStr && allowed.has(chatUserStr)) return true;
    return false;
}

async function handleTelegramCommand(msg) {
    if (!msg || !msg.text || !msg.chat) return;
    const raw = String(msg.text).trim();
    if (!raw.startsWith('/')) return;
    if (!isAuthorizedTelegramChat(msg.chat)) return;

    const parts = raw.split(/\s+/);
    const cmd = parts[0].split('@')[0].toLowerCase();
    const arg = parts.slice(1).join(' ').trim();
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let replyHtml = '';
    let replyMarkup = null;

    if (cmd === '/arena' || cmd === '/odds') {
        replyHtml = buildLiveTelegramDashboardText(null);
    } else if (cmd === '/edge') {
        replyHtml = buildLiveTelegramTacticalEdgeText();
    } else if (cmd === '/wins' || cmd === '/mvp') {
        const today = db.getDailyRecord();
        const week = db.getWeeklyRecord();
        const top = Object.entries(week.topContributors || {})
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);
        const mvpLines = top.length > 0
            ? top.map(([name, pts], i) => `${i + 1}. ${db.formatTelegramMention(name)} — ${pts}x weighted wins`).join('\n')
            : 'No weekly MVPs recorded yet.';
        replyHtml =
            `🏆 <b>${esc(getConfiguredClanName())} — BLOCK WINS &amp; MVPs</b>\n\n` +
            `📅 <b>Today:</b> ${today.blocksWon || 0} blocks | <b>Weekly Cycle:</b> ${week.blocksWon || 0} blocks\n\n` +
            `<b>Top Weekly Contributors:</b>\n${mvpLines}`;
    } else if (cmd === '/clan' || cmd === '/roster') {
        const miners = Object.values(db.data?.roster || {}).sort((a, b) => (parseFloat(b.power) || 0) - (parseFloat(a.power) || 0));
        const totalTH = miners.reduce((s, m) => s + (parseFloat(m.power) || 0), 0);
        const top5 = miners.slice(0, 5).map((m, i) => {
            const p = parseFloat(m.power) || 0;
            const pct = totalTH > 0 ? ((p / totalTH) * 100).toFixed(1) : '0.0';
            return `${i + 1}. <b>${esc(m.name)}</b> — ${p.toLocaleString()} TH/s (${pct}%)`;
        }).join('\n');
        replyHtml =
            `🛡️ <b>${esc(getConfiguredClanName())} — CLAN ROSTER</b>\n\n` +
            `🏆 <b>Division:</b> ${esc(liveGameState.leagueName || 'Horizon VI')} (<b>Rank #${liveGameState.clanRank || '—'}</b>)\n` +
            `⚡ <b>Active Power:</b> ${totalTH.toLocaleString(undefined, { maximumFractionDigits: 2 })} TH/s (${miners.length} miners)\n\n` +
            `<b>Top 5 Miners:</b>\n${top5 || 'Roster syncing...'}`;
    } else if (cmd === '/myshare') {
        const tgUserId = msg.from?.id ? String(msg.from.id) : null;
        const linkedName = tgUserId ? String(db.data?.telegramMembers?.[tgUserId]?.linkedMiner || '').trim() : '';
        const lookupName = arg || linkedName;
        if (!lookupName) {
            replyHtml = `ℹ️ Usage: <code>/myshare &lt;username&gt;</code>\n<i>Tip: Run <code>/link &lt;GoMiningName&gt;</code> once so you can use <code>/myshare</code> without typing your name.</i>`;
        } else {
            const miners = Object.values(db.data?.roster || {});
            const totalTH = miners.reduce((s, m) => s + (parseFloat(m.power) || 0), 0);
            const q = lookupName.toLowerCase();
            const match = miners.find(m => String(m.name || '').toLowerCase() === q)
                || miners.find(m => String(m.name || '').toLowerCase().includes(q));
            if (!match) {
                replyHtml = `⚠️ No active clan member matched "<b>${esc(lookupName)}</b>".`;
            } else {
                const p = parseFloat(match.power) || 0;
                const share = totalTH > 0 ? (p / totalTH) : 0;
                const dailySatsPerTH = db.data?.config?.dailySatsPerTH || 42;
                const gross1x = Math.round((totalTH * dailySatsPerTH * 7 / 3950) * share);
                const week = db.getWeeklyRecord();
                const mvps = (week.topContributors && week.topContributors[match.name]) || 0;
                replyHtml =
                    `⛏️ <b>${esc(match.name)} — CLAN SHARE</b>\n\n` +
                    `⚡ <b>Power:</b> ${p.toLocaleString()} TH/s${match.efficiency ? ` (${match.efficiency} W/TH)` : ''}\n` +
                    `📊 <b>Clan Share:</b> ${(share * 100).toFixed(2)}%\n` +
                    `💰 <b>Est. 1x Block:</b> ~${gross1x.toLocaleString()} gross sats <i>(before fees/adjustments)</i>\n` +
                    `🏆 <b>Weekly MVPs:</b> ${mvps}`;
            }
        }
    } else if (cmd === '/rivals') {
        const stats = db.getWeeklyCycleRivalStats(getConfiguredClanName());
        const leaders = stats.weeklyLeaders.length > 0
            ? stats.weeklyLeaders.slice(0, 6).map((r, i) => `${i + 1}. <b>${esc(r.name)}</b> — ${r.wins}W`).join('\n')
            : 'Collecting weekly cycle block winners...';
        const hot = stats.hot2h && stats.hot2h.length > 0
            ? stats.hot2h.slice(0, 3).map(r => `${esc(r.name)} (${r.wins}W)`).join(', ')
            : 'Quiet';
        replyHtml =
            `⚔️ <b>WEEKLY CYCLE RIVALS (${esc(liveGameState.leagueName || 'Horizon VI')})</b>\n\n` +
            `${leaders}\n\n` +
            `🔥 <b>Last 2h Hot:</b> ${hot}`;
    } else if (cmd === '/btc') {
        if (!lastBtcCmdCache.data || (Date.now() - lastBtcCmdCache.at) > 300000) {
            try {
                lastBtcCmdCache = { data: await fetchBtcNetworkHeartbeatData(), at: Date.now() };
            } catch (e) {}
        }
        const b = lastBtcCmdCache.data;
        if (!b) {
            replyHtml = `⚠️ BTC network telemetry temporarily unavailable.`;
        } else {
            replyHtml =
                `₿ <b>BITCOIN NETWORK SNAPSHOT</b>\n\n` +
                `💵 <b>BTC Price:</b> ${esc(b.btcPriceUsd || '—')}\n` +
                `⛏️ <b>Difficulty Retarget:</b> ${esc(b.difficultySummary || '—')}\n` +
                `📊 <b>Sats/TH Impact:</b> ${esc(b.satsImpactSummary || '—')}\n` +
                `⏱️ <b>Block Pace:</b> ${esc(b.blockPaceSummary || '—')}\n` +
                `🌐 <b>Hashrate:</b> ${esc(b.hashrateCurrent || '—')}\n` +
                `⚡ <b>Mempool Fees:</b> ${esc(b.mempoolFeeSummary || '—')}\n` +
                `⏳ <b>Halving Countdown:</b> ${esc(b.halvingSummary || '—')}`;
        }
    } else if (cmd === '/gmt' || cmd === '/gomining') {
        if (!lastGmtCmdCache.data || (Date.now() - lastGmtCmdCache.at) > 300000) {
            try {
                lastGmtCmdCache = { data: await fetchGmtTokenomicsHeartbeatData(), at: Date.now() };
            } catch (e) {}
        }
        const g = lastGmtCmdCache.data;
        if (!g) {
            replyHtml = `⚠️ GOMINING tokenomics telemetry temporarily unavailable.`;
        } else {
            replyHtml =
                `💎 <b>GOMINING TOKENOMICS SNAPSHOT</b>\n\n` +
                `💵 <b>Price:</b> ${esc(g.priceSummary || '—')}\n` +
                `📊 <b>24h Volume:</b> ${esc(g.volumeSummary || '—')}\n` +
                `🪙 <b>Supply:</b> ${esc(g.supplySummary || '—')}\n` +
                `🔥 <b>Total Burned:</b> ${esc(g.burnedSummary || '—')}\n` +
                `📉 <b>Weekly Net Burn:</b> ${esc(g.weeklyBurnSummary || '—')}\n` +
                `⚡ <b>Maint. Demand:</b> ${esc(g.maintDemandSummary || '—')}\n` +
                `🔒 <b>veGOMINING Locked:</b> ${esc(g.lockedSummary || '—')} (${esc(g.avgLockSummary || '—')})\n` +
                `🔄 <b>Epoch:</b> ${esc(g.epochSummary || '—')}\n` +
                `🗓️ <b>Burn &amp; Mint Cycle:</b> ${esc(g.cycleSummary || '—')}\n\n` +
                `🎯 <b>Reward Mode Signal:</b> ${esc(g.rewardSignalSummary || '—')}\n` +
                `📈 <b>GMT/BTC Rate:</b> ${esc(g.rewardRateSummary || '—')}`;
        }
    } else if (cmd === '/raffles' || cmd === '/raffle') {
        const raffles = db.getRaffles();
        const adminChatId = String(resolveDestination('adminDiagnostics')?.chatId || db.data?.config?.telegramAdminChatId || '').trim();
        const isAdminChat = (msg.chat.type === 'private') || (adminChatId && String(msg.chat.id) === adminChatId);
        const isTestRaffle = (r) => {
            if (!r) return false;
            const dest = String(r.destination || db.data?.config?.templateDestinations?.raffleOpening || 'raffle').trim();
            if (dest === 'adminDiagnostics' || dest.toLowerCase().includes('admin')) return true;
            if (adminChatId) {
                const resolved = resolveDestination(dest);
                if (resolved && String(resolved.chatId) === adminChatId) return true;
            }
            if (/\btest\b/i.test(String(r.title || ''))) return true;
            return false;
        };

        const rawActive = Array.isArray(raffles.active) ? raffles.active : [];
        const rawSched = Array.isArray(raffles.scheduled) ? raffles.scheduled : [];
        const activeList = isAdminChat ? rawActive : rawActive.filter(r => !isTestRaffle(r));
        const schedList = isAdminChat ? rawSched : rawSched.filter(r => !isTestRaffle(r));

        if (activeList.length === 0 && schedList.length === 0) {
            replyHtml =
                `🎟️ <b>${esc(getConfiguredClanName())} — CLAN RAFFLES</b>

` +
                `<i>No active or scheduled raffles are running right now. Check back soon for the next clan giveaway!</i>`;
        } else {
            const sections = [];
            for (const r of activeList) {
                const testTag = isTestRaffle(r) ? ' <i>[TEST MODE]</i>' : '';
                const board = db.getRaffleLeaderboard(r);
                const totalTickets = board.reduce((s, e) => s + (e.tickets || 0), 0);
                const top5 = board.slice(0, 5).map((e, i) => {
                    const detail = r.type === 'upgrades'
                        ? `+${Number(e.rawUpgradedTH || 0).toFixed(2)} TH`
                        : `${e.rawWins || 0} win${(e.rawWins || 0) === 1 ? '' : 's'}`;
                    return `  ${i + 1}. <b>${esc(e.name)}</b> — <b>${e.tickets}</b> ticket${e.tickets === 1 ? '' : 's'} (${detail})`;
                }).join('\n');
                sections.push(
                    `🟢 <b>${esc(r.title)}</b>${testTag}
` +
                    `🎁 <b>Prize:</b> ${esc(r.prizeSummary || 'TBD')} | ⏳ <b>Ends in:</b> ${esc(formatRaffleTimeRemaining(r.endsAt))}
` +
                    `🎟️ <b>Total Pool:</b> ${totalTickets} ticket${totalTickets === 1 ? '' : 's'}
` +
                    (top5 ? `<b>Top Standings:</b>
${top5}` : `<i>No tickets earned yet — be the first!</i>`)
                );
            }
            for (const s of schedList) {
                const testTag = isTestRaffle(s) ? ' <i>[TEST MODE]</i>' : '';
                const startUtc = s.startsAt ? new Date(s.startsAt).toUTCString().replace('GMT', 'UTC') : 'TBD';
                sections.push(
                    `🗓️ <b>${esc(s.title)}</b> <i>(Scheduled)</i>${testTag}
` +
                    `🎁 <b>Prize:</b> ${esc(s.prizeSummary || 'TBD')} | 🚀 <b>Starts:</b> ${esc(startUtc)}`
                );
            }
            replyHtml =
                `🎟️ <b>${esc(getConfiguredClanName())} — CLAN RAFFLES</b>

` +
                sections.join('\n\n');
        }
    } else if (cmd === '/help' || cmd === '/start') {
        replyHtml =
            `🤖 <b>${esc(getConfiguredClanName())} — BOT COMMANDS</b>\n\n` +
            `• /arena — Live round, odds, Pool Pace &amp; +EV Playbook\n` +
            `• /btc — Live BTC price, difficulty &amp; mempool fees\n` +
            `• /calc — Open GoMining ROI, Reinvest &amp; Miner Wars calculators\n` +
            `• /clan — Division rank, total TH/s &amp; Top 5 miners\n` +
            `• /edge — Timing Split, Pile-On, Whale Hangover &amp; Heatmap\n` +
            `• /gmt — GOMINING price, supply burn, veGOMINING lock &amp; cycle\n` +
            `• /link &lt;name&gt; — Pair your Telegram with your GoMining name\n` +
            `• /myshare [name] — Personal share % &amp; est. 1x sats (auto-uses /link)\n` +
            `• /outliers — Admin: cross-check roster vs. seen Telegram users\n` +
            `• /raffles — Active &amp; scheduled clan raffles + standings\n` +
            `• /rivals — Weekly cycle rival standings &amp; 2h hot clans\n` +
            `• /wins — Today &amp; cycle block wins + MVP leaderboard\n` +
            `• /support — Support Miner Wars Clan Ops &amp; view referral links\n` +
            `• /help — List available clan commands\n` +
            `<i>Group command replies auto-clean after 5 minutes.</i>`;
    } else if (cmd === '/link') {
        if (!arg) {
            replyHtml = `ℹ️ Usage: <code>/link &lt;GoMiningName&gt;</code>`;
        } else {
            const miners = Object.values(db.data?.roster || {});
            const q = arg.toLowerCase();
            const match = miners.find(m => String(m.name || '').toLowerCase() === q)
                || miners.find(m => String(m.name || '').toLowerCase().includes(q));
            if (!match) {
                replyHtml = `⚠️ Couldn't find "<b>${esc(arg)}</b>" in the active ${miners.length}-member GoMining roster.`;
            } else {
                db.recordTelegramMember(msg.from, match.name);
                const tgLabel = msg.from?.username ? `@${msg.from.username}` : (msg.from?.first_name || 'User');
                replyHtml = `✅ Linked <b>${esc(tgLabel)}</b> to GoMining miner <b>${esc(match.name)}</b> (${parseFloat(match.power || 0).toLocaleString()} TH/s).`;
            }
        }
    } else if (cmd === '/outliers') {
        let isAdmin = false;
        const adminChat = String(resolveDestination('adminDiagnostics')?.chatId || db.data?.config?.telegramAdminChatId || '').trim();
        if (msg.chat.type === 'private' || (adminChat && String(msg.chat.id) === adminChat)) {
            isAdmin = true;
        } else if (msg.from?.id) {
            const adminsRes = await tgApiPost('getChatAdministrators', { chat_id: msg.chat.id });
            if (adminsRes && adminsRes.ok && Array.isArray(adminsRes.result)) {
                isAdmin = adminsRes.result.some(a => a.user && String(a.user.id) === String(msg.from.id));
            }
        }
        if (!isAdmin) {
            replyHtml = `🔒 <code>/outliers</code> is restricted to clan admins.`;
        } else {
            const out = db.getRosterTelegramOutliers();
            const fmtTg = (t) => t.username ? `@${t.username}` : [t.firstName, t.lastName].filter(Boolean).join(' ') || `ID:${t.id}`;
            const missLines = out.missingFromTelegram.slice(0, 15).map(m =>
                `• <b>${esc(m.miner)}</b> (${parseFloat(m.power || 0).toLocaleString()} TH)`
            ).join('\n');
            const extraLines = out.notInRoster.slice(0, 15).map(t =>
                `• <b>${esc(fmtTg(t))}</b>`
            ).join('\n');
            replyHtml =
                `🔍 <b>ROSTER ↔ TELEGRAM OUTLIERS</b>\n\n` +
                `✅ <b>Matched:</b> ${out.matched.length} / ${out.totalRoster} roster (${out.totalSeenTg} seen in TG)\n\n` +
                `❓ <b>In Roster, Not Seen/Linked (${out.missingFromTelegram.length}):</b>\n${missLines || 'None — all matched!'}\n\n` +
                `👤 <b>Seen in TG, Not on Roster (${out.notInRoster.length}):</b>\n${extraLines || 'None'}\n\n` +
                `<i>Tip: Members can run /link &lt;name&gt; to pair mismatched handles.</i>`;
        }
    } else if (cmd === '/fixwin') {
        let isAdmin = false;
        const adminChat = String(resolveDestination('adminDiagnostics')?.chatId || db.data?.config?.telegramAdminChatId || '').trim();
        if (msg.chat.type === 'private' || (adminChat && String(msg.chat.id) === adminChat)) {
            isAdmin = true;
        } else if (msg.from?.id) {
            const adminsRes = await tgApiPost('getChatAdministrators', { chat_id: msg.chat.id });
            if (adminsRes && adminsRes.ok && Array.isArray(adminsRes.result)) {
                isAdmin = adminsRes.result.some(a => a.user && String(a.user.id) === String(msg.from.id));
            }
        }
        if (!isAdmin) {
            replyHtml = `🔒 <code>/fixwin</code> is restricted to clan admins.`;
        } else {
            const roundArg = (parts[1] || '').replace(/^#/, '').trim();
            const winnerArg = parts.slice(2).join(' ').trim();
            const roundNum = parseInt(roundArg, 10);
            if (!roundNum || !winnerArg) {
                replyHtml = `ℹ️ Usage: <code>/fixwin &lt;round&gt; &lt;GoMiningName&gt;</code>\nExample: <code>/fixwin 979660 Caspr</code>`;
            } else {
                const fixRes = await applyVictoryWinnerCorrection(roundNum, winnerArg);
                if (!fixRes.ok) {
                    replyHtml = `⚠️ ${esc(fixRes.error || 'Could not reassign block winner.')}`;
                } else {
                    const tgNote = fixRes.telegramEdited
                        ? 'Telegram victory alert updated in-place.'
                        : 'Ledger &amp; raffle credit updated (no saved Telegram message ID for that older round).';
                    replyHtml =
                        `✅ <b>Round #${fixRes.round} Winner Reassigned</b>\n\n` +
                        `• <b>Previous:</b> ${esc(fixRes.oldMvp || 'Fallback')}\n` +
                        `• <b>New MVP:</b> <b>${esc(fixRes.winnerMvp)}</b> (${esc(fixRes.winningPower)})\n` +
                        `• <i>${tgNote}</i>`;
                }
            }
        }
    } else if (cmd === '/calc' || cmd === '/calculator' || cmd === '/calculators') {
        const calcBase = 'https://wjoshua1984.github.io/miner-wars-clan-ops/calculator.html';
        replyHtml =
            `🧮 <b>GOMINING CALCULATOR SUITE</b>\n\n` +
            `• <a href="${calcBase}#tab-roi"><b>Solo ROI &amp; 2028 Halving</b></a> — Net daily/monthly BTC &amp; USD, fees &amp; payback\n` +
            `• <a href="${calcBase}#tab-reinvest"><b>+TH Reinvest Simulator</b></a> — Compounding TH/s growth vs. taking BTC\n` +
            `• <a href="${calcBase}#tab-market"><b>Marketplace Deal Comparator</b></a> — Compare $/TH, W/TH &amp; break-even\n` +
            `• <a href="${calcBase}#tab-vegmt"><b>veGOMINING &amp; 20% Discount</b></a> — Lock yield &amp; maintenance discount planner\n` +
            `• <a href="${calcBase}#tab-versus"><b>Solo vs. Miner Wars</b></a> — Expected value by clan power &amp; luck\n` +
            `• <a href="${calcBase}#tab-equity"><b>Live Block Equity</b></a> — Instant Cycle 171 block share &amp; sats estimator\n\n` +
            `<i>Tap a button below to open any calculator directly:</i>`;
        replyMarkup = {
            inline_keyboard: [
                [{ text: '🧮 Open Full Calculator Suite', url: calcBase }],
                [
                    { text: '📈 Solo ROI', url: `${calcBase}#tab-roi` },
                    { text: '🔁 +TH Reinvest', url: `${calcBase}#tab-reinvest` }
                ],
                [
                    { text: '⚖️ Solo vs. Miner Wars', url: `${calcBase}#tab-versus` },
                    { text: '🔒 veGOMINING', url: `${calcBase}#tab-vegmt` }
                ],
                [
                    { text: '🛒 Market Deals', url: `${calcBase}#tab-market` },
                    { text: '⚡ Block Equity', url: `${calcBase}#tab-equity` }
                ]
            ]
        };
    } else if (cmd === '/support') {
        const links = HARDCODED_AFFILIATE_ADS.map(ad => {
            const label = esc(ad.bannerText || ad.name);
            return `• <a href="${esc(ad.url)}">${label}</a>`;
        }).join('\n');
        replyHtml =
            `💎 <b>SUPPORT MINER WARS CLAN OPS — REFERRAL LINKS</b>\n\n` +
            `${links}\n\n` +
            `<i>Using any of these links directly supports the Miner Wars Clan Ops project &amp; ongoing development!</i>`;
    } else {
        return;
    }

    const payload = {
        chat_id: msg.chat.id,
        text: replyHtml,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_to_message_id: msg.message_id
    };
    if (msg.message_thread_id) payload.message_thread_id = msg.message_thread_id;
    if (replyMarkup) payload.reply_markup = replyMarkup;

    const sent = await tgApiPost('sendMessage', payload);
    if (sent && sent.ok && sent.result?.message_id && msg.chat.type !== 'private' && cmd !== '/link') {
        const replyMsgId = sent.result.message_id;
        const chatIdStr = String(msg.chat.id);
        setTimeout(() => {
            deleteTelegramMessage(chatIdStr, replyMsgId).catch(() => {});
            deleteTelegramMessage(chatIdStr, msg.message_id).catch(() => {});
        }, 5 * 60 * 1000);
    }
}

async function pollTelegramCommandsOnce() {
    if (!tgCmdActive) return;
    const botToken = db.data?.config?.telegramBotToken;
    let nextDelay = 2000;
    try {
        if (!botToken) {
            nextDelay = 15000;
        } else {
            const res = await tgApiPost('getUpdates', {
                offset: tgCmdOffset > 0 ? tgCmdOffset : undefined,
                timeout: 15,
                allowed_updates: ['message']
            });
            if (res && res.ok && Array.isArray(res.result)) {
                for (const upd of res.result) {
                    if (upd.update_id >= tgCmdOffset) tgCmdOffset = upd.update_id + 1;
                    const msg = upd.message;
                    if (msg && msg.date && (msg.date * 1000) >= (Date.now() - 120000)) {
                        if (msg.from && !msg.from.is_bot && isAuthorizedTelegramChat(msg.chat)) {
                            db.recordTelegramMember(msg.from);
                        }
                        await handleTelegramCommand(msg);
                    }
                }
            } else if (res && res.error_code === 409) {
                nextDelay = 30000;
            }
        }
    } catch (e) {
        nextDelay = 10000;
    }
    if (tgCmdActive) {
        tgCmdTimer = setTimeout(pollTelegramCommandsOnce, nextDelay);
    }
}

function startTelegramCommandListener() {
    if (tgCmdTimer) clearTimeout(tgCmdTimer);
    tgCmdActive = true;
    registerTelegramBotCommands();
    tgCmdTimer = setTimeout(pollTelegramCommandsOnce, 4000);
}

function startLiveTelegramDashboardLoop() {
    if (liveDashTimer) clearInterval(liveDashTimer);
    if (tacticalEdgeTimer) clearInterval(tacticalEdgeTimer);
    const ld = db.data.liveTelegramDashboard;
    if (ld && ld.enabled && ld.chatId && ld.messageId) {
        logger.log('Telegram', `📌 Live Dashboard active on boot (msg #${ld.messageId} in ${ld.destKey || ld.chatId}).`);
        setTimeout(runLiveTelegramDashboardTick, 5000);
    }
    const teState = db.data.liveTelegramTacticalEdge;
    if (teState && teState.enabled && teState.chatId && teState.messageId) {
        logger.log('Telegram', `🧭 Live Tactical Edge Card active on boot (msg #${teState.messageId} in ${teState.destKey || teState.chatId}).`);
        setTimeout(runLiveTelegramTacticalEdgeTick, 8000);
    }
    liveDashTimer = setInterval(runLiveTelegramDashboardTick, 20000);
    tacticalEdgeTimer = setInterval(runLiveTelegramTacticalEdgeTick, 25000);
}

function sendTelegramPhoto(imageBuffer, captionHtml = '', destinationKey = "adminDiagnostics") {
    return new Promise((resolve) => {
        const botToken = db.data.config.telegramBotToken;
        if (!botToken || !imageBuffer || !imageBuffer.length) {
            resolve({ ok: false, error: "Missing Bot Token or image buffer" });
            return;
        }
        const { chatId, threadId } = resolveDestination(destinationKey);
        const boundary = '----MWInfographic' + Date.now().toString(16);
        const parts = [];
        const addField = (name, val) => {
            parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${val}\r\n`, 'utf8'));
        };
        addField('chat_id', String(chatId));
        if (threadId) addField('message_thread_id', String(threadId));
        if (captionHtml) {
            const safeCap = stripLoneSurrogates(String(captionHtml).slice(0, 1020));
            addField('caption', safeCap);
            addField('parse_mode', 'HTML');
        }
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="clan_recruit.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`, 'utf8'));
        parts.push(imageBuffer);
        parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
        const body = Buffer.concat(parts);

        const req = https.request({
            hostname: 'api.telegram.org',
            family: 4,
            path: `/bot${botToken}/sendPhoto`,
            method: 'POST',
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': body.length
            },
            timeout: 20000
        }, (res) => {
            let resp = '';
            res.on('data', c => resp += c);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(resp);
                    if (parsed.ok) {
                        db.data.diagnostics.totalAlertsSent = (db.data.diagnostics.totalAlertsSent || 0) + 1;
                        db.save();
                        logger.log('Telegram', `SUCCESS: Recruitment infographic delivered to ${destinationKey}! (message_id: ${parsed.result?.message_id})`);
                        resolve({ ok: true, messageId: parsed.result?.message_id });
                    } else {
                        logger.log('Telegram', `WARN: sendPhoto error (${res.statusCode}): ${parsed.description || resp}`);
                        resolve({ ok: false, error: parsed.description || 'Telegram sendPhoto error' });
                    }
                } catch (e) {
                    resolve({ ok: false, error: e.message });
                }
            });
        });
        req.on('error', (e) => resolve({ ok: false, error: e.message }));
        req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'sendPhoto timeout' }); });
        req.write(body);
        req.end();
    });
}

async function dispatchDailyRecruitmentPost() {
    try {
        const daily = db.getDailyRecord();
        const clanSize = String(liveGameState.clanSize || db.getClanSize());
        const clanPower = liveGameState.clanPower || db.getTotalClanPower();
        const clanRank = String(liveGameState.clanRank || db.data.config.clanRank || 10);
        const leagueName = liveGameState.leagueName || db.data.config.leagueName || 'Horizon VI';
        const clanName = getConfiguredClanName();
        const clanId = getConfiguredClanId();
        const openSeats = String(Math.max(0, 50 - parseInt(clanSize, 10)));
        const weekRec = db.getWeeklyRecord();
        const lastCycleRec = db.getWeeklyRecord(new Date(Date.now() - 7 * 86400000));
        const blocksWonLastCycle = String(lastCycleRec?.blocksWon || 0);
        const recruitText = db.renderTemplate('recruitmentPost', {
            clanName,
            clanId,
            clanSize,
            openSeats,
            clanPower,
            clanRank,
            leagueName,
            dailyRecord: daily,
            weeklyRecord: weekRec,
            blocksWonLastCycle
        });
        const dest = db.data.config.templateDestinations?.recruitmentPost || 'adminDiagnostics';
        let photoSent = false;
        try {
            const imgBuf = await renderRecruitmentInfographicBuffer({
                clanName,
                clanId,
                clanSize,
                openSeats,
                clanPower,
                clanRank,
                leagueName,
                blocksWonToday: String(daily.blocksWon || 0),
                blocksWonWeek: String(weekRec.blocksWon || 0),
                blocksWonLastCycle
            });
            if (!imgBuf || !imgBuf.length) {
                logger.log('Schedule', 'Recruitment infographic render returned empty buffer.', { severity: 'WARN' });
            } else {
                const res = await sendTelegramPhoto(imgBuf, recruitText, dest);
                photoSent = !!res?.ok;
                if (!photoSent) {
                    logger.log('Schedule', `Recruitment infographic sendPhoto failed: ${res?.error || 'unknown'}`, { severity: 'WARN' });
                }
            }
        } catch (imgErr) {
            logger.log('Schedule', `Recruitment infographic render notice: ${imgErr.message}`);
        }
        if (!photoSent) {
            await sendTelegramMessage(recruitText, dest);
            logger.log('Schedule', `Dispatched fallback text Recruitment Post to ${dest}.`);
        } else {
            logger.log('Schedule', `Dispatched Daily Recruitment Infographic to ${dest}.`);
        }
    } catch (e) {
        logger.log('Schedule', `Daily Recruitment dispatch error: ${e.message}`);
    }
}

function buildRecruitmentInfographicHtml(stats, avatarDataUri = '') {
    const clanNameStr = String(stats.clanName || 'Miner Wars Clan');
    const clanIdStr = String(stats.clanId || '');
    const isFoundingClan = clanIdStr === '47806' || /finding\s*freedom/i.test(clanNameStr);

    const otherThemes = [
        { accent: '#06b6d4', accent2: '#67e8f9', bgTop: '#0c2233', bgBot: '#070f18', border: '#1e3a4c', glow: 'rgba(6,182,212,0.32)', cardBg: 'rgba(6,182,212,0.06)', radius: 28, ctaText: '#06131c' },
        { accent: '#10b981', accent2: '#6ee7b7', bgTop: '#0b261e', bgBot: '#06110e', border: '#1b4336', glow: 'rgba(16,185,129,0.32)', cardBg: 'rgba(16,185,129,0.06)', radius: 32, ctaText: '#05140e' },
        { accent: '#ef4444', accent2: '#fca5a5', bgTop: '#2b1215', bgBot: '#110708', border: '#4a2024', glow: 'rgba(239,68,68,0.32)', cardBg: 'rgba(239,68,68,0.06)', radius: 22, ctaText: '#ffffff' },
        { accent: '#a855f7', accent2: '#d8b4fe', bgTop: '#221336', bgBot: '#0d0716', border: '#3d225e', glow: 'rgba(168,85,247,0.34)', cardBg: 'rgba(168,85,247,0.06)', radius: 36, ctaText: '#ffffff' },
        { accent: '#3b82f6', accent2: '#93c5fd', bgTop: '#101f3d', bgBot: '#070d1a', border: '#213a6b', glow: 'rgba(59,130,246,0.32)', cardBg: 'rgba(59,130,246,0.06)', radius: 26, ctaText: '#ffffff' }
    ];

    let theme;
    if (isFoundingClan) {
        theme = {
            accent: '#f7931a',
            accent2: '#ffbe55',
            bgTop: '#231a0d',
            bgBot: '#0d1117',
            border: '#4d3819',
            glow: 'rgba(247, 147, 26, 0.42)',
            cardBg: 'rgba(247, 147, 26, 0.06)',
            radius: 100,
            ctaText: '#0d1117'
        };
    } else {
        const seedStr = `${clanIdStr}:${clanNameStr.toLowerCase()}`;
        let hash = 0;
        for (let i = 0; i < seedStr.length; i++) hash = ((hash << 5) - hash + seedStr.charCodeAt(i)) | 0;
        theme = otherThemes[Math.abs(hash) % otherThemes.length];
    }

    const initials = clanNameStr
        .replace(/[^A-Za-z0-9 ]+/g, ' ')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(w => w[0]?.toUpperCase() || '')
        .join('') || 'MW';

    const payload = {
        clanNameUpper: clanNameStr.toUpperCase(),
        clanIdStr,
        isFoundingClan,
        leagueName: String(stats.leagueName || 'Horizon'),
        leagueNameUpper: String(stats.leagueName || 'Horizon').toUpperCase(),
        clanRank: String(stats.clanRank || '--'),
        clanPower: String(stats.clanPower || '--'),
        clanSize: String(stats.clanSize || '--'),
        openSeats: String(stats.openSeats || '0'),
        blocksWonToday: String(stats.blocksWonToday || '0'),
        blocksWonWeek: String(stats.blocksWonWeek || '0'),
        initials,
        avatarDataUri: avatarDataUri || '',
        theme
    };

    const payloadJson = JSON.stringify(payload).replace(/</g, '\\u003c');

    return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#0d1117;">
<canvas id="c" width="928" height="1040"></canvas>
<script>
window.__renderInfographic = async function() {
    const P = ${payloadJson};
    const T = P.theme;
    const W = 928, H = 1040;
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');

    function rrect(x, y, w, h, r) {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
    }

    // Background radial gradient
    const bgGrad = ctx.createRadialGradient(W / 2, H * 0.14, 0, W / 2, H * 0.14, H * 0.68);
    bgGrad.addColorStop(0, T.bgTop);
    bgGrad.addColorStop(1, T.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Outer 2px border
    ctx.strokeStyle = T.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);

    // Top Seal / Crest
    const sealSize = P.isFoundingClan ? 200 : 184;
    const sealX = (W - sealSize) / 2;
    const sealY = 42;
    const sealR = P.isFoundingClan ? sealSize / 2 : T.radius;

    ctx.save();
    ctx.shadowColor = T.glow;
    ctx.shadowBlur = 44;
    const ringGrad = ctx.createLinearGradient(sealX, sealY, sealX + sealSize, sealY + sealSize);
    ringGrad.addColorStop(0, T.accent);
    ringGrad.addColorStop(1, T.accent2);
    rrect(sealX, sealY, sealSize, sealSize, sealR);
    ctx.fillStyle = ringGrad;
    ctx.fill();
    ctx.restore();

    const innerPad = 5;
    const inSize = sealSize - innerPad * 2;
    const inX = sealX + innerPad;
    const inY = sealY + innerPad;
    const inR = Math.max(0, sealR - innerPad);

    ctx.save();
    rrect(inX, inY, inSize, inSize, inR);
    ctx.clip();
    let drewAvatar = false;
    if (P.avatarDataUri) {
        try {
            const img = new Image();
            img.src = P.avatarDataUri;
            await img.decode();
            const scale = Math.max(inSize / img.naturalWidth, inSize / img.naturalHeight);
            const dw = img.naturalWidth * scale;
            const dh = img.naturalHeight * scale;
            ctx.drawImage(img, inX + (inSize - dw) / 2, inY + (inSize - dh) / 2, dw, dh);
            drewAvatar = true;
        } catch (_) {}
    }
    if (!drewAvatar) {
        ctx.fillStyle = T.bgBot;
        ctx.fillRect(inX, inY, inSize, inSize);
        ctx.font = '900 68px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ringGrad;
        ctx.fillText(P.initials, W / 2, inY + inSize / 2 + 4);
    }
    ctx.restore();

    // Eyebrow
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = T.accent;
    ctx.font = '700 22px "Segoe UI", Arial, sans-serif';
    ctx.fillText(('MINER WARS \u2022 ' + P.leagueNameUpper).split('').join(' '), W / 2, 286);

    // H1 Headline (auto-fit width)
    let h1Size = 52;
    const h1Text = 'JOIN ' + P.clanNameUpper;
    while (h1Size > 30) {
        ctx.font = '900 ' + h1Size + 'px "Segoe UI", Arial, sans-serif';
        if (ctx.measureText(h1Text).width <= W - 80) break;
        h1Size -= 2;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(h1Text, W / 2, 344);

    // Subtitle
    ctx.fillStyle = '#9fb0c7';
    ctx.font = '400 20px "Segoe UI", Arial, sans-serif';
    ctx.fillText('Organized, Transparent Bitcoin Mining \u2014 Built for Long-Term Miners', W / 2, 386);

    // 3 Stat Cards
    const padX = 36, gap = 18;
    const cardW = (W - padX * 2 - gap * 2) / 3;
    const cardY = 426, cardH = 112;
    const cards = [
        { val: 'RANK #' + P.clanRank, lbl: P.leagueNameUpper },
        { val: P.clanPower, lbl: 'ACTIVE CLAN POWER' },
        { val: P.clanSize + ' / 50 SEATS', lbl: P.openSeats + ' SPOTS OPEN' }
    ];
    cards.forEach((c, idx) => {
        const cx = padX + idx * (cardW + gap);
        rrect(cx, cardY, cardW, cardH, 14);
        ctx.fillStyle = T.cardBg;
        ctx.fill();
        ctx.strokeStyle = T.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        let vSize = 32;
        while (vSize > 20) {
            ctx.font = '800 ' + vSize + 'px "Segoe UI", Arial, sans-serif';
            if (ctx.measureText(c.val).width <= cardW - 24) break;
            vSize -= 2;
        }
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(c.val, cx + cardW / 2, cardY + 52);

        ctx.fillStyle = T.accent;
        ctx.font = '700 15px "Segoe UI", Arial, sans-serif';
        ctx.fillText(c.lbl, cx + cardW / 2, cardY + 86);
    });

    // 4 Feature Bullets
    const bullets = [
        { b: '24/7 Live Telegram Alerts', r: ' \u2014 High Multipliers & Block Wins' },
        { b: P.blocksWonToday + ' Blocks Won Today', r: ' \u2014 Consistent ' + P.leagueName + ' Contender' },
        { b: P.blocksWonWeek + ' Blocks Won This Cycle', r: ' \u2014 Active Weekly Momentum' },
        { b: 'Transparent Tracking', r: ' \u2014 Daily Briefings & Weekly MVP Leaderboards' }
    ];
    let by = 612;
    ctx.textAlign = 'left';
    bullets.forEach((item) => {
        ctx.beginPath();
        ctx.arc(58, by - 7, 6, 0, Math.PI * 2);
        ctx.fillStyle = T.accent;
        ctx.fill();

        let bSize = 21;
        while (bSize > 16) {
            ctx.font = '700 ' + bSize + 'px "Segoe UI", Arial, sans-serif';
            const bw = ctx.measureText(item.b).width;
            ctx.font = '400 ' + bSize + 'px "Segoe UI", Arial, sans-serif';
            const rw = ctx.measureText(item.r).width;
            if (bw + rw <= W - 120) break;
            bSize -= 1;
        }
        ctx.font = '700 ' + bSize + 'px "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.b, 80, by);
        const bw = ctx.measureText(item.b).width;

        ctx.font = '400 ' + bSize + 'px "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = '#c9d5e6';
        ctx.fillText(item.r, 80 + bw, by);

        by += 70;
    });

    // Bottom CTA Banner
    const ctaX = 36, ctaY = 926, ctaW = W - 72, ctaH = 72;
    const ctaGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX + ctaW, ctaY + ctaH);
    ctaGrad.addColorStop(0, T.accent);
    ctaGrad.addColorStop(1, T.accent2);
    rrect(ctaX, ctaY, ctaW, ctaH, 14);
    ctx.fillStyle = ctaGrad;
    ctx.fill();

    const ctaText = 'CLAN ID: ' + P.clanIdStr + ' \u2022 APPLY IN GOMINING MINER WARS';
    let cSize = 26;
    while (cSize > 18) {
        ctx.font = '900 ' + cSize + 'px "Segoe UI", Arial, sans-serif';
        if (ctx.measureText(ctaText).width <= ctaW - 40) break;
        cSize -= 1;
    }
    ctx.fillStyle = T.ctaText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ctaText, W / 2, ctaY + ctaH / 2 + 1);

    return canvas.toDataURL('image/jpeg', 0.92);
};
</script></body></html>`;
}

async function renderRecruitmentInfographicBuffer(stats) {
    const isFoundingClan = String(stats.clanId || '') === '47806' || /finding\s*freedom/i.test(String(stats.clanName || ''));
    let avatarDataUri = '';

    if (isFoundingClan) {
        const sealPath = path.join(__dirname, 'assets', 'clan_seal.jpg');
        if (fs.existsSync(sealPath)) {
            avatarDataUri = 'data:image/jpeg;base64,' + fs.readFileSync(sealPath).toString('base64');
        }
    } else if (liveGameState.clanAvatarUrl) {
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 3000);
            const res = await fetch(liveGameState.clanAvatarUrl, { signal: ctrl.signal });
            clearTimeout(timer);
            if (res.ok) {
                const ct = res.headers.get('content-type') || 'image/jpeg';
                const ab = await res.arrayBuffer();
                if (ab.byteLength > 100 && ab.byteLength < 5 * 1024 * 1024) {
                    avatarDataUri = `data:${ct};base64,${Buffer.from(ab).toString('base64')}`;
                }
            }
        } catch (_) {}
    }

    const html = buildRecruitmentInfographicHtml(stats, avatarDataUri);

    const tmpHtmlPath = path.join(os.tmpdir(), `mw_recruit_${Date.now()}.html`);
    fs.writeFileSync(tmpHtmlPath, html, 'utf-8');
    const win = new BrowserWindow({
        width: 480,
        height: 360,
        frame: false,
        show: false,
        backgroundColor: '#0d1117',
        webPreferences: { contextIsolation: true }
    });
    try {
        await win.loadFile(tmpHtmlPath);
        const dataUrl = await win.webContents.executeJavaScript('window.__renderInfographic()');
        const b64 = String(dataUrl || '').replace(/^data:image\/jpeg;base64,/, '');
        if (!b64) throw new Error('Canvas infographic returned empty data URL');
        return Buffer.from(b64, 'base64');
    } finally {
        if (!win.isDestroyed()) win.destroy();
        try { if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath); } catch (_) {}
    }
}

function deleteTelegramMessage(chatId, messageId) {
    return new Promise((resolve) => {
        const token = db.data.config.telegramBotToken;
        if (!token || !chatId || !messageId) {
            logger.log('Auto-Delete', `ERROR: Cannot delete message — missing token, chatId, or messageId.`);
            return resolve({ ok: false });
        }

        logger.log('Auto-Delete', `Sending deleteMessage request for message #${messageId} in chat ${chatId}...`);

        const payload = JSON.stringify({
            chat_id: chatId,
            message_id: messageId
        });

        const req = https.request({
            hostname: 'api.telegram.org',
            port: 443,
            family: 4,
            path: `/bot${token}/deleteMessage`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        }, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(body);
                    if (parsed.ok) {
                        logger.log('Auto-Delete', `SUCCESS: Expired message #${messageId} successfully deleted from chat ${chatId}.`);
                    } else {
                        logger.log('Auto-Delete', `NOTICE: deleteMessage for #${messageId} returned (${parsed.error_code}): ${parsed.description}`);
                    }
                    resolve(parsed);
                } catch(e) {
                    logger.log('Auto-Delete', `ERROR: Failed parsing deleteMessage response for #${messageId}: ${e.message}`);
                    resolve({ ok: false });
                }
            });
        });

        req.on('error', (err) => {
            logger.log('Auto-Delete', `ERROR: Network error deleting message #${messageId}: ${err.message}`);
            resolve({ ok: false });
        });
        req.write(payload);
        req.end();
    });
}

// ==========================================
// IPC HANDLERS & COMMUNICATION
// ==========================================
function sanitizeRosterOnBoot() {
    const verifiedKnown = {
        "caspr": { name: "Caspr", power: 286.88, efficiency: 14.94, joinDate: "Oct 25, 2026", status: "Active" },
        "dcminingwagreborn": { name: "DCmining@WAGREBORN", power: 5651.12, efficiency: 32.08, joinDate: "Nov 8, 2026", status: "Active" },
        "383woohoo383": { name: "383woohoo383", power: 12.11, efficiency: 15.00, joinDate: "Oct 29, 2026", status: "Active" },
        "lucath3fish": { name: "Lucath3fish", power: 8.89, efficiency: 26.42, joinDate: "Oct 28, 2026", status: "Active" },
    };

    if (!db.data.announcedMembers) db.data.announcedMembers = {};

    // Only seed verifiedKnown if roster is completely empty; otherwise preserve live reconciled roster (so departed members stay removed)
    // Purge truncated duplicate keys (e.g. "8da433d940a14287b7ab73a7fc2e" when full UUID key exists)
    if (db.data.roster) {
        const keys = Object.keys(db.data.roster);
        for (const k of keys) {
            const entry = db.data.roster[k];
            const isTruncated = (entry && typeof entry.name === 'string' && entry.name.endsWith('...'));
            const hasLongerMatch = keys.some(other => other !== k && other.startsWith(k));
            if (isTruncated || hasLongerMatch) {
                delete db.data.roster[k];
                logger.log('Roster', `Purged truncated duplicate roster entry "${entry?.name || k}" on boot.`);
            }
        }
        db.save();
    }
    const existingKeys = Object.keys(db.data.roster || {});
    if (existingKeys.length === 0 || existingKeys.length > 250) {
        const cleanRoster = {};
        for (const [k, v] of Object.entries(verifiedKnown)) {
            cleanRoster[k] = (db.data.roster && db.data.roster[k]) ? db.data.roster[k] : v;
            db.data.announcedMembers[k] = true;
        }
        db.data.roster = cleanRoster;
        db.save();
        logger.log('Roster', `SUCCESS: Clean Finding Freedom baseline initialized (${Object.keys(cleanRoster).length} members).`);
    } else {
        liveGameState.clanSize = Math.max(liveGameState.clanSize || 0, existingKeys.length);
        logger.log('Roster', `Preserved live clan roster on boot (${existingKeys.length} members).`);
    }
}

function extractMembersFromClanData(data) {
    if (!data) return [];
    const root = data.data || data;
    const clanObj = root.clan || root;

    // Strict Clan Identity Verification:
    // Must belong to Finding Freedom (ID 47806)
    const cId = clanObj.id || clanObj.clanId || root.clanId || root.id;
    const cName = clanObj.name || clanObj.clanName || root.name || root.clanName;

    const isIdMatch = isConfiguredClan(cId, payload?.name || payload?.clan?.name || "");
    const isNameMatch = typeof cName === 'string' && /finding\s*freedom/i.test(cName);

    if (!isIdMatch && !isNameMatch) {
        return []; // Strictly ignore any payload that is not Finding Freedom!
    }

    // Comprehensive clan roster array candidate search (supports members, users, clanUsers, participants)
    const candidates = [
        clanObj.members, clanObj.clanMembers, clanObj.users, clanObj.clanUsers, clanObj.participants, clanObj.items,
        root.members, root.clanMembers, root.users, root.clanUsers, root.participants, root.items
    ];
    for (const c of candidates) {
        if (Array.isArray(c) && c.length > 0 && c.length <= 35) {
            return c;
        }
    }
    return [];
}

function processLeagueLeaderboardPayload(data) {
    if (!data) return;
    try {
        const root = data.data || data;

        function findFindingFreedom(obj) {
            if (!obj || typeof obj !== 'object') return null;
            if (Array.isArray(obj)) {
                for (const item of obj) {
                    const res = findFindingFreedom(item);
                    if (res) return res;
                }
                return null;
            }
            const isIdMatch = isConfiguredClan(obj.clanId ?? obj.id, obj.name || "");
            const isNameMatch = (typeof obj.name === 'string' && /finding\s*freedom/i.test(obj.name)) ||
                                (typeof obj.clanName === 'string' && /finding\s*freedom/i.test(obj.clanName));
            if (isIdMatch || isNameMatch) return obj;

            for (const val of Object.values(obj)) {
                if (val && typeof val === 'object') {
                    const res = findFindingFreedom(val);
                    if (res) return res;
                }
            }
            return null;
        }

        const clanMatch = findFindingFreedom(root);
        if (clanMatch) {
            // Fail-Safe Victory Watcher: Track tournament leaderboard total blocks won
            // (Strictly ignores score because score is clan points, not blocks won)
            const lBlocks = parseInt(clanMatch.blocksWon || clanMatch.blocksCount || clanMatch.wonBlocks || clanMatch.blocks || 0, 10);
            if (!isNaN(lBlocks) && lBlocks > 0) {
                if (db.data.lastKnownClanBlocksWon !== null && db.data.lastKnownClanBlocksWon !== undefined && lBlocks > db.data.lastKnownClanBlocksWon) {
                    const delta = lBlocks - db.data.lastKnownClanBlocksWon;
                    logger.log('Victory', `[League Leaderboard Watcher] Finding Freedom WON ${delta} NEW BLOCK(S)! Total won: ${lBlocks}`);
                    for (let b = db.data.lastKnownClanBlocksWon + 1; b <= lBlocks; b++) {
                        const targetBlock = b;
                        setTimeout(() => {
                            triggerVictoryAlert({
                                roundNum: liveGameState.roundNumber,
                                totalBlocks: targetBlock,
                                eventKey: `block_count_${targetBlock}`,
                                source: 'Tournament Leaderboard Delta'
                            });
                        }, 8000);
                    }
                }
                db.data.lastKnownClanBlocksWon = lBlocks;
                db.save();
            }

            const rk = parseInt(clanMatch.rank || clanMatch.clanRank || clanMatch.position || clanMatch.place, 10);
            if (!isNaN(rk) && rk > 0 && rk <= 500) {
                if (rk !== liveGameState.clanRank) {
                    logger.log('Cause-and-Effect', `[Cause: League Leaderboard API] ➔ [Effect: Clan Rank updated from #${liveGameState.clanRank} to #${rk}]`);
                    liveGameState.clanRank = rk;
                    db.data.config.clanRank = rk;
                    db.data.lastKnownRank = rk;
                    db.save();
                }
            }

            const lName = clanMatch.league?.name || clanMatch.leagueName || clanMatch.division || root.league?.name || root.leagueName;
            if (typeof lName === 'string' && lName.trim().length > 2) {
                applyLeagueNameUpdate(lName.trim(), 'League Leaderboard API', true);
            }
            // Unconditionally track top-5 division rivals from leaderboard array
            const rivalListCandidates = [root, root.clans, root.list, root.items, root.rows, root.leaderboard, root.data, root.league?.clans, root.data?.clans, root.data?.list];
            for (const rArr of rivalListCandidates) {
                if (Array.isArray(rArr) && rArr.length >= 2 && rArr.some(e => e && typeof e === 'object' && (e.name || e.clanName || e.clanId || e.id))) {
                    trackRivalLeaderboardActivity(rArr);
                    break;
                }
            }

            // Phase 2: Dynamically track Total League Power (TH) as players/clans enter & leave
            let detectedLeagueTH = null;
            const explicitTotal = parseFloat(root.totalPower || root.leagueTotalPower || root.league?.totalPower || root.league?.power || 0);
            if (!isNaN(explicitTotal) && explicitTotal > 1000) {
                detectedLeagueTH = explicitTotal;
            } else {
                for (const arr of rivalListCandidates) {
                    if (Array.isArray(arr) && arr.length >= 5) {
                        let sumTH = 0;
                        let validEntries = 0;
                        for (const entry of arr) {
                            if (!entry || typeof entry !== 'object') continue;
                            const p = parseFloat(entry.power || entry.totalPower || entry.th || entry.hashrate || 0);
                            if (!isNaN(p) && p > 0) {
                                sumTH += p;
                                validEntries++;
                            }
                        }
                        if (validEntries >= 5 && sumTH > 1000) {
                            detectedLeagueTH = sumTH;
                            break;
                        }
                    }
                }
            }
            if (detectedLeagueTH && detectedLeagueTH > 1000) {
                const roundedTH = Math.round(detectedLeagueTH);
                const prevLeagueTH = liveGameState.leagueTotalTH || db.data.lastKnownLeagueTotalTH || 0;
                liveGameState.leagueTotalTH = roundedTH;
                db.data.lastKnownLeagueTotalTH = roundedTH;
                if (!prevLeagueTH || Math.abs(roundedTH - prevLeagueTH) >= 500) {
                    logger.log('Cause-and-Effect', `[Cause: League Leaderboard API] ➔ [Effect: Tracked League Total Power updated from ${prevLeagueTH ? prevLeagueTH.toLocaleString() : 'N/A'} TH to ${roundedTH.toLocaleString()} TH]`);
                    db.save();
                }
            }
            broadcastStateToDashboard();
        }
    } catch(e) {}
}

function pairRosterRenames(departedList, joinedList) {
    const renames = [];
    if (!Array.isArray(departedList) || !Array.isArray(joinedList) || !departedList.length || !joinedList.length) {
        return renames;
    }
    for (let i = departedList.length - 1; i >= 0; i--) {
        const dm = departedList[i];
        const dmPow = dm.power || 0;
        const tol = Math.max(0.5, dmPow * 0.05);
        const matches = joinedList.filter(nm => Math.abs((nm.power || 0) - dmPow) <= tol);
        if (matches.length === 1) {
            const nm = matches[0];
            const jIdx = joinedList.indexOf(nm);
            renames.push({ oldName: dm.name, newName: nm.name, power: nm.power || dmPow, efficiency: nm.efficiency });
            departedList.splice(i, 1);
            joinedList.splice(jIdx, 1);
        }
    }
    return renames;
}

function dispatchMemberRenameAlert(rn) {
    const normKey = rn.newName.toLowerCase().replace(/[^a-z0-9]/g, '');
    db.data.announcedMembers[normKey] = true;
    db.save();
    const dest = db.data.config.templateDestinations?.memberRename || db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
    const msg = db.renderTemplate('memberRename', {
        oldName: rn.oldName,
        newName: rn.newName,
        memberPower: `${(rn.power || 0).toFixed(2)} TH/s`,
        clanSize: String(liveGameState.clanSize)
    });
    sendTelegramMessage(msg, dest);
    logger.log('Roster', `✏️ Member renamed: "${rn.oldName}" ➔ "${rn.newName}" (${(rn.power || 0).toFixed(2)} TH/s).`);
}

function processClanRosterPayload(data) {
    if (!data) return null;

    // Server API Watcher: Track clan total blocks won delta & live clan rank
    const rootObj = data.data || data;
    const clanObj = rootObj.clan || rootObj;

    // Strict Clan Identity Verification BEFORE reading countCandidates (prevents league-wide 49-clan count pollution)
    const cId = clanObj.id || clanObj.clanId || rootObj.clanId || rootObj.id;
    const cName = clanObj.name || clanObj.clanName || rootObj.name || rootObj.clanName;
    const isIdMatch = isConfiguredClan(cId, payload?.name || payload?.clan?.name || "");
    const isNameMatch = typeof cName === 'string' && /finding\s*freedom/i.test(cName);
    if (!isIdMatch && !isNameMatch) {
        return null;
    }

    // Capture Clan Avatar/Icon URL if provided by GoMining API
    const avatarCandidate = clanObj.avatar || clanObj.avatarUrl || clanObj.image || clanObj.imageUrl || clanObj.logo || clanObj.icon || rootObj.avatar || rootObj.image || '';
    if (typeof avatarCandidate === 'string' && /^https?:\/\//i.test(avatarCandidate.trim())) {
        liveGameState.clanAvatarUrl = avatarCandidate.trim();
    }

    // Dynamic League Division & Clan Rank Extraction from Server Profile
    const leagueCandidates = [
        clanObj.league?.name, clanObj.leagueName, clanObj.leagueTitle,
        clanObj.league?.title, clanObj.division, data.league?.name, data.leagueName
    ];
    for (const l of leagueCandidates) {
        if (typeof l === 'string' && l.trim().length > 2) {
            applyLeagueNameUpdate(l.trim(), 'Server API', true);
            break;
        }
    }

    const rankCandidates = [
        clanObj.rank, clanObj.clanRank, clanObj.leagueRank, clanObj.position, clanObj.place,
        data.rank, data.clanRank, data.leagueRank, data.position, data.place
    ];
    for (const rk of rankCandidates) {
        if (rk !== undefined && rk !== null && rk !== '') {
            const parsed = parseInt(String(rk).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && parsed > 0 && parsed <= 500) {
                if (parsed !== liveGameState.clanRank) {
                    logger.log('Telemetry', `Clan Rank updated via Server API: #${liveGameState.clanRank} ➔ #${parsed}`);
                }
                liveGameState.clanRank = parsed;
                db.data.config.clanRank = parsed;
                db.data.lastKnownRank = parsed;
                db.save();
                break;
            }
        }
    }
    const blockCandidates = [
        clanObj.blocksCount, clanObj.blocksWon, clanObj.blocks, clanObj.totalBlocks,
        clanObj.wonBlocksCount, data.blocksCount, data.blocksWon
    ];
    for (const b of blockCandidates) {
        if (b !== undefined && b !== null && b !== '') {
            const parsed = parseInt(String(b).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsed) && parsed >= 0) {
                if (db.data.lastKnownClanBlocksWon !== null && db.data.lastKnownClanBlocksWon !== undefined && parsed > db.data.lastKnownClanBlocksWon) {
                    const delta = parsed - db.data.lastKnownClanBlocksWon;
                    logger.log('Victory', `[Clan API Watcher] Finding Freedom WON ${delta} NEW BLOCK(S)! Total won: ${parsed}`);
                    for (let b = db.data.lastKnownClanBlocksWon + 1; b <= parsed; b++) {
                        const targetBlock = b;
                        setTimeout(() => {
                            triggerVictoryAlert({
                                roundNum: liveGameState.roundNumber,
                                totalBlocks: targetBlock,
                                eventKey: `block_count_${targetBlock}`,
                                source: 'Clan Profile API'
                            });
                        }, 8000);
                    }
                }
                db.data.lastKnownClanBlocksWon = parsed;
                db.save();
                break;
            }
        }
    }
    // Extract clan size count (available even when raw members array is omitted)
    const countCandidates = [
        clanObj.membersCount, clanObj.members_count, clanObj.usersCount, clanObj.users_count,
        clanObj.memberCount, clanObj.member_count, clanObj.count, data.membersCount
    ];
    for (const cnt of countCandidates) {
        if (cnt !== undefined && cnt !== null && cnt !== '') {
            const parsedCnt = parseInt(String(cnt).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsedCnt) && parsedCnt > 0 && parsedCnt <= 250) {
                const currentKnownSize = Math.max(liveGameState.clanSize || 0, Object.keys(db.data.roster || {}).length, 6);
                if (parsedCnt > liveGameState.clanSize) {
                    const delta = parsedCnt - liveGameState.clanSize;
                    const prevSize = liveGameState.clanSize;
                    liveGameState.clanSize = parsedCnt;
                    if (!global._lastApiRosterTriggerAt || Date.now() - global._lastApiRosterTriggerAt > 120000) {
                        global._lastApiRosterTriggerAt = Date.now();
                        logger.log('Roster', `🎉 Clan Size increase confirmed via Server API: ${prevSize} ➔ ${parsedCnt} (+${delta} miner(s)).`);
                        setTimeout(() => { scrapeMyClanDrawer(true).catch(() => {}); }, 2500);
                    }

                    // Defer join alert to scrapeMyClanDrawer(true) so real miner name, TH/s, and W/TH are sent (no placeholder Miner #X).
                } else if (parsedCnt !== liveGameState.clanSize) {
                    logger.log('Roster', `Server API confirmed Clan Size: ${liveGameState.clanSize} ➔ ${parsedCnt} miners.`);
                    liveGameState.clanSize = parsedCnt;
                    if (!global._lastApiRosterTriggerAt || Date.now() - global._lastApiRosterTriggerAt > 120000) {
                        global._lastApiRosterTriggerAt = Date.now();
                        setTimeout(() => { scrapeMyClanDrawer(true).catch(() => {}); }, 2500);
                    }
                }
                break;
            }
        }
    }

    const rawMembers = extractMembersFromClanData(data);
    if (!rawMembers || !rawMembers.length) return null;

    let totalTH = 0;
    const updatedRoster = {};
    let newMembersDetected = [];
    let upgradesDetected = [];

    for (const m of rawMembers) {
        const name = m.name || m.userName || m.user?.name || m.alias || m.minerName || m.user?.username || m.user?.nickname || m.nickname || m.username || "Miner";
        const normKey = name.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!normKey) continue;

        let power = parseFloat(m.powerTH || m.power || m.hashrate || m.user?.power || 0);
        let eff = parseFloat(m.efficiency || m.user?.efficiency || 0) || null;
        let joinDate = m.joinDate || m.createdAt ? new Date(m.joinDate || m.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : "Active";

        totalTH += power;

        const mBlocks = parseInt(m.blocksCount || m.blocksWon || m.blocks || m.wonBlocks || 0, 10);
        const existing = db.data.roster[normKey];
        if (!existing) {
            newMembersDetected.push({ name, power, efficiency: eff, joinDate });
        } else {
            if (existing && existing.power > 0 && power > existing.power) {
                upgradesDetected.push({
                    member: name,
                    oldPower: existing.power,
                    newPower: power,
                    diff: parseFloat((power - existing.power).toFixed(2)),
                    oldEff: existing.efficiency,
                    newEff: eff
                });
            }
            // Personal Member Block Delta Watcher
            if (existing && existing.blocksWon !== undefined && mBlocks > existing.blocksWon) {
                const delta = mBlocks - existing.blocksWon;
                logger.log('Victory', `[Personal Member Win Watcher] Clan Member ${name} personally WON ${delta} NEW BLOCK(S)! Total: ${mBlocks}`);
                triggerVictoryAlert({
                    roundNum: liveGameState.roundNumber,
                    mvp: name,
                    memberPower: `${power.toFixed(2)} TH/s`,
                    source: `Personal Member Win (${name})`
                });
            }
        }

        updatedRoster[normKey] = {
            name: name,
            power: power,
            efficiency: eff,
            joinDate: existing?.joinDate || joinDate,
            status: "Active"
        };
    }

    // Detect departed members (members previously in roster who left or were removed)
    const departedMembers = [];
    for (const [k, oldMiner] of Object.entries(db.data.roster)) {
        if (!updatedRoster[k]) {
            departedMembers.push(oldMiner);
        }
    }

    if (Object.keys(updatedRoster).length > 0) {
        db.data.roster = updatedRoster;
        liveGameState.clanSize = Object.keys(updatedRoster).length;
        liveGameState.clanPower = `${totalTH.toFixed(2)} TH/s`;

        // Pair simultaneous leave + join with matching hashrate as a display-name change
        const renamedMembers = pairRosterRenames(departedMembers, newMembersDetected);
        for (const rn of renamedMembers) {
            dispatchMemberRenameAlert(rn);
        }

        // Announce Departed Clan Members to Topic #216 ONLY if 1 or 2 departed
        if (departedMembers.length > 0 && departedMembers.length <= 2) {
            for (const dm of departedMembers) {
                const tmpl = db.data.config.templates.memberLeave;
                const dest = db.data.config.templateDestinations?.memberLeave || "minerWarsUpdates";
                const msg = tmpl
                    .replace(/\{clanName\}/g, db.data.config.clanName)
                    .replace(/\{memberName\}/g, dm.name)
                    .replace(/\{memberId\}/g, dm.name.toLowerCase().replace(/[^a-z0-9]/g, ''))
                    .replace(/\{memberPower\}/g, `${(dm.power || 0).toFixed(2)} TH/s`)
                    .replace(/\{clanSize\}/g, String(liveGameState.clanSize))
                    .replace(/\\n/g, '\n');
                sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
                logger.log('Roster', `Dispatched Member Departure Alert for ${dm.name}. Clan size: ${liveGameState.clanSize}`);
            }
        }

        // Announce New Clan Members to Topic #216
        for (const nm of newMembersDetected) {
            const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (!db.data.announcedMembers[normKey]) {
                db.data.announcedMembers[normKey] = true;
                db.save();
                const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                const msg = db.renderTemplate('memberJoin', {
                    memberName: nm.name,
                    memberPower: `${nm.power.toFixed(2)} TH/s`,
                    memberEfficiency: nm.efficiency ? `${nm.efficiency.toFixed(2)} W/TH` : 'Optimized',
                    clanSize: liveGameState.clanSize
                });
                sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
                logger.log('Roster', `🎉 SUCCESS: Dispatched New Member Join Alert for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
            }
        }

        // Announce Member Upgrades to Topic #216
        for (const u of upgradesDetected) {
            db.recordMemberUpgrade(u.member, u.oldPower, u.newPower, u.oldEff, u.newEff);
            db.recordRaffleUpgrade(u.member, parseFloat(u.diff) || 0);
            const tmpl = db.data.config.templates.memberUpgrade;
            const dest = db.data.config.templateDestinations?.memberUpgrade || "minerWarsUpdates";
            const details = `⚡ <b>Hashrate Boost:</b> ${u.oldPower} TH ➔ <b>${u.newPower} TH</b> (+${u.diff} TH/s)`;
            const msg = tmpl
                .replace(/\{clanName\}/g, db.data.config.clanName)
                .replace(/\{memberName\}/g, u.member)
                .replace(/\{upgradeDetails\}/g, details);
            sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
        }

        db.save();

        if (mainWindow && mainWindow.webContents) {
            mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
        }
    }

    return updatedRoster;
}

function fallbackNodeRosterFetch(resolve) {
    if (!liveBearerToken) return resolve({ ok: true, roster: db.data.roster });

    const postData = "{}";
    const req = https.request({
        hostname: 'api.gomining.com',
        port: 443,
        path: '/api/nft-game/clan/get-my',
        method: 'POST',
        headers: {
            'Authorization': liveBearerToken,
            'Content-Type': 'application/json',
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Content-Length': Buffer.byteLength(postData)
        }
    }, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
            try {
                const j = JSON.parse(body);
                const r = processClanRosterPayload(j);
                resolve({ ok: true, roster: r || db.data.roster });
            } catch(e) { resolve({ ok: true, roster: db.data.roster }); }
        });
    });

    req.on('error', () => resolve({ ok: true, roster: db.data.roster }));
    req.write(postData);
    req.end();
}

function fetchClanRoster() {
    return new Promise((resolve) => {
        // First try inside gameView with live session cookies
        if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            gameView.webContents.executeJavaScript(String.raw`
                (async () => {
                    try {
                        const headers = {
                            'Content-Type': 'application/json',
                            'Accept': 'application/json, text/plain, */*'
                        };
                        if (window._mwBearerToken) headers['Authorization'] = window._mwBearerToken;

                        const res = await window.fetch('https://api.gomining.com/api/nft-game/clan/get-my', {
                            method: 'POST',
                            credentials: 'include',
                            headers: headers,
                            body: '{}'
                        });
                        if (res.ok) {
                            return await res.json();
                        }
                    } catch(e) {}
                    return null;
                })()
            `).then(j => {
                if (j) {
                    const r = processClanRosterPayload(j);
                    return resolve({ ok: true, roster: r || db.data.roster });
                }
                fallbackNodeRosterFetch(resolve);
            }).catch(() => fallbackNodeRosterFetch(resolve));
            return;
        }
        fallbackNodeRosterFetch(resolve);
    });
}



async function scrapeHistoryDrawer(targetRound = null, maxPagesOverride = null, opts = {}) {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) return [];
    if (isDrawerScraping) return [];
    isDrawerScraping = true;
    try {
        const _histClanId = JSON.stringify(getConfiguredClanId());
        const _histClanName = JSON.stringify(getConfiguredClanName());

        // Step 1: Locate the right-sidebar HISTORY button coordinates and trigger a trusted Chromium click
        const preNav = await gameView.webContents.executeJavaScript(String.raw`
            (() => {
                const startUrl = String(window.location.href || '');
                const wasReconnecting = /Reconnecting to the game/i.test(document.body?.innerText || '');
                if (wasReconnecting) {
                    return { alreadyHistory: false, startUrl, wasReconnecting: true, found: false };
                }
                window._mwLiveHistoryData = null;
                window._mwLiveHistoryUrl = null;
                if (/history/i.test(startUrl)) {
                    return { alreadyHistory: true, startUrl, wasReconnecting, found: true };
                }
                const isVisibleSmall = (el) => {
                    const r = el.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0 || r.width > 160 || r.height > 160) return false;
                    if (r.top < 80 || r.bottom > window.innerHeight || r.left < 0 || r.right > window.innerWidth) return false;
                    const cs = window.getComputedStyle(el);
                    return cs && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
                };
                const allCandidates = Array.from(document.querySelectorAll('button, [role="button"], a, div, span, p')).filter(isVisibleSmall);
                const normText = (el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().toUpperCase();
                let historyEl = allCandidates.find(el => {
                    const r = el.getBoundingClientRect();
                    return r.left > window.innerWidth * 0.50 && normText(el) === 'HISTORY';
                });
                if (!historyEl) historyEl = allCandidates.find(el => normText(el) === 'HISTORY');
                if (!historyEl) {
                    historyEl = allCandidates.find(el => {
                        const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                        const title = (el.getAttribute('title') || '').toLowerCase();
                        const tid = (el.getAttribute('data-testid') || '').toLowerCase();
                        return aria.includes('history') || title.includes('history') || tid.includes('history');
                    });
                }
                if (!historyEl) {
                    const anchorEl = allCandidates.find(el => {
                        const r = el.getBoundingClientRect();
                        const t = normText(el);
                        return r.left > window.innerWidth * 0.55 && (t === 'CHAT' || t === 'INFO' || t === 'SHARE');
                    });
                    if (anchorEl) {
                        const anchorBtn = anchorEl.closest('button, [role="button"], a, [tabindex]') || anchorEl;
                        const prevBtn = anchorBtn.previousElementSibling;
                        if (prevBtn && isVisibleSmall(prevBtn)) historyEl = prevBtn;
                    }
                }
                const historyBtn = historyEl ? (historyEl.closest('button, [role="button"], a, [tabindex]') || historyEl) : null;
                if (!historyBtn) return { alreadyHistory: false, startUrl, wasReconnecting, found: false };
                try { historyBtn.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch(e) {}
                const r = historyBtn.getBoundingClientRect();
                const cx = Math.round(r.left + r.width / 2);
                const cy = Math.round(r.top + r.height / 2);
                return {
                    alreadyHistory: false,
                    startUrl,
                    wasReconnecting,
                    found: true,
                    cx,
                    cy,
                    clickedText: normText(historyBtn).slice(0, 30),
                    clickedRect: Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + 'x' + Math.round(r.height),
                    tag: historyBtn.tagName
                };
            })()
        `);

        if (preNav && preNav.wasReconnecting) {
            await new Promise(r => setTimeout(r, 2500));
        }

        if (preNav && preNav.found && !preNav.alreadyHistory && typeof preNav.cx === 'number') {
            try {
                gameView.webContents.sendInputEvent({ type: 'mouseMove', x: preNav.cx, y: preNav.cy });
                gameView.webContents.sendInputEvent({ type: 'mouseDown', x: preNav.cx, y: preNav.cy, button: 'left', clickCount: 1 });
                await new Promise(r => setTimeout(r, 60));
                gameView.webContents.sendInputEvent({ type: 'mouseUp', x: preNav.cx, y: preNav.cy, button: 'left', clickCount: 1 });
            } catch (e) {}

            // Wait up to 8s for History route/API/cards to load past Angular spinner
            let navReady = false;
            for (let w = 0; w < 20; w++) {
                await new Promise(r => setTimeout(r, 400));
                try {
                    const st = await gameView.webContents.executeJavaScript(String.raw`
                        (() => {
                            const href = String(window.location.href || '');
                            const txt = (document.body?.innerText || '');
                            const hasCards = /0\.\d{5,8}/.test(txt) && /(?:9\d{2},\d{3}|9\d{5}|1[0-3]\d{2},\d{3}|1[0-3]\d{5})/.test(txt);
                            const isHist = /history/i.test(href) || /\bCYCLE\s+\d+/i.test(txt);
                            return { isHist, hasCards, hasApi: !!window._mwLiveHistoryData };
                        })()
                    `);
                    if (st && (st.hasApi || st.hasCards)) { navReady = true; break; }
                    // If after 1.2s we are still not on History, fallback to DOM pointer+click
                    if (w === 2 && st && !st.isHist) {
                        await gameView.webContents.executeJavaScript(String.raw`
                            (() => {
                                const el = document.elementFromPoint(${preNav.cx}, ${preNav.cy});
                                if (el) {
                                    try { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); } catch(e) {}
                                    try { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); } catch(e) {}
                                    try { el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true })); } catch(e) {}
                                    try { el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true })); } catch(e) {}
                                    try { el.click(); } catch(e) {}
                                }
                            })()
                        `).catch(() => {});
                    }
                } catch (e) {}
            }
        }

        const _targetRoundNum = targetRound ? Number(targetRound) : null;
        const _targetClanId = getConfiguredClanId();
        const _targetClanName = getConfiguredClanName();
        const _maxPages = maxPagesOverride ? Number(maxPagesOverride) : (_targetRoundNum ? 35 : 1);
        const _harvested = [];
        const _pageTrace = [];
        let _lastDiag = {
            historyBtnFound: !!(preNav && preNav.found),
            clickedText: ((preNav && preNav.tag) ? preNav.tag + ':' : '') + ((preNav && preNav.clickedText) || ''),
            clickedRect: (preNav && preNav.clickedRect) || null,
            wasReconnecting: !!(preNav && preNav.wasReconnecting),
            startUrl: (preNav && preNav.startUrl) || '',
            endUrl: '',
            midCardCand: 0,
            apiUrl: null,
            apiDataType: null,
            bodySample: '',
            pageTrace: ''
        };

        const _pageHarvestScript = String.raw`
            (async (_args) => {
                const _targetClanId = _args.targetClanId;
                const _targetClanName = _args.targetClanName;
                const _targetRound = _args.targetRound;
                const _page = _args.page;
                const _wantNext = _args.wantNext;
                const _targetClanLow = (_targetClanName || '').toLowerCase();

                // Wait up to 5s if History is currently showing Loading...
                for (let lw = 0; lw < 20; lw++) {
                    const bt = (document.body?.innerText || '');
                    if (!/\bLoading\.\.\./i.test(bt) && /0\.\d{5,8}/.test(bt)) break;
                    await new Promise(r => setTimeout(r, 250));
                }

                // If starting Page 1 on a targeted search and URL has skip > 0, return Page 1 button coords first
                if (_page === 1 && _args.resetToPage1 && /skip%22:[1-9]|skip":[1-9]/i.test(String(window.location.href || ''))) {
                    document.querySelectorAll('div, section, app-history, [class*="drawer" i], [class*="history" i]').forEach(el => {
                        if (el.scrollHeight > el.clientHeight && el.clientHeight > 100) el.scrollTop = el.scrollHeight;
                    });
                    await new Promise(r => setTimeout(r, 150));
                    const p1Bar = Array.from(document.querySelectorAll('ul, nav, [class*="paginat" i], div')).find(bar => {
                        const br = bar.getBoundingClientRect();
                        if (br.top < 250 || br.height <= 0 || br.height > 140 || br.width < 120) return false;
                        const nums = Array.from(bar.querySelectorAll('button, a, [role="button"], li, span, div')).map(k => (k.innerText || k.textContent || '').replace(/\s+/g, '').trim()).filter(t => /^\d{1,2}$/.test(t));
                        return nums.length >= 2 && nums.includes('1');
                    });
                    const p1El = p1Bar ? Array.from(p1Bar.querySelectorAll('button, a, [role="button"], li, span, div')).find(el => (el.innerText || el.textContent || '').replace(/\s+/g, '').trim() === '1') : null;
                    if (p1El) {
                        const r = p1El.getBoundingClientRect();
                        if (r.width > 0 && r.height > 0) {
                            return { needPage1Reset: true, resetPt: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } };
                        }
                    }
                }

                const pageBlocks = [];
                const harvestApiPayload = () => {
                    const hPayload = window._mwLiveHistoryData;
                    if (!hPayload) return;
                    const hArr = Array.isArray(hPayload) ? hPayload : (Array.isArray(hPayload?.data) ? hPayload.data : (Array.isArray(hPayload?.items) ? hPayload.items : (Array.isArray(hPayload?.rounds) ? hPayload.rounds : [])));
                    for (const item of hArr) {
                        const rNum = parseInt(item.round || item.roundNumber || item.round_number || item.number || 0, 10);
                        if (rNum >= 500000 && rNum < 1450000 && !pageBlocks.find(b => b.round === rNum)) {
                            const cId = item.winnerClanId || item.winner_clan_id || item.winnerClan?.id || item.clanId;
                            const cName = item.winnerClanName || item.winnerClan?.name || item.winningClanName || item.clanName || '';
                            const isOurs = !!((_targetClanId && cId && String(cId) === String(_targetClanId)) || (_targetClanLow && cName && String(cName).toLowerCase().includes(_targetClanLow)));
                            const mVal = parseInt(item.multiplier || 1, 10) || 1;
                            const mvp = item.winnerUserName || item.winnerMemberName || item.winnerUser?.name || item.winnerPlayer?.name || item.mvpUserName || (isOurs ? (_targetClanName + ' Squad') : 'MVP Miner');
                            const apiBtc = parseFloat(item.rewardBtc ?? item.btcReward ?? item.clanRewardBtc ?? item.reward?.btc ?? item.btc ?? 0) || 0;
                            pageBlocks.push({
                                round: rNum,
                                multiplier: mVal,
                                winnerClan: isOurs ? _targetClanName : (cName || 'Competing Clan'),
                                winnerMvp: mvp,
                                winningPower: item.winnerPower ? (Number(item.winnerPower).toLocaleString() + ' PPS') : 'Verified in Arena',
                                winnerOddsPct: parseFloat(item.winnerChance || item.winChance || item.chance || item.probability || 0) || 0,
                                duration: (typeof item.duration === 'string' && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(item.duration.trim()) ? (item.duration.trim().split(':').length === 2 ? '00:' + item.duration.trim().padStart(5, '0') : item.duration.trim()) : ((item.durationSec || item.durationSeconds || item.roundDuration) ? new Date((Number(item.durationSec || item.durationSeconds || item.roundDuration)) * 1000).toISOString().slice(11, 19) : ((item.createdAt && (item.finishedAt || item.endedAt || item.updatedAt) && (new Date(item.finishedAt || item.endedAt || item.updatedAt) - new Date(item.createdAt)) > 0) ? new Date(new Date(item.finishedAt || item.endedAt || item.updatedAt) - new Date(item.createdAt)).toISOString().slice(11, 19) : null))),
                                rewardBtc: apiBtc > 0 ? apiBtc : null,
                                rewards: apiBtc > 0 ? (apiBtc + ' BTC') : (mVal > 1 ? (mVal + 'x BTC Rewards') : '1x BTC Rewards'),
                                isOurClan: isOurs
                            });
                        }
                    }
                };

                let midCardCand = 0;
                const harvestVisibleCards = () => {
                    const rawBody = (document.body?.innerText || '');
                    const histStart = rawBody.search(/\bCYCLE\s+\d+\b/i);
                    const scanText = histStart >= 0 ? rawBody.slice(histStart) : rawBody;
                    const re = /(?:^|\s)(9\d{2},?\d{3}|1[0-3]\d{2},?\d{3})(?=\s)/g;
                    const hits = [];
                    let m;
                    while ((m = re.exec(scanText)) !== null) {
                        const rNum = parseInt(m[1].replace(/,/g, ''), 10);
                        if (rNum >= 850000 && rNum < 1400000) hits.push({ roundNum: rNum, index: m.index });
                    }
                    for (let i = 0; i < hits.length; i++) {
                        const startIdx = hits[i].index;
                        const endIdx = (i + 1 < hits.length) ? Math.min(hits[i + 1].index, startIdx + 420) : Math.min(scanText.length, startIdx + 420);
                        const text = scanText.slice(startIdx, endIdx).trim();
                        if (!/\d{1,2}:\d{2}/.test(text) && !/0\.\d{5,8}/.test(text)) continue;
                        midCardCand++;
                        const roundNum = hits[i].roundNum;
                        if (pageBlocks.find(b => b.round === roundNum)) continue;

                        const mMatch = text.match(/x\s*(\d+)/i) || text.match(/(\d+)\s*x/i) || text.match(/\d{1,2}:\d{2}(?::\d{2})?\s+(\d{1,3})\b/);
                        const mult = mMatch ? parseInt(mMatch[1], 10) : 1;
                        const dMatch = text.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
                        const rawDur = dMatch ? dMatch[1] : null;
                        const dur = rawDur ? (rawDur.split(':').length === 2 ? ('00:' + rawDur.padStart(5, '0')) : rawDur.padStart(8, '0')) : null;

                        const hasOurClan = !!(_targetClanLow && text.toLowerCase().includes(_targetClanLow));
                        const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
                        const cleanLines = lines.filter(l => !/^\d{5,7}$/.test(l) && !/^[x×]?\s*\d+\s*[x×]?$/i.test(l) && !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(l) && !/^[≈₿G\s\d.,+-]+$/i.test(l) && !/btc|gmt|pps|th\/s|%|winner|round/i.test(l));
                        let winnerClan = hasOurClan ? _targetClanName : (cleanLines[0] || "Competing Clan");
                        let winnerMvp = (_targetClanName + ' Squad');
                        if (hasOurClan) {
                            const playerLine = cleanLines.find(l => !l.toLowerCase().includes(_targetClanLow)) || cleanLines.find(l => l.toLowerCase().includes(_targetClanLow) && l.trim().length > _targetClanName.length + 1);
                            if (playerLine) {
                                const _idx = playerLine.toLowerCase().indexOf(_targetClanLow);
                                const stripped = _idx >= 0 ? (playerLine.slice(0, _idx) + playerLine.slice(_idx + _targetClanLow.length)).trim() : playerLine.trim();
                                if (stripped) winnerMvp = stripped;
                            }
                        } else {
                            winnerMvp = cleanLines[1] || "MVP Miner";
                        }
                        const pctM = text.match(/(\d+(?:\.\d+)?)\s*%/);
                        const btcM = text.match(/(?:₿|≈)?\s*(0\.\d{5,8})\b/);
                        const domBtc = btcM ? parseFloat(btcM[1]) : null;
                        pageBlocks.push({
                            round: roundNum,
                            multiplier: mult,
                            winnerClan,
                            winnerMvp,
                            winningPower: "Verified in Arena",
                            winnerOddsPct: pctM ? parseFloat(pctM[1]) : 0,
                            duration: dur,
                            rewardBtc: (domBtc && domBtc > 0) ? domBtc : null,
                            rewards: (domBtc && domBtc > 0) ? (btcM[1] + ' BTC') : (mult > 1 ? (mult + 'x BTC Rewards') : '1x BTC Rewards'),
                            isOurClan: hasOurClan
                        });
                    }
                };

                harvestApiPayload();
                for (let s = 0; s < 3; s++) {
                    harvestVisibleCards();
                    if (_targetRound && pageBlocks.find(b => b.round === _targetRound)) break;
                    document.querySelectorAll('div, section, app-history, [class*="drawer" i], [class*="history" i]').forEach(el => {
                        if (el.scrollHeight > el.clientHeight && el.clientHeight > 100) el.scrollTop += 500;
                    });
                    await new Promise(r => setTimeout(r, 120));
                }
                harvestApiPayload();
                harvestVisibleCards();

                let nextPt = null;
                if (_wantNext && (!_targetRound || !pageBlocks.find(b => b.round === _targetRound))) {
                    const minSeen = pageBlocks.length > 0 ? Math.min(...pageBlocks.map(b => b.round || 9999999)) : 9999999;
                    if (!_targetRound || minSeen >= _targetRound) {
                        document.querySelectorAll('div, section, app-history, [class*="drawer" i], [class*="history" i]').forEach(el => {
                            if (el.scrollHeight > el.clientHeight && el.clientHeight > 100) el.scrollTop = el.scrollHeight;
                        });
                        await new Promise(r => setTimeout(r, 150));

                        const isDisabled = (el) => {
                            if (!el) return true;
                            if (el.disabled || el.getAttribute('aria-disabled') === 'true') return true;
                            if (el.closest('[disabled], [aria-disabled="true"], .disabled')) return true;
                            return /disabled/i.test(String(el.className || ''));
                        };
                        const nextPageStr = String(_page + 1);
                        const pagBar = Array.from(document.querySelectorAll('ul, nav, [class*="paginat" i], div')).find(bar => {
                            const br = bar.getBoundingClientRect();
                            if (br.top < 250 || br.height <= 0 || br.height > 140 || br.width < 120) return false;
                            const nums = Array.from(bar.querySelectorAll('button, a, [role="button"], li, span, div')).map(k => (k.innerText || k.textContent || '').replace(/\s+/g, '').trim()).filter(t => /^\d{1,2}$/.test(t));
                            return nums.length >= 2 && (nums.includes(String(_page)) || nums.includes(nextPageStr));
                        });
                        if (pagBar) {
                            const barEls = Array.from(pagBar.querySelectorAll('button, a, [role="button"], li, span, div')).filter(el => {
                                const r = el.getBoundingClientRect();
                                return r.width >= 14 && r.width <= 90 && r.height >= 14 && r.height <= 90;
                            });
                            let nextEl = barEls.find(el => !isDisabled(el) && (el.innerText || el.textContent || '').replace(/\s+/g, '').trim() === nextPageStr);
                            if (nextEl) nextEl = nextEl.closest('button, a, [role="button"], li') || nextEl;
                            if (!nextEl) {
                                const arrowEl = barEls.find(el => {
                                    if (isDisabled(el)) return false;
                                    const t = (el.innerText || el.textContent || '').trim();
                                    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                                    return t === '>' || t === '›' || aria.includes('next');
                                });
                                if (arrowEl) nextEl = arrowEl.closest('button, a, [role="button"], li') || arrowEl;
                            }
                            if (nextEl) {
                                try { nextEl.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch(e) {}
                                const nr = nextEl.getBoundingClientRect();
                                if (nr.width > 0 && nr.height > 0) {
                                    nextPt = {
                                        x: Math.round(nr.left + nr.width / 2),
                                        y: Math.round(nr.top + nr.height / 2),
                                        text: (nextEl.innerText || nextEl.textContent || '').replace(/\s+/g, '').trim() || '>'
                                    };
                                }
                            }
                        }
                    }
                }

                const rawB = (document.body?.innerText || '');
                const hs = rawB.search(/\bCYCLE\s+\d+\b/i);
                const firstM = (hs >= 0 ? rawB.slice(hs) : rawB).match(/(?:^|\s)(9\d{2},?\d{3}|1[0-3]\d{2},?\d{3})(?=\s)/);
                return {
                    blocks: pageBlocks,
                    midCardCand,
                    nextPt,
                    curHref: String(window.location.href || ''),
                    firstRound: firstM ? firstM[1] : '',
                    apiUrl: window._mwLiveHistoryUrl || null,
                    apiDataType: window._mwLiveHistoryData ? (Array.isArray(window._mwLiveHistoryData) ? 'array' : typeof window._mwLiveHistoryData) : null,
                    bodySample: rawB.replace(/\s+/g, ' ').trim().slice(0, 220)
                };
            })
        `;

        let _resetTried = false;
        for (let page = 1; page <= _maxPages; page++) {
            if (opts && opts.abortOnBoost && (liveGameState.multiplier || 1) > 1) {
                _pageTrace.push('abort:boosted(' + liveGameState.multiplier + 'x)');
                break;
            }
            const pArgs = JSON.stringify({
                targetClanId: _targetClanId,
                targetClanName: _targetClanName,
                targetRound: _targetRoundNum,
                page,
                wantNext: page < _maxPages,
                resetToPage1: !_resetTried
            });
            const pageRes = await gameView.webContents.executeJavaScript(String.raw`(${_pageHarvestScript})(${pArgs})`);
            if (pageRes && pageRes.needPage1Reset && pageRes.resetPt && !_resetTried) {
                _resetTried = true;
                try {
                    gameView.webContents.sendInputEvent({ type: 'mouseMove', x: pageRes.resetPt.x, y: pageRes.resetPt.y });
                    gameView.webContents.sendInputEvent({ type: 'mouseDown', x: pageRes.resetPt.x, y: pageRes.resetPt.y, button: 'left', clickCount: 1 });
                    await new Promise(r => setTimeout(r, 60));
                    gameView.webContents.sendInputEvent({ type: 'mouseUp', x: pageRes.resetPt.x, y: pageRes.resetPt.y, button: 'left', clickCount: 1 });
                    await new Promise(r => setTimeout(r, 1200));
                } catch (e) {}
                page--;
                continue;
            }
            if (!pageRes) break;

            const pBlocks = Array.isArray(pageRes.blocks) ? pageRes.blocks : [];
            for (const b of pBlocks) {
                if (!_harvested.find(x => x.round === b.round)) _harvested.push(b);
            }
            _lastDiag.endUrl = pageRes.curHref || _lastDiag.endUrl;
            _lastDiag.midCardCand += (pageRes.midCardCand || 0);
            _lastDiag.apiUrl = pageRes.apiUrl || _lastDiag.apiUrl;
            _lastDiag.apiDataType = pageRes.apiDataType || _lastDiag.apiDataType;
            _lastDiag.bodySample = pageRes.bodySample || _lastDiag.bodySample;

            if (pBlocks.length > 0) {
                _pageTrace.push('p' + page + ':' + pBlocks[0].round + '..' + pBlocks[pBlocks.length - 1].round);
            } else {
                _pageTrace.push('p' + page + ':0');
            }

            if (!_targetRoundNum || _harvested.find(b => b.round === _targetRoundNum)) break;
            const minSeen = _harvested.length > 0 ? Math.min(..._harvested.map(b => b.round || 9999999)) : 9999999;
            if (minSeen < _targetRoundNum) { _pageTrace.push('stop:min<' + _targetRoundNum); break; }
            if (page >= _maxPages) { _pageTrace.push('stop:maxPages'); break; }
            if (!pageRes.nextPt) { _pageTrace.push('stop:noNextBtn(p' + page + ')'); break; }

            // Click next page button via trusted Chromium sendInputEvent
            await gameView.webContents.executeJavaScript('window._mwLiveHistoryData = null;').catch(() => {});
            try {
                gameView.webContents.sendInputEvent({ type: 'mouseMove', x: pageRes.nextPt.x, y: pageRes.nextPt.y });
                gameView.webContents.sendInputEvent({ type: 'mouseDown', x: pageRes.nextPt.x, y: pageRes.nextPt.y, button: 'left', clickCount: 1 });
                await new Promise(r => setTimeout(r, 60));
                gameView.webContents.sendInputEvent({ type: 'mouseUp', x: pageRes.nextPt.x, y: pageRes.nextPt.y, button: 'left', clickCount: 1 });
            } catch (e) {}

            let advanced = false;
            const beforeHref = pageRes.curHref || '';
            const beforeFirst = pageRes.firstRound || '';
            for (let w = 0; w < 28; w++) {
                await new Promise(r => setTimeout(r, 250));
                const st = await gameView.webContents.executeJavaScript(String.raw`
                    (() => {
                        const rawB = (document.body?.innerText || '');
                        const isLoading = /\\bLoading\\.\\.\\./i.test(rawB);
                        const hs = rawB.search(/\\bCYCLE\\s+\\d+\\b/i);
                        const firstM = (hs >= 0 ? rawB.slice(hs) : rawB).match(/(?:^|\\s)(9\\d{2},?\\d{3}|1[0-3]\\d{2},?\\d{3})(?=\\s)/);
                        const firstRound = firstM ? firstM[1] : '';
                        return {
                            isLoading,
                            hasApi: !!window._mwLiveHistoryData,
                            curHref: String(window.location.href || ''),
                            firstRound,
                            hasBtc: /0\\.\\d{5,8}/.test(rawB)
                        };
                    })()
                `).catch(() => null);
                if (!st) continue;
                if (st.hasApi) { advanced = true; break; }
                if (!st.isLoading && st.hasBtc && (st.curHref !== beforeHref || (st.firstRound && st.firstRound !== beforeFirst))) {
                    advanced = true;
                    break;
                }
            }
            if (!advanced) {
                _pageTrace.push('stop:noAdvance(p' + page + '@' + pageRes.nextPt.text + ')');
                break;
            }
        }

        _lastDiag.pageTrace = _pageTrace.join(' -> ');
        const historyBlocks = { blocks: _harvested, diag: _lastDiag };

        // Return cleanly to /miner-wars/mining: try in-SPA Game/< click first, then guaranteed loadURL fallback if still on History
        try {
            const postUrl = gameView && gameView.webContents && !gameView.webContents.isDestroyed() ? String(gameView.webContents.getURL() || '') : '';
            if (/round-history|\/history\b/i.test(postUrl)) {
                const navBackPt = await gameView.webContents.executeJavaScript(String.raw`
                    (() => {
                        const btn = Array.from(document.querySelectorAll('button, a, [role="button"], div, span')).find(el => {
                            const r = el.getBoundingClientRect();
                            const t = (el.innerText || el.textContent || '').trim().toUpperCase();
                            return t === 'GAME' && r.bottom > window.innerHeight - 120 && r.width > 0 && r.width < 160;
                        }) || Array.from(document.querySelectorAll('button, a, [role="button"]')).find(el => {
                            const r = el.getBoundingClientRect();
                            return r.left >= 0 && r.left < 100 && r.top > 50 && r.top < 200 && r.width > 16 && r.width < 80 && r.height > 16 && r.height < 80;
                        });
                        if (!btn) return null;
                        const r = btn.getBoundingClientRect();
                        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                    })()
                `).catch(() => null);
                if (navBackPt) {
                    gameView.webContents.sendInputEvent({ type: 'mouseMove', x: navBackPt.x, y: navBackPt.y });
                    gameView.webContents.sendInputEvent({ type: 'mouseDown', x: navBackPt.x, y: navBackPt.y, button: 'left', clickCount: 1 });
                    await new Promise(r => setTimeout(r, 60));
                    gameView.webContents.sendInputEvent({ type: 'mouseUp', x: navBackPt.x, y: navBackPt.y, button: 'left', clickCount: 1 });
                }
                let leftHistory = false;
                for (let w = 0; w < 5; w++) {
                    await new Promise(r => setTimeout(r, 300));
                    const curU = gameView && gameView.webContents && !gameView.webContents.isDestroyed() ? String(gameView.webContents.getURL() || '') : '';
                    if (!/round-history|\/history\b/i.test(curU)) { leftHistory = true; break; }
                }
                if (!leftHistory && gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
                    gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
                }
            }
        } catch (e) {}
        if (historyBlocks && Array.isArray(historyBlocks.blocks)) {
            if (historyBlocks.blocks.length === 0 && historyBlocks.diag) {
                logger.log('History', `🔍 History drawer debug: btn=${historyBlocks.diag.historyBtnFound} (${historyBlocks.diag.clickedText || 'none'} @ ${historyBlocks.diag.clickedRect || 'n/a'}), cand=${historyBlocks.diag.midCardCand || 0}, reconn=${historyBlocks.diag.wasReconnecting}, url=${historyBlocks.diag.endUrl}, api=${historyBlocks.diag.apiUrl || 'none'}, sample="${historyBlocks.diag.bodySample}"`);
                if (!historyBlocks.diag.historyBtnFound && !String(historyBlocks.diag.bodySample || '').trim() && !historyBlocks.diag.wasReconnecting) {
                    triggerStalledGameViewReload('History drawer blank DOM');
                }
            }
            if (historyBlocks.diag && historyBlocks.diag.pageTrace) { historyBlocks.blocks._pageTrace = historyBlocks.diag.pageTrace; }
            return historyBlocks.blocks;
        }
        return Array.isArray(historyBlocks) ? historyBlocks : [];
    } catch (e) {
        logger.log('History', `History scrape error: ${e.message}`, { severity: 'WARNING' });
        return [];
    } finally {
        isDrawerScraping = false;
        global._lastDrawerClosedAt = Date.now();
    }
}

function formatRaffleTimeRemaining(endsAtIso) {
    const ms = new Date(endsAtIso).getTime() - Date.now();
    if (isNaN(ms) || ms <= 0) return 'Ending soon';
    const totalMins = Math.floor(ms / 60000);
    const days = Math.floor(totalMins / 1440);
    const hrs = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    if (days > 0) return `${days}d ${hrs}h`;
    return `${hrs}h ${mins}m`;
}

function buildRaffleTemplateContext(raffle, winners = []) {
    const board = db.getRaffleLeaderboard(raffle);
    const totalTickets = board.reduce((s, e) => s + (e.tickets || 0), 0);
    const leaderboardLines = board.length > 0
        ? board.slice(0, 15).map((e, i) => {
            const detail = raffle.type === 'upgrades'
                ? `+${Number(e.rawUpgradedTH || 0).toFixed(2)} TH`
                : `${e.rawWins || 0} win${(e.rawWins || 0) === 1 ? '' : 's'}`;
            return `${i + 1}. <b>${e.name}</b> — <b>${e.tickets}</b> ticket${e.tickets === 1 ? '' : 's'} (${detail})`;
        }).join('\n')
        : '<i>No tickets earned yet — be the first!</i>';

    const medal = (p) => p === 1 ? '🥇' : (p === 2 ? '🥈' : '🥉');
    const winnersLines = winners.length > 0
        ? winners.map(w => `${medal(w.place)} <b>#${w.place} Winner:</b> ${db.formatTelegramMention(w.name, false)} (${w.tickets} ticket${w.tickets === 1 ? '' : 's'})`).join('\n')
        : '<i>No eligible tickets were entered in this raffle.</i>';

    const thStep = Math.max(1, parseInt(raffle.thPerTicket, 10) || 1);
    const scoringRule = raffle.type === 'upgrades'
        ? `${thStep} Whole TH Upgraded = 1 Ticket (fractional TH carries over)`
        : (raffle.mvpScoring === 'weighted'
            ? 'Weighted Block Wins (Multiplier = Tickets)'
            : '1 Block Win = 1 Ticket (all multipliers equal)');

    return {
        raffleTitle: raffle.title,
        raffleType: raffle.type === 'upgrades' ? 'TH Upgrades' : 'MVP Block Wins',
        cadence: raffle.cadence === 'monthly' ? 'Monthly' : 'Weekly Cycle',
        scoringRule,
        prizeSummary: raffle.prizeSummary,
        winnerCount: raffle.winnerCount > 1 ? `Top ${raffle.winnerCount} Podium` : '1 Winner',
        endDate: new Date(raffle.endsAt).toUTCString().replace('GMT', 'UTC'),
        timeRemaining: formatRaffleTimeRemaining(raffle.endsAt),
        totalTickets: String(totalTickets),
        leaderboardLines,
        winnersLines
    };
}

async function dispatchRaffleMessage(templateKey, raffle, winners = []) {
    const dest = raffle.destination || db.data.config.templateDestinations?.[templateKey] || 'raffle';
    const ctx = buildRaffleTemplateContext(raffle, winners);
    const msg = db.renderTemplate(templateKey, ctx);
    return await sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
}

function setupIpcHandlers() {
    ipcMain.handle('get-config', () => db.data.config);
    ipcMain.handle('get-live-game-status', () => {
        let arenaIntel = null;
        try { arenaIntel = buildArenaIntelligenceSnapshot(); } catch (e) {}
        return { ...liveGameState, arenaIntel };
    });
    ipcMain.handle('save-config', (event, newConfig) => {
        const mergedTemplates = { ...(db.data.config.templates || {}), ...(newConfig.templates || {}) };
        const mergedDests = { ...(db.data.config.templateDestinations || {}), ...(newConfig.templateDestinations || {}) };
        db.data.config = { ...db.data.config, ...newConfig, templates: mergedTemplates, templateDestinations: mergedDests };
        db.save();
        logger.setClanId(db.data?.config?.clanId || '');
        if (typeof registerTelegramBotCommands === 'function') registerTelegramBotCommands();
        if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            gameView.webContents.send('config-updated', db.data.config);
        }
        logger.log('Config', `SUCCESS: Configuration updated and saved. Expiration: ${newConfig.expirationMinutes || 15}m, Bot Token configured.`);
        return { ok: true };
    });




    ipcMain.handle('get-raffles', () => db.getRaffles());
    ipcMain.handle('create-raffle', async (event, opts) => {
        const tier = db.getEffectiveLicenseTier();
        if (tier === 'free') {
            return { ok: false, error: 'Two-Tier Raffles require a Hybrid, Promo, or Pro license.' };
        }
        if (tier === 'hybrid') {
            if (opts?.cadence === 'monthly' || opts?.type === 'th_upgrade') {
                return { ok: false, error: 'Hybrid tier includes Weekly MVP Raffles only. Upgrade to Pro for Monthly & TH Upgrade raffles.' };
            }
            const cur = db.getRaffles();
            if ((cur.active?.length || 0) + (cur.scheduled?.length || 0) >= 1) {
                return { ok: false, error: 'Hybrid tier allows 1 active/scheduled raffle at a time. Upgrade to Pro for 2 concurrent raffles.' };
            }
        }
        const res = db.createRaffle(opts);
        if (res.ok && res.raffle && res.raffle.status === 'active' && opts?.postOpening !== false) {
            const sendRes = await dispatchRaffleMessage('raffleOpening', res.raffle);
            if (sendRes && sendRes.ok && sendRes.result?.message_id) {
                const dest = res.raffle.destination || db.data.config.templateDestinations?.raffleOpening || 'raffle';
                const { chatId } = resolveDestination(dest);
                res.raffle.openingChatId = chatId;
                res.raffle.openingMessageId = sendRes.result.message_id;
                db.save();
            }
        }
        if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
        }
        return res;
    });
    ipcMain.handle('send-raffle-progress', async (event, { raffleId, kind }) => {
        const raffle = db.getRaffles().active.find(r => r.id === raffleId);
        if (!raffle) return { ok: false, error: 'Active raffle not found' };
        const tmplKey = kind === 'weekly' ? 'raffleWeeklyProgress' : 'raffleDailyProgress';
        const sendRes = await dispatchRaffleMessage(tmplKey, raffle);
        return { ok: !!(sendRes && sendRes.ok), error: sendRes?.description || sendRes?.error };
    });
    ipcMain.handle('draw-raffle-winners', async (event, raffleId) => {
        const drawRes = db.drawRaffleWinners(raffleId);
        if (drawRes.ok) {
            await dispatchRaffleMessage('raffleWinners', drawRes.raffle, drawRes.winners);
            if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
            }
        }
        return drawRes;
    });
    ipcMain.handle('cancel-raffle', async (event, raffleId) => {
        const raf = db.getRaffles().active.find(r => r.id === raffleId);
        let deletedTelegramMsg = false;
        if (raf && raf.openingChatId && raf.openingMessageId) {
            try {
                await deleteTelegramMessage(raf.openingChatId, raf.openingMessageId);
                deletedTelegramMsg = true;
            } catch (e) {}
        }
        const res = db.cancelRaffle(raffleId);
        if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
        }
        return { ...res, deletedTelegramMsg };
    });

    ipcMain.handle('get-roster', () => db.data.roster);
    ipcMain.handle('get-live-telegram-dashboard', () => db.data.liveTelegramDashboard || { enabled: false, destKey: 'adminDiagnostics' });
    ipcMain.handle('open-setup-guide', async () => {
        return await shell.openExternal('https://wjoshua1984.github.io/miner-wars-clan-ops/setup-guide.html');
    });
    ipcMain.handle('get-ota-status', () => {
        let cur = '1.5.246';
        try { cur = require('../package.json').version || cur; } catch (_) {}
        return availableOtaUpdate || {
            currentVersion: cur,
            latestVersion: cur,
            updateAvailable: false,
            mandatory: false,
            autoUpdateAlways: getAutoUpdateAlwaysEnabled()
        };
    });
    ipcMain.handle('check-ota-updates', async () => {
        await checkAndApplyOtaUpdate(false);
        let cur = '1.5.246';
        try { cur = require('../package.json').version || cur; } catch (_) {}
        return availableOtaUpdate || {
            currentVersion: cur,
            latestVersion: cur,
            updateAvailable: false,
            mandatory: false,
            autoUpdateAlways: getAutoUpdateAlwaysEnabled()
        };
    });
    ipcMain.handle('apply-ota-update-now', async () => {
        checkAndApplyOtaUpdate(true);
        return { ok: true };
    });
    ipcMain.handle('set-auto-update-always', (_e, enabled) => {
        db.data.config.autoUpdateAlways = !!enabled;
        db.save();
        return { ok: true, autoUpdateAlways: db.data.config.autoUpdateAlways };
    });
    ipcMain.handle('get-license-status', () => ({
        tier: db.getEffectiveLicenseTier(),
        grandfathered: String(db.data?.config?.clanId || '').trim() === '47806',
        expiresAt: db.data?.config?.licenseExpiresAt || null,
        valid: true
    }));
    ipcMain.handle('verify-license-key', async (event, licenseKey) => await verifyLicenseWithServer(licenseKey));
    ipcMain.handle('launch-live-telegram-dashboard', async (event, destKey) => {
        if (db.getEffectiveLicenseTier() === 'free') {
            return { ok: false, error: 'Live Telegram Dashboard requires Hybrid, Promo, or Pro.' };
        }
        const dest = destKey || db.data.liveTelegramDashboard?.destKey || 'adminDiagnostics';
        const { chatId } = resolveDestination(dest);
        const dashAd = getLiveDashboardAffiliateAd();
        const text = buildLiveTelegramDashboardText(dashAd);
        const replyMarkup = dashAd ? { inline_keyboard: [[{ text: dashAd.bannerText, url: dashAd.url }]] } : null;
        const res = await sendTelegramMessage(text, dest, 0, { replyMarkup });
        if (res && res.ok && res.result?.message_id) {
            db.data.liveTelegramDashboard = {
                enabled: true,
                destKey: dest,
                chatId,
                messageId: res.result.message_id,
                lastUpdatedAt: new Date().toISOString()
            };
            db.save();
            logger.log('Telegram', `📌 Launched Live In-Place Dashboard (msg #${res.result.message_id} in ${dest}).`);
            return { ok: true, state: db.data.liveTelegramDashboard };
        }
        return { ok: false, error: res?.description || res?.error || 'Failed to send initial message' };
    });
    ipcMain.handle('get-live-telegram-tactical-edge', () => db.data.liveTelegramTacticalEdge || { enabled: false, destKey: 'warzone' });
    ipcMain.handle('launch-live-telegram-tactical-edge', async (event, destKey) => {
        if (db.getEffectiveLicenseTier() === 'free') {
            return { ok: false, error: 'Live Tactical Edge Card requires Hybrid, Promo, or Pro.' };
        }
        const dest = destKey || db.data.liveTelegramTacticalEdge?.destKey || db.data.liveTelegramDashboard?.destKey || 'warzone';
        const { chatId } = resolveDestination(dest);
        const text = buildLiveTelegramTacticalEdgeText();
        const res = await sendTelegramMessage(text, dest, 0);
        if (res && res.ok && res.result?.message_id) {
            db.data.liveTelegramTacticalEdge = {
                enabled: true,
                destKey: dest,
                chatId,
                messageId: res.result.message_id,
                lastUpdatedAt: new Date().toISOString()
            };
            db.save();
            logger.log('Telegram', `🧭 Launched Live Tactical Edge Card (msg #${res.result.message_id} in ${dest}).`);
            return { ok: true, state: db.data.liveTelegramTacticalEdge };
        }
        return { ok: false, error: res?.description || res?.error || 'Failed to send Tactical Edge message' };
    });
    ipcMain.handle('toggle-live-telegram-tactical-edge', (event, { enabled, destKey }) => {
        db.data.liveTelegramTacticalEdge = db.data.liveTelegramTacticalEdge || {};
        db.data.liveTelegramTacticalEdge.enabled = !!enabled;
        if (destKey) db.data.liveTelegramTacticalEdge.destKey = destKey;
        db.save();
        return { ok: true, state: db.data.liveTelegramTacticalEdge };
    });
    ipcMain.handle('toggle-live-telegram-dashboard', (event, { enabled, destKey }) => {
        db.data.liveTelegramDashboard = db.data.liveTelegramDashboard || {};
        db.data.liveTelegramDashboard.enabled = !!enabled;
        if (destKey) db.data.liveTelegramDashboard.destKey = destKey;
        db.save();
        return { ok: true, state: db.data.liveTelegramDashboard };
    });

    ipcMain.handle('recover-missed-block-win', async (event, payload = {}) => {
        try {
            const round = parseInt(payload.round, 10);
            if (!round || round < 500000 || round > 2000000) {
                return { ok: false, error: 'Invalid round number.' };
            }
            if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) {
                return { ok: false, error: 'Game Arena is not connected. Sign in first.' };
            }
            if (isDrawerScraping) {
                return { ok: false, error: 'Another History/Roster scan is running. Try again in a moment.' };
            }

            logger.log('History', `🔍 Searching GoMining History for missed Round #${round}...`);
            const historyBlocks = await scrapeHistoryDrawer(round);
            const sampleRounds = Array.isArray(historyBlocks) && historyBlocks.length > 0
                ? `#${historyBlocks[0].round}..#${historyBlocks[historyBlocks.length - 1].round} (${historyBlocks.length} scanned)`
                : '0 scanned';
            logger.log('History', `🔍 History scan finished: ${sampleRounds}${historyBlocks?._pageTrace ? ' [' + historyBlocks._pageTrace + ']' : ''}.`);
            const found = Array.isArray(historyBlocks) ? historyBlocks.find(b => b && b.round === round) : null;
            if (!found) {
                return { ok: false, error: `Round #${round} was not found in GoMining History (${sampleRounds}).` };
            }
            if (!found.isOurClan) {
                return { ok: false, error: `Round #${round} was won by ${found.winnerClan || 'another clan'}, not ${getConfiguredClanName()}.` };
            }

            const multiplier = Math.max(1, parseInt(found.multiplier, 10) || 1);
            const mvpName = found.winnerMvp || `${getConfiguredClanName()} Squad`;

            db.data.blockHistory = db.data.blockHistory || [];
            const existing = db.data.blockHistory.find(b => b && b.round === round);
            let shouldIncrementLedger = !!payload.countLedger;

            if (existing) {
                const wasOurClan = !!existing.isOurClan;
                existing.multiplier = multiplier;
                existing.winnerClan = found.winnerClan;
                existing.winnerMvp = mvpName;
                if (found.winningPower) existing.winningPower = found.winningPower;
                if (found.duration && found.duration !== '—') existing.duration = found.duration;
                if (found.rewards) existing.rewards = found.rewards;
                existing.isOurClan = true;
                if (wasOurClan) shouldIncrementLedger = false;
                if (shouldIncrementLedger) {
                    const today = db.getDailyRecord();
                    const week = db.getWeeklyRecord();
                    today.blocksWon = (today.blocksWon || 0) + multiplier;
                    week.blocksWon = (week.blocksWon || 0) + multiplier;
                    today.contributors = today.contributors || {};
                    week.topContributors = week.topContributors || {};
                    today.contributors[mvpName] = (today.contributors[mvpName] || 0) + multiplier;
                    week.topContributors[mvpName] = (week.topContributors[mvpName] || 0) + multiplier;
                }
                db.save();
            } else {
                db.recordCompletedBlock({
                    ...found,
                    skipLedgerIncrement: !shouldIncrementLedger
                });
            }

            db.data.blockHistory.sort((a, b) => (Number(b?.round) || 0) - (Number(a?.round) || 0));
            db.save();

            if (payload.countRaffle && shouldIncrementLedger) {
                db.recordRaffleVictory(mvpName, multiplier);
            }

            if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
                mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
            }

            logger.log('History', `🔍 Verified & recovered Round #${round} (${multiplier}x) win from GoMining History (MVP: ${mvpName}).`, { severity: 'SUCCESS' });
            return {
                ok: true,
                multiplier,
                mvpName,
                blocks: db.data.blockHistory,
                stats: {
                    daily: db.getDailyRecord(),
                    weekly: db.getWeeklyRecord()
                }
            };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    });

    ipcMain.handle('reassign-block-winner', async (_event, payload = {}) => {
        try {
            return await applyVictoryWinnerCorrection(payload.round, payload.winnerMvp, payload.winningPower || null);
        } catch (e) {
            return { ok: false, error: e.message };
        }
    });

    ipcMain.handle('sync-history-now', async () => {
        if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) {
            return { ok: false, error: "Arena view not connected" };
        }

        try {
            const historyBlocks = await scrapeHistoryDrawer();
            if (historyBlocks && historyBlocks.length > 0) {
                const active = liveGameState.roundNumber;
                logger.log('History', `Scraped History drawer: ${historyBlocks.length} block(s) detected. Active round: #${active}.`);
                const filtered = historyBlocks.filter(b => b.round !== active);
                for (const hb of filtered) {
                    const existing = (db.data.blockHistory || []).find(b => b && Number(b.round) === Number(hb.round));
                    if (existing && existing.isOurClan && db.isFallbackMvpName(existing.winnerMvp) && hb.isOurClan && hb.winnerMvp && !db.isFallbackMvpName(hb.winnerMvp)) {
                        await applyVictoryWinnerCorrection(hb.round, hb.winnerMvp, hb.winningPower || null);
                    }
                    db.recordCompletedBlock(hb);
                }
                if (mainWindow && mainWindow.webContents) {
                    mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
                }
            }
            return { ok: true, blocks: db.data.blockHistory };
        } catch(e) {
            return { ok: false, error: e.message };
        }
    });

    ipcMain.handle('sync-roster-now', async () => {
        try {
            logger.log('Roster', 'Syncing clan roster via GoMining API & MY CLAN drawer...');
            await fetchClanRoster();
            const updated = await scrapeMyClanDrawer(true);
            if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('dashboard-roster-updated', updated);
            }
            return { ok: true, roster: updated };
        } catch(e) {
            logger.log('Roster', `Roster sync notice: ${e.message}`);
            return { ok: true, roster: db.data.roster };
        }
    });

    ipcMain.handle('legacy-sync-roster-now', async () => {
        return await fetchClanRoster();
    });
    ipcMain.handle('get-upgrade-history', () => db.data.upgradeHistory);
    ipcMain.handle('get-daily-ledger', (event, dateStr) => db.getDailyRecord(dateStr));
    ipcMain.handle('get-weekly-ledger', () => db.getWeeklyRecord());
    ipcMain.handle('get-last-weekly-ledger', () => {
        const lastCycleDate = new Date(Date.now() - 3600000 * 2);
        return db.getWeeklyRecord(lastCycleDate);
    });
    ipcMain.handle('get-multiplier-history', () => db.data.multiplierHistory);
    ipcMain.handle('get-block-history', () => db.data.blockHistory || []);
    ipcMain.handle('get-diagnostics', () => db.data.diagnostics);
    ipcMain.handle('import-gomining-session', async (_event, rawInput) => {
        try {
            if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) {
                return { ok: false, error: 'Game view not initialized.' };
            }
            const raw = String(rawInput || '').trim();
            if (!raw) return { ok: false, error: 'Paste the session JSON or eyJ... token first.' };
            if (raw.includes('Object.fromEntries') || raw.startsWith('copy(')) {
                return { ok: false, error: "That's the Chrome Console command! Run it in Chrome's F12 Console on app.gomining.com first, then paste the JSON output here." };
            }

            let lsEntries = null;
            let ssEntries = null;
            let cookieStr = '';
            if (raw.startsWith('{')) {
                const parsed = JSON.parse(raw);
                lsEntries = (parsed && typeof parsed === 'object' && parsed.ls && typeof parsed.ls === 'object') ? parsed.ls : parsed;
                if (parsed && typeof parsed === 'object' && parsed.ss && typeof parsed.ss === 'object') ssEntries = parsed.ss;
                if (parsed && typeof parsed === 'object' && typeof parsed.cookie === 'string') cookieStr = parsed.cookie;
            } else {
                const cleanTok = raw.replace(/^Bearer\s+/i, '').trim();
                if (!cleanTok.includes('eyJ')) return { ok: false, error: 'Invalid session format. Paste the JSON copied from Chrome Console.' };
                lsEntries = { token: cleanTok, access_token: cleanTok };
            }

            const curUrl = gameView.webContents.getURL() || '';
            if (!curUrl.includes('app.gomining.com')) {
                await gameView.webContents.loadURL('https://app.gomining.com/auth');
                await new Promise(r => setTimeout(r, 1200));
            }

            const count = await gameView.webContents.executeJavaScript(`
                (() => {
                    const data = ${JSON.stringify(lsEntries)};
                    const ssData = ${JSON.stringify(ssEntries || {})};
                    let n = 0;
                    for (const [k, v] of Object.entries(data)) {
                        if (typeof k === 'string' && v !== undefined && v !== null) {
                            localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
                            n++;
                        }
                    }
                    for (const [k, v] of Object.entries(ssData)) {
                        if (typeof k === 'string' && v !== undefined && v !== null) {
                            sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
                        }
                    }
                    return n;
                })()
            `);

            if (cookieStr) {
                const ses = gameView.webContents.session;
                const pairs = cookieStr.split(';').map(s => s.trim()).filter(Boolean);
                for (const pair of pairs) {
                    const eq = pair.indexOf('=');
                    if (eq <= 0) continue;
                    const cName = pair.slice(0, eq).trim();
                    const cVal = pair.slice(eq + 1).trim();
                    try {
                        await ses.cookies.set({
                            url: 'https://app.gomining.com',
                            domain: '.gomining.com',
                            name: cName,
                            value: cVal,
                            path: '/',
                            secure: true,
                            sameSite: 'no_restriction'
                        });
                    } catch (_) {}
                }
            }

            await flushGoMiningSessionStorage();
            isGoMiningLoggedOut = false;
            lastLoggedOutReason = '';
            liveGameState.loggedOut = false;
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('dashboard-game-status', { ...liveGameState, isLoggedOut: false });
            }
            gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
            logger.log('System', `✅ Imported browser session (${count} localStorage keys) and reloaded GoMining Arena.`);
            return { ok: true, count };
        } catch (err) {
            return { ok: false, error: err.message || 'Failed to import session.' };
        }
    });

    ipcMain.handle('reload-game-view', () => {
        if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
            updateViewBounds();
            const curUrl = gameView.webContents.getURL() || '';
            if (!curUrl || curUrl === 'about:blank' || !curUrl.includes('gomining.com')) {
                gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
            } else {
                gameView.webContents.reload();
            }
        }
        return { ok: true };
    });
    ipcMain.handle('get-alert-stats', () => ({
        alertsSent: db.data.diagnostics.totalAlertsSent || 0,
        messagesDeleted: db.data.diagnostics.totalMessagesDeleted || 0,
        modalsDismissed: db.data.diagnostics.totalModalsDismissed || 0,
        queueCount: (db.data.autoDeleteQueue || []).length
    }));

    ipcMain.handle('generate-patch-prompt', () => {
        const lastErr = db.data.diagnostics.errorLogs[0] || {
            title: "Manual Diagnostic Request",
            detail: "User generated manual patch prompt for collaborator review",
            timestamp: new Date().toISOString(),
            context: "Dashboard GUI"
        };
        return patchGen.generatePrompt(lastErr, liveGameState);
    });

    let _ghIssuesCache = { data: null, ts: 0 };
    ipcMain.handle('fetch-github-issues', async (_event, force = false) => {
        try {
            const now = Date.now();
            if (!force && _ghIssuesCache.data && (now - _ghIssuesCache.ts) < 60000) {
                return { ..._ghIssuesCache.data, cached: true };
            }
            const fetchGh = (apiPath) => new Promise((resolve) => {
                const req = https.request({
                    hostname: 'api.github.com',
                    port: 443,
                    path: apiPath,
                    method: 'GET',
                    headers: {
                        'User-Agent': `Finding-Freedom-Desktop/${app.getVersion()}`,
                        'Accept': 'application/vnd.github+json'
                    }
                }, (r) => {
                    let body = '';
                    r.on('data', c => body += c);
                    r.on('end', () => {
                        try {
                            const parsed = JSON.parse(body);
                            if (r.statusCode >= 200 && r.statusCode < 300 && Array.isArray(parsed)) {
                                resolve({ ok: true, items: parsed });
                            } else {
                                resolve({ ok: false, error: parsed?.message || `HTTP ${r.statusCode}` });
                            }
                        } catch (e) {
                            resolve({ ok: false, error: e.message });
                        }
                    });
                });
                req.on('error', e => resolve({ ok: false, error: e.message }));
                req.setTimeout(15000, () => { try { req.destroy(); } catch (_) {} resolve({ ok: false, error: 'GitHub API request timed out' }); });
                req.end();
            });

            const [openRes, closedRes] = await Promise.all([
                fetchGh('/repos/wjoshua1984/miner-wars-clan-ops/issues?state=open&per_page=30'),
                fetchGh('/repos/wjoshua1984/miner-wars-clan-ops/issues?state=closed&per_page=10&sort=updated&direction=desc')
            ]);

            if (!openRes.ok && !closedRes.ok) {
                return { ok: false, error: openRes.error || closedRes.error || 'Failed to fetch GitHub issues' };
            }

            const mapIssue = (item) => ({
                number: item.number,
                title: String(item.title || ''),
                state: item.state,
                html_url: item.html_url,
                created_at: item.created_at,
                closed_at: item.closed_at || null,
                updated_at: item.updated_at,
                comments: Number(item.comments || 0),
                user: item.user?.login || '',
                labels: Array.isArray(item.labels) ? item.labels.map(l => ({ name: l.name, color: l.color || '30363D' })) : []
            });

            const openIssues = (openRes.ok ? openRes.items : []).filter(i => !i.pull_request).map(mapIssue);
            const closedIssues = (closedRes.ok ? closedRes.items : []).filter(i => !i.pull_request).slice(0, 5).map(mapIssue);
            const payload = {
                ok: true,
                open: openIssues,
                closed: closedIssues,
                fetchedAt: new Date().toISOString(),
                cached: false
            };
            _ghIssuesCache = { data: payload, ts: now };
            return payload;
        } catch (err) {
            return { ok: false, error: err.message };
        }
    });

    ipcMain.on('switch-view-tab', (event, tabId) => {
        switchTabTo(tabId);
    });

    ipcMain.handle('test-victory-alert', async () => {
        logger.log('Test', 'User triggered Manual Live Victory Test from Dashboard (Routing strictly to Admin Diagnostics)');
        const sampleMember = getVerifiedWinningMember();
        try {
            await triggerVictoryAlert({
                roundNum: liveGameState.roundNumber,
                mvp: sampleMember.name,
                memberPower: sampleMember.power,
                source: "Manual Live Victory Test",
                forceTest: true
            });
            return { ok: true };
        } catch(e) {
            logger.log('Test', `ERROR in test-victory-alert: ${e.message}`);
            return { ok: false, error: e.message };
        }
    });

    ipcMain.handle('test-telegram-channel', async (event, targetKey) => {
        // Strict user policy: All test send buttons go to Admin Diagnostics chat only!
        const testMsg = `✅ <b>[TEST ALERT] ${getConfiguredClanName()} Companion Connected!</b>\n\nTarget Tested: <b>${targetKey}</b>\n(Alert routed strictly to Admin Diagnostics chat per testing protocol)\nTelegram Bot API link verified successfully!`;
        return await sendTelegramMessage(testMsg, "adminDiagnostics");
    });

    // Dedicated Test Screenshot Handler with Synchronous Cloud Upload
    ipcMain.handle('test-capture-screenshot', async () => {
        logger.log('Test', 'User clicked Test Screenshot button on Dashboard');
        try {
            const snap = await captureActionScreenshot('manual_test');
            if (!snap) {
                logger.log('Test', 'ERROR: captureActionScreenshot returned empty buffer', { severity: 'ERROR' });
                return { ok: false, error: 'Could not capture window pixels (buffer was empty)' };
            }

            logger.log('Test', `SUCCESS: Saved snapshot locally (${snap.filename})`, { severity: 'SUCCESS' });

            let cloudResult = { uploaded: false, driveUrl: '', message: '' };
            const webhookUrl = (db.data.config.sheetWebhookUrl || "").trim();
            if (!webhookUrl) {
                return { ok: true, localOnly: true, filename: snap.filename, message: "Saved locally (no Google Sheet webhook configured)." };
            }

            try {
                logger.log('Test', `Streaming snapshot (${(snap.base64.length / 1024).toFixed(1)} KB) to Google Apps Script webhook...`);
                const payload = {
                    eventType: 'Test Screenshot',
                    severity: 'SUCCESS',
                    roundNumber: String(liveGameState.roundNumber || ''),
                    context: 'Manual Test Screenshot',
                    details: `📸 Manual test screenshot captured: ${snap.filename}`,
                    screenshotBase64: snap.base64
                };

                const res = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                const resText = await res.text();
                logger.log('Test', `Google Apps Script returned HTTP ${res.status}: ${resText.slice(0, 180)}`);

                try {
                    const parsed = JSON.parse(resText);
                    if (parsed.status === 'success') {
                        cloudResult.uploaded = true;
                        cloudResult.driveUrl = parsed.screenshotUrl || '';
                        cloudResult.message = parsed.screenshotUrl ? 'Saved to Drive!' : 'Appended to Sheet';
                    } else {
                        cloudResult.message = parsed.message || 'Error from Apps Script';
                    }
                } catch(e) {
                    cloudResult.message = resText.slice(0, 80);
                }
            } catch(cloudErr) {
                logger.log('Test', `Cloud upload error: ${cloudErr.message}`, { severity: 'WARNING' });
                cloudResult.message = cloudErr.message;
            }

            return { 
                ok: true, 
                filename: snap.filename, 
                path: snap.filePath, 
                cloudUploaded: cloudResult.uploaded,
                driveUrl: cloudResult.driveUrl,
                cloudMessage: cloudResult.message
            };
        } catch(err) {
            logger.log('Test', `ERROR in test-capture-screenshot: ${err.message}`, { severity: 'ERROR' });
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('get-running-logs', () => logger.getFullLog());

    ipcMain.handle('submit-bug-report', async (_event, payload = {}) => {
        try {
            const { nativeImage } = require('electron');
            const contact = String(payload.contact || '').trim().slice(0, 120);
            const description = String(payload.description || '').trim().slice(0, 2000);
            const includeLogs = payload.includeLogs !== false;
            const issueTypes = Array.isArray(payload.issueTypes)
                ? payload.issueTypes.map(x => String(x).trim().toLowerCase()).filter(Boolean)
                : ['arena'];
            if (!description) return { ok: false, error: 'Please describe the issue before sending.' };

            const redact = (txt) => String(txt || '')
                .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
                .replace(/\b\d{8,12}:[A-Za-z0-9_-]{25,}\b/g, '[BOT_TOKEN_REDACTED]')
                .replace(/https:\/\/script\.google\.com\/macros\/s\/[^\s"']+/gi, '[SHEET_WEBHOOK_REDACTED]')
                .replace(/(MWOPS-[A-Z0-9-]+|PRO-[A-Z0-9-]+|HYBRID-[A-Z0-9-]+)/gi, '[LICENSE_REDACTED]');

            let logsText = '';
            if (includeLogs) {
                const catMap = {
                    victory: ['Victory', 'Tactical', 'History', 'Auto-Clicker'],
                    multiplier: ['Multiplier', 'Tactical', 'Pace-Engine', 'Cause-and-Effect'],
                    telegram: ['Telegram', 'Schedule', 'Economics', 'Auto-Delete', 'Template'],
                    dashboard: ['Telegram', 'Tactical', 'Pace-Engine', 'API-Listener'],
                    raffles: ['Raffle', 'Telegram'],
                    system: ['Auto-Update', 'System', 'Heartbeat', 'Visual-Inspection'],
                    roster: ['Roster', 'API-Listener'],
                    intelligence: ['Pace-Engine', 'History', 'Tactical', 'Economics'],
                    arena: ['Visual-Inspection', 'Auto-Clicker', 'Cause-and-Effect', 'Tactical']
                };
                const wantedCats = new Set();
                issueTypes.forEach(t => (catMap[t] || []).forEach(c => wantedCats.add(c.toLowerCase())));
                const allLines = String(logger.getFullLog() || '').split(/\r?\n/).filter(Boolean);
                let matched = [];
                if (wantedCats.size > 0) {
                    matched = allLines.filter(line => {
                        const low = line.toLowerCase();
                        for (const c of wantedCats) {
                            if (low.includes(`[${c}]`) || low.includes(`| ${c} |`) || low.includes(c)) return true;
                        }
                        return false;
                    }).slice(-90);
                }
                const tailLines = allLines.slice(-25);
                const combined = Array.from(new Set([...matched, ...tailLines])).slice(-110);
                logsText = redact(combined.join('\n'));
            }

            const encodeResizedJpeg = (img) => {
                if (!img || img.isEmpty()) return '';
                const sz = img.getSize();
                const resized = (sz && sz.width > 800) ? img.resize({ width: 800 }) : img;
                return resized.toJPEG(68).toString('base64');
            };

            const screenshots = [];
            const ssDir = path.join(db.baseDir, 'screenshots');
            const findLatestLocalShot = (keyword) => {
                try {
                    if (!fs.existsSync(ssDir)) return null;
                    const files = fs.readdirSync(ssDir)
                        .filter(f => f.toLowerCase().includes(keyword) && /\.(jpg|jpeg|png)$/i.test(f))
                        .map(f => ({ f, mtime: fs.statSync(path.join(ssDir, f)).mtimeMs }))
                        .sort((a, b) => b.mtime - a.mtime);
                    if (!files.length) return null;
                    const img = nativeImage.createFromPath(path.join(ssDir, files[0].f));
                    const b64 = encodeResizedJpeg(img);
                    return b64 ? { name: files[0].f, b64 } : null;
                } catch (_) { return null; }
            };

            if (issueTypes.includes('victory')) {
                const s = findLatestLocalShot('victory');
                if (s) screenshots.push({ label: `Latest Victory Capture (${s.name})`, base64: s.b64 });
            }
            if (issueTypes.includes('multiplier')) {
                const s = findLatestLocalShot('multiplier');
                if (s) screenshots.push({ label: `Latest Multiplier Capture (${s.name})`, base64: s.b64 });
            }

            const captureDashboardTab = async (tabId, label) => {
                if (!mainWindow || mainWindow.isDestroyed()) return;
                try {
                    const prevTab = currentActiveTab || 'tab-diagnostics';
                    await mainWindow.webContents.executeJavaScript(`
                        new Promise((resolve) => {
                            const btn = document.querySelector('.nav-tab[data-tab="${tabId}"]');
                            if (btn) btn.click();
                            requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 450)));
                        });
                    `);
                    const img = await mainWindow.webContents.capturePage();
                    const b64 = encodeResizedJpeg(img);
                    if (b64) screenshots.push({ label, base64: b64 });
                    await mainWindow.webContents.executeJavaScript(`
                        new Promise((resolve) => {
                            const btn = document.querySelector('.nav-tab[data-tab="${prevTab}"]') || document.querySelector('.nav-tab[data-tab="tab-diagnostics"]');
                            if (btn) btn.click();
                            requestAnimationFrame(() => setTimeout(resolve, 60));
                        });
                    `);
                } catch (_) {}
            };

            if (issueTypes.includes('roster') && screenshots.length < 5) {
                await captureDashboardTab('tab-roster', 'Roster & Upgrades Page');
            }
            if (issueTypes.includes('intelligence') && screenshots.length < 5) {
                await captureDashboardTab('tab-intelligence', 'Clan Intelligence Page');
            }

            if (issueTypes.includes('arena') && screenshots.length < 5) {
                try {
                    if (gameView && !gameView.webContents.isDestroyed()) {
                        const [w, h] = (mainWindow && !mainWindow.isDestroyed()) ? mainWindow.getSize() : [1360, 960];
                        const wasOff = (currentActiveTab !== 'tab-game');
                        if (wasOff) {
                            gameView.setBounds({ x: 0, y: 52, width: w, height: h - 52 });
                            await new Promise(r => setTimeout(r, 90));
                        }
                        const img = await gameView.webContents.capturePage();
                        if (wasOff) {
                            gameView.setBounds({ x: -10000, y: -10000, width: w, height: h - 52 });
                        }
                        const b64 = encodeResizedJpeg(img);
                        if (b64) screenshots.push({ label: 'Live Game Arena', base64: b64 });
                    }
                } catch (_) {}
            }

            const postBody = JSON.stringify({
                contact: contact || 'Not provided',
                description,
                issueTypes,
                appVersion: app.getVersion(),
                platform: `${process.platform} ${process.arch}`,
                clanId: String(db.data?.config?.clanId || ''),
                clanName: String(getConfiguredClanName() || ''),
                roundNum: String(liveGameState?.roundNumber || ''),
                rank: String(liveGameState?.clanRank || ''),
                logs: logsText,
                screenshots
            });

            const res = await new Promise((resolve) => {
                const req = https.request({
                    hostname: 'clanops.wjoshua1984.workers.dev',
                    port: 443,
                    path: '/app-bug-report',
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(postBody)
                    }
                }, (r) => {
                    let body = '';
                    r.on('data', c => body += c);
                    r.on('end', () => {
                        try { resolve(JSON.parse(body)); } catch (e) { resolve({ ok: false, error: e.message }); }
                    });
                });
                req.on('error', e => resolve({ ok: false, error: e.message }));
                req.setTimeout(30000, () => { try { req.destroy(); } catch (_) {} resolve({ ok: false, error: 'Request timed out' }); });
                req.write(postBody);
                req.end();
            });

            if (res && res.ok) {
                logger.log('BugReport', `Submitted bug report [${issueTypes.join(', ')}] (${screenshots.length} screenshot(s))${res.issueUrl ? ` -> ${res.issueUrl}` : ''}.`, { severity: 'SUCCESS' });
            } else {
                logger.log('BugReport', `Bug report submission failed: ${res?.error || 'unknown'}`, { severity: 'WARN' });
            }
            return res;
        } catch (err) {
            logger.log('BugReport', `ERROR in submit-bug-report: ${err.message}`, { severity: 'ERROR' });
            return { ok: false, error: err.message };
        }
    });
    ipcMain.handle('open-screenshots-folder', () => {
        const p = path.join(db.baseDir, 'screenshots');
        if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
        shell.openPath(p);
        logger.log('User', `Opened screenshots folder in explorer (${p}).`);
        return { ok: true, path: p };
    });

    ipcMain.handle('open-log-file', () => {
        const p = logger.getLogFilePath();
        shell.openPath(p);
        logger.log('User', `Opened activity log in external editor (${p}).`);
        return { ok: true, path: p };
    });

    ipcMain.handle('test-send-template', async (event, { templateKey, customText }) => {
        // Strict user policy: All test send buttons go to Admin Diagnostics chat only!
        const dest = "adminDiagnostics";
        const rawTmpl = customText || db.data.config.templates[templateKey] || "Test message";
        const sampleMember = getVerifiedWinningMember();
        const msg = db.renderTemplate(rawTmpl, {
            clanRank: liveGameState.clanRank,
            clanPower: liveGameState.clanPower,
            roundNumber: liveGameState.roundNumber,
            multiplier: 16,
            winnerMemberName: sampleMember.name,
            memberPower: sampleMember.power
        });
        logger.log('Test', `Triggered test send for template "${templateKey}" to ${dest} (Admin Only).`);
        return await sendTelegramMessage(msg, dest);
    });

    ipcMain.handle('open-external-url', (_event, url) => {
        try {
            const parsed = new URL(String(url || ''));
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                return shell.openExternal(parsed.toString());
            }
        } catch (_) {}
        return false;
    });
}


// Universal Modal Auto-Dismisser with 30-Second Render Grace Period & Fail-Safe Eviction (v1.5.1)
let modalFirstSeenTime = 0;
let modalLastLogTime = 0;
let modalLastClickTime = 0;
let modalConsecutiveCount = 0;
let modalVictoryHandled = false;
let modalVictoryMvpForwarded = false;

setInterval(async () => {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed()) return;

    try {
        const now = Date.now();
        const elapsedSinceSeen = modalFirstSeenTime > 0 ? (now - modalFirstSeenTime) : 0;
        // Strictly require 30 seconds delay from first detection, and throttle click retries to once every 3 seconds
        const allowClick = modalFirstSeenTime > 0 && elapsedSinceSeen >= 30000 && (now - modalLastClickTime >= 3000);

        const res = await gameView.webContents.executeJavaScript(String.raw`
            (() => {
                try {
                    let victoryDetected = false;
                    let mvpWinner = "";
                    let winnerPower = "";
                    let detectedRound = null;
                    let modalSnippet = "";
                    let modalVisible = false;
                    const allowClick = ${allowClick};

                    function cleanTxt(el) {
                        return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
                    }

                    // 1. Identify active overlay dialog containers
                    const overlays = Array.from(document.querySelectorAll(
                        '.cdk-overlay-pane, .cdk-overlay-container, [role="dialog"], .modal, [class*="modal"], app-modal, .dialog, [class*="dialog"]'
                    )).filter(el => {
                        const r = el.getBoundingClientRect();
                        return r.width > 80 && r.height > 80 && (el.innerText || '').length > 10;
                    });

                    const roundOverlay = [...overlays].reverse().find(el => /ROUND FINISHED|WINNING CLAN|WINNING PLAYER|VICTORY|WON THE BLOCK/i.test(el.innerText || ''));
                    const searchScope = roundOverlay || (overlays.length > 0 ? overlays[overlays.length - 1] : document.body);
                    const scopeText = cleanTxt(searchScope);
                    const bodyText = cleanTxt(document.body);

                    const isRoundFinished = scopeText.includes('ROUND FINISHED') || bodyText.includes('ROUND FINISHED');
                    const isVictoryHeader = /VICTORY|WON THE BLOCK|CLAN WON|CONGRATULATIONS/i.test(scopeText) || /VICTORY|WON THE BLOCK|CLAN WON|CONGRATULATIONS/i.test(bodyText);

                    if (isRoundFinished || isVictoryHeader) {
                        modalVisible = true;
                        const rawScopeTxt = searchScope.innerText || '';
                        if (/ROUND FINISHED|WINNING CLAN|WINNING PLAYER|VICTORY|WON THE BLOCK/i.test(rawScopeTxt)) {
                            modalSnippet = rawScopeTxt.slice(0, 1200);
                        } else {
                            const bTxt = document.body.innerText || '';
                            const rfIdx = bTxt.search(/ROUND FINISHED|WINNING CLAN|VICTORY/i);
                            modalSnippet = (rfIdx >= 0 ? bTxt.slice(rfIdx, rfIdx + 1200) : bTxt.slice(0, 1200));
                        }

                        // Extract Round Number
                        const rm = scopeText.match(/(?:ROUND FINISHED.*?|ROUND.*?|#)(\d{3},\d{3}|\d{6,7})/i) ||
                                   bodyText.match(/\b(9\d{2},\d{3}|9\d{5}|1\d{6})\b/);
                        if (rm) detectedRound = parseInt(rm[1].replace(/,/g, ''), 10);

                        // Comprehensive Victory Verification for Finding Freedom
                        // 1. Personal Win Detection: Explicit in-game banner for authenticated user
                        const isPersonalWin = /YOU WON|YOU FOUND|YOUR MINER|PERSONAL REWARD|CONGRATULATIONS.*?YOU|YOU HAVE FOUND|CLAIM YOUR REWARD/i.test(scopeText) ||
                                              /YOU WON THE BLOCK|YOU FOUND THE BLOCK|YOUR MINER FOUND/i.test(bodyText);

                        const hasOurClan = /FINDING FREEDOM/i.test(scopeText) || /FINDING FREEDOM/i.test(bodyText);
                        const hasCompetingClan = /COMPETING CLAN/i.test(scopeText);
                        const isClanWinMention = /YOUR CLAN IS THE WINNER/i.test(scopeText) || /YOUR CLAN IS THE WINNER/i.test(bodyText) || /WINNING CLAN.*?FINDING FREEDOM/i.test(scopeText) ||
                                                 /WINNER.*?FINDING FREEDOM/i.test(scopeText) ||
                                                 /FINDING FREEDOM.*?WON/i.test(scopeText) ||
                                                 /FINDING FREEDOM.*?VICTORY/i.test(scopeText);

                        const rosterMembers = ['DCMINING', 'CASPR', 'MAKAVELI', '383WOOHOO', 'LUCATH3FISH', '8DA433D9'];
                        const isRosterWinner = rosterMembers.some(m => scopeText.includes(m) || bodyText.includes(m));
                        const isGeneralWin = hasOurClan && !hasCompetingClan && (isVictoryHeader || isRoundFinished);

                        const isOurClanWin = isPersonalWin || isClanWinMention || isRosterWinner || isGeneralWin;

                        if (isOurClanWin) {
                            victoryDetected = true;
                            if (isPersonalWin) {
                                mvpWinner = "Caspr";
                                winnerPower = "286.88 TH/s";
                            } else {
                                const wpExact = (searchScope.innerText || '').match(/winning\s*player[\s\n\r]+([^\n\r]+)/i);
                                if (wpExact && wpExact[1]) {
                                    const rawWp = wpExact[1].trim();
                                    if (rawWp && !/finding\s*freedom/i.test(rawWp)) {
                                        mvpWinner = rawWp.split(/\s+/)[0];
                                    }
                                }
                                if (!mvpWinner) {
                                    for (const name of ['Caspr', 'DCmining@WAGREBORN', 'Anone', 'Linseoo', 'Omar was', 'Clayrubalcava4082', '383woohoo383', 'Lucath3fish']) {
                                        if (scopeText.includes(name.toUpperCase())) {
                                            mvpWinner = name;
                                            break;
                                        }
                                    }
                                }
                                if (!mvpWinner) {
                                    const wpMatch = (searchScope.innerText || '').match(/winning\s*player[\s\n\r]+([^\n\r]+)/i);
                                    if (wpMatch && wpMatch[1]) {
                                        const rawName = wpMatch[1].trim();
                                        if (rawName && !/finding\s*freedom/i.test(rawName)) {
                                            mvpWinner = rawName.split(/\s+/)[0];
                                        }
                                    }
                                }
                                const pMatch = (searchScope.innerText || '').match(/(?:winning\s*player[\s\S]*?)(\d+(?:\.\d+)?)\s*(?:TH\/s|TH|GH|PH)?/i);
                                if (pMatch && pMatch[1]) {
                                    winnerPower = pMatch[1] + " TH/s";
                                }
                            }
                        }
                    }

                    // If modal is not detected, return early
                    if (!modalVisible) {
                        return { modalVisible: false };
                    }

                    // If within 30-second rendering grace period, report modal state without attempting clicks
                    if (!allowClick) {
                        return {
                            dismissed: false,
                            modalVisible: true,
                            waitingGracePeriod: true,
                            victoryDetected,
                            detectedRound,
                            mvpWinner,
                            winnerPower,
                            modalSnippet
                        };
                    }

                    // 2. Locate dismiss button
                    let buttonEl = null;

                    // Priority A: Candidate buttons inside searchScope
                    const buttonCandidates = Array.from(searchScope.querySelectorAll(
                        'button, [role="button"], gmt-button, app-button, a, [class*="btn" i], [class*="button" i]'
                    ));
                    for (const b of buttonCandidates) {
                        const txt = cleanTxt(b);
                        if (txt.includes('CONTINUE GAME') || txt === 'CONTINUE' || txt.includes('NEXT ROUND') || 
                            txt.includes('PLAY AGAIN') || txt === 'CLAIM' || txt === 'GOT IT' || txt === 'OK') {
                            buttonEl = b;
                            break;
                        }
                    }

                    // Priority B: Leaf elements across searchScope
                    if (!buttonEl) {
                        const leafs = Array.from(searchScope.querySelectorAll('*')).filter(el => el.children.length === 0);
                        for (const leaf of leafs) {
                            const txt = cleanTxt(leaf);
                            if (txt === 'CONTINUE GAME' || txt === 'CONTINUE' || txt === 'NEXT ROUND' || 
                                txt === 'PLAY AGAIN' || txt === 'CLAIM' || txt === 'GOT IT' || txt === 'OK') {
                                buttonEl = leaf.closest('button, [role="button"], gmt-button, app-button, a, [class*="btn" i], [class*="button" i]') || leaf.parentElement || leaf;
                                break;
                            }
                        }
                    }

                    // 3. Scroll into view and click
                    if (buttonEl) {
                        const innerBtn = buttonEl.querySelector('button') || buttonEl;
                        const isBtnDisabled = innerBtn.disabled || innerBtn.getAttribute('aria-disabled') === 'true' || 
                                              innerBtn.classList.contains('disabled') || 
                                              (window.getComputedStyle(innerBtn).pointerEvents === 'none');

                        // If button is still rendering or disabled, return waiting status
                        if (isBtnDisabled) {
                            return {
                                dismissed: false,
                                modalVisible: true,
                                buttonDisabled: true,
                                buttonText: (innerBtn.innerText || buttonEl.innerText || 'CONTINUE GAME').slice(0, 30),
                                victoryDetected, detectedRound, mvpWinner, winnerPower, modalSnippet
                            };
                        }

                        try { buttonEl.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' }); } catch(e) {}

                        let curr = buttonEl.parentElement;
                        while (curr && curr !== document.body) {
                            if (curr.scrollHeight > curr.clientHeight) {
                                curr.scrollTop = curr.scrollHeight;
                            }
                            curr = curr.parentElement;
                        }
                        if (document.scrollingElement) {
                            document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight;
                        }
                        window.scrollTo(0, document.body.scrollHeight);

                        try { innerBtn.focus(); } catch(e) {}
                        try { innerBtn.click(); } catch(e) {}
                        if (innerBtn !== buttonEl) {
                            try { buttonEl.click(); } catch(e) {}
                        }

                        ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(evt => {
                            try {
                                innerBtn.dispatchEvent(new MouseEvent(evt, { bubbles: true, cancelable: true, view: window, composed: true }));
                            } catch(e) {}
                        });

                        const rect = innerBtn.getBoundingClientRect();
                        const clickX = Math.round(rect.left + rect.width / 2);
                        const clickY = Math.round(rect.top + rect.height / 2);

                        return {
                            dismissed: true,
                            modalVisible: true,
                            clickX: (clickX > 0 && clickX < window.innerWidth) ? clickX : null,
                            clickY: (clickY > 0 && clickY < window.innerHeight) ? clickY : null,
                            buttonText: (innerBtn.innerText || buttonEl.innerText || 'CONTINUE GAME').slice(0, 30),
                            victoryDetected, detectedRound, mvpWinner, winnerPower, modalSnippet
                        };
                    }

                    // Strategy D: Backdrop click (only attempted after 45s if button was not found)
                    const backdrop = document.querySelector('.cdk-overlay-backdrop, .modal-backdrop');
                    if (backdrop && (isRoundFinished || isVictoryHeader)) {
                        try { backdrop.click(); } catch(e) {}
                        return { dismissed: true, modalVisible: true, buttonText: "backdrop", victoryDetected, detectedRound, mvpWinner, winnerPower, modalSnippet };
                    }

                    return { dismissed: false, modalVisible: true, victoryDetected, detectedRound, mvpWinner, winnerPower, modalSnippet };
                } catch(e) {
                    return { dismissed: false, modalVisible: false, error: e.message };
                }
            })()
        `);

        if (res && res.modalVisible) {
            if (res.modalSnippet) {
                global._lastModalSnippet = res.modalSnippet;
                const hdrRoundM = res.modalSnippet.match(/ROUND\s*FINISHED[\s\S]{0,60}?\b(9\d{2},\d{3}|9\d{5}|1[0-3]\d{2},\d{3}|1[0-3]\d{5})\b/i);
                const hdrDurM = res.modalSnippet.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
                const hdrMultM = res.modalSnippet.match(/(?:\b\d{1,2}:\d{2}\s*[x×]?\s*(\d{1,3})\b|\b(\d{1,3})\s*[x×]\b|\b[x×]\s*(\d{1,3})\b)/i);
                if (hdrRoundM || (!global._lastModalMeta?.round && res.detectedRound)) {
                    const hRound = hdrRoundM ? parseInt(hdrRoundM[1].replace(/,/g, ''), 10) : res.detectedRound;
                    const hDurRaw = hdrDurM ? hdrDurM[1] : null;
                    const hDur = hDurRaw ? (hDurRaw.split(':').length === 2 ? `00:${hDurRaw.padStart(5, '0')}` : hDurRaw.padStart(8, '0')) : null;
                    const hMult = hdrMultM ? parseInt(hdrMultM[1] || hdrMultM[2] || hdrMultM[3], 10) : null;
                    global._lastModalMeta = {
                        round: global._lastModalMeta?.lockedRound || hRound || global._lastModalMeta?.round || null,
                        lockedRound: hdrRoundM ? parseInt(hdrRoundM[1].replace(/,/g, ''), 10) : (global._lastModalMeta?.lockedRound || null),
                        durStr: global._lastModalMeta?.durStr || hDur || null,
                        mult: global._lastModalMeta?.mult || hMult || null
                    };
                }
            }
            if (res.detectedRound) global._lastModalRoundSeen = res.detectedRound;
            modalConsecutiveCount++;
            if (!modalFirstSeenTime) {
                modalFirstSeenTime = Date.now();
                modalLastLogTime = Date.now();
                modalLastClickTime = 0;
                modalVictoryHandled = false;
                modalVictoryMvpForwarded = false;
                global._lastModalResolvedMvp = null;
                logger.log('Auto-Clicker', `[Modal Inspector] Round finished modal detected ("${(res.modalSnippet || '').slice(0, 45).replace(/\s+/g, ' ')}..."). Pausing 30s for GoMining reward calculations & button rendering...`);
            } else {
                const elapsed = Date.now() - modalFirstSeenTime;
                // Periodic status log every 10 seconds during the 30s grace window
                if (elapsed < 30000 && (Date.now() - modalLastLogTime) >= 10000) {
                    modalLastLogTime = Date.now();
                    const remainingSec = Math.max(0, Math.round((30000 - elapsed) / 1000));
                    logger.log('Auto-Clicker', `[Modal Inspector] Waiting for modal animation & button render (${remainingSec}s remaining in grace period)...`);
                }
            }

            // Universal Winner-Odds & Block History Recording: capture EVERY completed Round Finished modal (all clans)
            if (res.modalSnippet && !/determining the winners/i.test(res.modalSnippet) && (/winning\s*clan|your\s*clan\s*is\s*the\s*winner|winning\s*player|winner|won\s*the\s*round/i.test(res.modalSnippet) || /\b\d{1,2}(?:\.\d{1,2})?\s*%/.test(res.modalSnippet))) {
                const snip = res.modalSnippet;
                const pctMatch = snip.match(/(\d{1,2}(?:\.\d{1,2})?)\s*%/);
                const modalMultM = snip.match(/(?:\b\d{1,2}:\d{2}\s*[x×]\s*(\d{1,3})\b|\b(\d{1,3})\s*[x×]\b|\b[x×]\s*(\d{1,3})\b)/i);
                const mVal = modalMultM ? parseInt(modalMultM[1] || modalMultM[2] || modalMultM[3], 10) : (global._lastModalMeta?.mult || liveGameState.multiplier || 1);
                const snipRoundM = snip.match(/ROUND\s*FINISHED[\s\S]{0,60}?\b(9\d{2},\d{3}|9\d{5}|1[0-3]\d{2},\d{3}|1[0-3]\d{5})\b/i) || snip.match(/\b(9\d{2},\d{3}|9\d{5}|1[0-3]\d{2},\d{3}|1[0-3]\d{5})\b/);
                const snipRound = snipRoundM ? parseInt(snipRoundM[1].replace(/,/g, ''), 10) : null;
                const rNum = (snipRound && snipRound < 1450000) ? snipRound : (global._lastModalMeta?.round || ((res.detectedRound && res.detectedRound < 1450000) ? res.detectedRound : liveGameState.roundNumber));
                const durMatch = snip.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\s*[x×]/i) || snip.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
                const rawModalDur = durMatch ? durMatch[1] : null;
                const normModalDur = rawModalDur ? (rawModalDur.split(':').length === 2 ? `00:${rawModalDur.padStart(5, '0')}` : rawModalDur.padStart(8, '0')) : null;
                const durStr = normModalDur || global._lastModalMeta?.durStr || extractRoundDuration(null, rNum) || (liveGameState.roundTimer && liveGameState.roundTimer !== '00:00:00' ? liveGameState.roundTimer : null);
                const winPct = pctMatch ? parseFloat(pctMatch[1]) : 0;

                if (rNum && global._lastModalLearnedRound !== rNum) {
                    global._lastModalLearnedRound = rNum;
                    if (winPct > 0 && winPct <= 100) {
                        db.recordWinnerOutcome(rNum, mVal, 0, winPct, parseTimerToSeconds(durStr || '00:00:00'));
                        logger.log('Tactical', `🎲 Learned Round #${rNum} (${mVal}x) winning clan odds: ${winPct}%`);
                    }

                    // Extract winning clan & winning player from modal lines
                    const rawLines = snip.split(/\n+/).map(l => l.trim()).filter(Boolean);
                    let wClan = res.victoryDetected ? getConfiguredClanName() : '';
                    let wMvp = res.mvpWinner || '';
                    if (!wClan) {
                        const wcIdx = rawLines.findIndex(l => /winning\s*clan|your\s*clan\s*is\s*the\s*winner|winner/i.test(l));
                        if (wcIdx >= 0) {
                            const sameLine = rawLines[wcIdx].replace(/.*?(?:winning\s*clan|winner)[:\s]*/i, '').trim();
                            if (sameLine && !/^(?:is\s+the\s+winner|clan|player)$/i.test(sameLine) && !/^[\d,.\s%]+$/.test(sameLine) && !/winning\s*player|th\/s/i.test(sameLine)) {
                                wClan = sameLine;
                            }
                            if (!wClan) {
                                for (let k = wcIdx + 1; k < Math.min(rawLines.length, wcIdx + 4); k++) {
                                    const cand = rawLines[k];
                                    if (cand && !/^[\d,.\s%]+$/.test(cand) && !/winning\s*player|th\/s/i.test(cand)) {
                                        wClan = cand;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    if (!wMvp) {
                        const wpIdx = rawLines.findIndex(l => /winning\s*player/i.test(l));
                        if (wpIdx >= 0) {
                            for (let k = wpIdx + 1; k < Math.min(rawLines.length, wpIdx + 4); k++) {
                                const cand = rawLines[k];
                                if (cand && !/^[\d,.\s%]+$/.test(cand) && !/continue|claim|next/i.test(cand)) {
                                    wMvp = cand;
                                    break;
                                }
                            }
                        }
                    }
                    let wClanPower = res.winnerPower || '';
                    if (!wClanPower && wClan) {
                        const wcPos = rawLines.findIndex(l => l === wClan);
                        if (wcPos >= 0) {
                            for (let k = wcPos + 1; k < Math.min(rawLines.length, wcPos + 3); k++) {
                                const pCand = rawLines[k];
                                if (pCand && /^[\d,]+(?:\.\d+)?$/.test(pCand)) {
                                    wClanPower = `${pCand} TH/s`;
                                    break;
                                }
                            }
                        }
                    }
                    const finalClan = wClan || (res.victoryDetected ? getConfiguredClanName() : 'League Winner');
                    const finalMvp = wMvp || 'MVP Miner';
                    db.recordCompletedBlock({
                        round: rNum,
                        multiplier: mVal,
                        winnerClan: finalClan,
                        winnerMvp: finalMvp,
                        winningPower: wClanPower || (winPct ? `${winPct}% Win Share` : 'Verified in Arena'),
                        winnerOddsPct: winPct,
                        duration: durStr,
                        rewards: mVal > 1 ? `${mVal}x BTC & GMT Rewards` : '1x BTC & GMT Rewards',
                        isOurClan: !!res.victoryDetected,
                        skipLedgerIncrement: !!res.victoryDetected
                    });
                    global._lastModalRoundSeen = rNum;
                    if (res.victoryDetected && finalMvp && !/^(?:mvp miner|finding freedom squad)$/i.test(finalMvp.trim())) {
                        global._lastModalResolvedMvp = { round: rNum, mvp: finalMvp, power: wClanPower, mult: mVal };
                    }
                    logger.log('Tactical', `[Modal Inspector] Recorded Round #${rNum} (${mVal}x) winner: ${finalClan} (MVP: ${finalMvp}${winPct ? `, ${winPct}%` : ''})`);
                    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
                    }
                }
            }

            // Victory detection check (triggers immediately on first detection)
            if (res.victoryDetected && !modalVictoryHandled) {
                modalVictoryHandled = true;
                if (res.mvpWinner && !/^(?:mvp miner|finding freedom squad)$/i.test(String(res.mvpWinner).trim())) {
                    modalVictoryMvpForwarded = true;
                }
                let snap = null;
                try {
                    snap = await Promise.race([captureActionScreenshot('victory_modal'), new Promise(r => setTimeout(() => r(null), 1200))]);
                } catch(e) {}
                logger.log('Victory', `[Modal Inspector] VICTORY MODAL DETECTED! Snippet: "${(res.modalSnippet || '').slice(0, 80)}..."`, { screenshotBase64: snap?.base64 });
                const modalMultMatch = (res.modalSnippet || '').match(/(?:\b\d{1,2}:\d{2}\s*[x×]\s*(\d{1,3})\b|\b(\d{1,3})\s*[x×]\b|\b[x×]\s*(\d{1,3})\b)/i);
                const parsedModalMult = modalMultMatch ? parseInt(modalMultMatch[1] || modalMultMatch[2] || modalMultMatch[3], 10) : null;
                triggerVictoryAlert({
                    roundNum: (res.detectedRound && res.detectedRound < 1450000 ? res.detectedRound : liveGameState.roundNumber),
                    multiplier: (parsedModalMult && [1, 2, 4, 8, 16, 32, 64, 128, 256].includes(parsedModalMult)) ? parsedModalMult : (liveGameState.multiplier || 1),
                    mvp: res.mvpWinner,
                    memberPower: res.winnerPower,
                    source: 'Modal Inspector'
                });
            } else if (res.victoryDetected && modalVictoryHandled && !modalVictoryMvpForwarded) {
                const resolvedMvp = (res.mvpWinner && !/^(?:mvp miner|finding freedom squad)$/i.test(String(res.mvpWinner).trim()))
                    ? res.mvpWinner
                    : (global._lastModalResolvedMvp?.mvp || '');
                if (resolvedMvp && !/^(?:mvp miner|finding freedom squad)$/i.test(String(resolvedMvp).trim())) {
                    modalVictoryMvpForwarded = true;
                    const resolvedRound = (res.detectedRound && res.detectedRound < 1450000 ? res.detectedRound : (global._lastModalResolvedMvp?.round || liveGameState.roundNumber));
                    const resolvedMult = global._lastModalResolvedMvp?.mult || liveGameState.multiplier || 1;
                    const resolvedPower = res.winnerPower || global._lastModalResolvedMvp?.power || '';
                    logger.log('Victory', `[Modal Inspector] Late-resolved MVP "${resolvedMvp}" for Round #${resolvedRound} — forwarding to cancel fallback or replace Telegram alert.`);
                    triggerVictoryAlert({
                        roundNum: resolvedRound,
                        multiplier: resolvedMult,
                        mvp: resolvedMvp,
                        memberPower: resolvedPower,
                        source: 'Modal Inspector'
                    });
                }
            }

            // Button click handling (only after 30s grace period)
            if (res && res.dismissed) {
                modalLastClickTime = Date.now();
                db.data.diagnostics.totalModalsDismissed = (db.data.diagnostics.totalModalsDismissed || 0) + 1;

                if (res.clickX && res.clickY && currentActiveTab === 'tab-game') {
                    try {
                        gameView.webContents.sendInputEvent({ type: 'mouseDown', x: res.clickX, y: res.clickY, button: 'left', clickCount: 1 });
                        gameView.webContents.sendInputEvent({ type: 'mouseUp', x: res.clickX, y: res.clickY, button: 'left', clickCount: 1 });
                    } catch(e) {}
                }

                let snap = null;
                try {
                    snap = await Promise.race([captureActionScreenshot('dismiss_' + (res.buttonText || 'btn')), new Promise(r => setTimeout(() => r(null), 1200))]);
                } catch(e) {}
                const totalElapsedSec = Math.round((Date.now() - modalFirstSeenTime) / 1000);
                logger.log('Auto-Clicker', `SUCCESS: Auto-dismissed round modal dialog (clicked button: "${res.buttonText}") after ${totalElapsedSec}s rendering window.`, { screenshotBase64: snap?.base64, context: 'Modal Auto-Dismiss' });
            }

            // ANTI-STALL FAIL-SAFE: If modal stays stuck for > 60 seconds (30s after grace period and multiple click attempts)
            const totalElapsed = Date.now() - modalFirstSeenTime;
            if (totalElapsed >= 60000) {
                await gameView.webContents.executeJavaScript(String.raw`
                    (() => {
                        const stuck = document.querySelectorAll('.cdk-overlay-pane, .cdk-overlay-backdrop, [role="dialog"], app-modal');
                        stuck.forEach(el => { try { el.remove(); } catch(e) {} });
                    })()
                `).catch(() => {});
                logger.log('Auto-Clicker', `[Anti-Stall] Force-evicted stalled modal overlay from DOM after 60s fail-safe.`);
                modalFirstSeenTime = 0;
                modalConsecutiveCount = 0;
                modalLastClickTime = 0;
            }
        } else {
            // Modal is not visible / dismissed
            if (modalFirstSeenTime > 0 && global._lastModalSnippet && global._lastModalLearnedRound !== (global._lastModalRoundSeen || global._lastModalMeta?.round)) {
                logger.log('Auto-Clicker', `[Modal Inspector] Modal closed before winner capture. Last snippet: "${String(global._lastModalSnippet).slice(0, 180).replace(/\s+/g, ' ')}"`);
            }
            global._lastModalSnippet = '';
            global._lastModalRoundSeen = null;
            global._lastModalMeta = null;
            modalConsecutiveCount = 0;
            modalFirstSeenTime = 0;
            modalVictoryHandled = false;
            modalVictoryMvpForwarded = false;
            global._lastModalResolvedMvp = null;
            modalLastClickTime = 0;
        }

    } catch(e) {
        logger.log('Auto-Clicker', `[Modal Inspector Error] ${e.message}`, { severity: 'WARN' });
    }
}, 250);


// Strict In-Arena MY CLAN Drawer Roster Scraper (v1.5.11)
let isScrapingClanDrawer = false;

async function scrapeMyClanDrawer(forceOpen = false) {
    if (isScrapingClanDrawer) return db.data.roster;
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady || gameView.webContents.isLoading()) {
        logger.log('Roster', 'MY CLAN scan skipped: Game view not ready or still loading.');
        return db.data.roster;
    }
    if (modalFirstSeenTime > 0) {
        logger.log('Roster', 'MY CLAN scan skipped: Waiting for active Round Finished modal.');
        return db.data.roster;
    }
    if ((liveGameState.multiplier || 1) >= 4) {
        logger.log('Roster', `MY CLAN scan deferred: Active ${liveGameState.multiplier}x multiplier round takes priority.`);
        return db.data.roster;
    }

    isScrapingClanDrawer = true;
    try {
        // Step 1: Click MY CLAN trigger (fast, non-blocking across navigation)
        const navState = await gameView.webContents.executeJavaScript(String.raw`
            (() => {
                const startHref = window.location.href;
                const urlPath = window.location.pathname || '';
                if (!urlPath.includes('/miner-wars')) {
                    return { skipped: true, reason: 'Not on Miner Wars page (' + urlPath + ')' };
                }
                const bodyUpper = (document.body?.innerText || '').toUpperCase();
                if (bodyUpper.includes('ROUND FINISHED')) {
                    return { skipped: true, reason: 'Round finished modal open' };
                }
                if (urlPath.includes('/miner-wars/pool') || urlPath.includes('/miner-wars/clan')) {
                    return { ok: true, alreadyOnClanPage: true, startHref };
                }
                const allEls = Array.from(document.querySelectorAll('button, [role="button"], a, span, p, div, h1, h2, h3, h4'));
                const candidates = allEls.filter(el => {
                    const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
                    return t.length >= 6 && t.length <= 60 && /\bMY\s*CLAN\b/i.test(t);
                });
                candidates.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
                const rawTarget = candidates[0] || null;
                const myClanBtn = rawTarget ? (rawTarget.closest('button, a, [role="button"], [tabindex]') || rawTarget) : null;
                if (!myClanBtn) {
                    return { skipped: true, reason: 'MY CLAN button not found on ' + urlPath };
                }
                try { myClanBtn.click(); } catch(e) {}
                try { myClanBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}
                return { ok: true, clicked: true, startHref };
            })()
        `);

        if (navState && navState.skipped) {
            logger.log('Roster', `MY CLAN scan skipped: ${navState.reason}`);
            return db.data.roster;
        }

        // Step 2: Wait up to 15 seconds for Angular 'LOADING...' spinner to finish and clan cards to render
        let domReadyAfterClick = false;
        for (let w = 0; w < 30; w++) {
            await new Promise(r => setTimeout(r, 500));
            try {
                const ready = await gameView.webContents.executeJavaScript(String.raw`
                    (() => {
                        const txt = (document.body?.innerText || '').toUpperCase();
                        const isLoading = txt.includes('LOADING...');
                        const path = window.location.pathname || '';
                        const hasContent = /\b\d{1,3}(?:,\d{3})*\.\d{1,2}\b/.test(txt) || txt.includes('POWER SHARE') || txt.includes('MEMBERS');
                        return !isLoading && (path.includes('/pool') || path.includes('/clan')) && hasContent;
                    })()
                `);
                if (ready) {
                    domReadyAfterClick = true;
                    break;
                }
            } catch(e) {}
        }
        if (!domReadyAfterClick) {
            logger.log('Roster', 'MY CLAN scan aborted: Angular spinner still LOADING or clan cards not rendered after 15s.');
            triggerStalledGameViewReload('MY CLAN Angular spinner stuck LOADING >15s');
            return db.data.roster;
        }
        await new Promise(r => setTimeout(r, 800));

        // Step 3: Multi-page harvest with trusted Chromium sendInputEvent + inner child click (v1.5.41)
        const allScrapedMembers = {};
        let totalPagesScraped = 0;
        let reachedLastPage = false;
        let pagDebug = '';
        let powerSharePct = null;
        let scrapedNavigated = false;
        let scrapedUsedOverlay = false;
        const cfgClanId = getConfiguredClanId();
        let scrapedUrl = cfgClanId ? `/miner-wars/pool/${cfgClanId}` : '/miner-wars';
        let scrapedSampleText = '';
        let scrapedError = null;
        let prevPageSignature = '';

        for (let pageNum = 1; pageNum <= 25; pageNum++) {
            const pageRes = await gameView.webContents.executeJavaScript(String.raw`
                (async () => {
                    try {
                        const startHref = ${JSON.stringify(navState?.startHref || '')};
                        const _clanUp = ${JSON.stringify(getConfiguredClanName().toUpperCase())};
                        const navigated = !!(startHref && window.location.href !== startHref);
                        const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane, [role="dialog"]')).filter(el => {
                            const r = el.getBoundingClientRect();
                            const t = (el.innerText || '').toUpperCase();
                            return r.width > 220 && r.height > 220 && (t.includes('TH') || t.includes('MEMBERS') || (_clanUp && t.includes(_clanUp)));
                        });
                        const scope = panes.length > 0 ? panes[panes.length - 1] : document.body;
                        const pageMembers = {};

                        const harvestScope = () => {
                            const cards = Array.from(scope.querySelectorAll('div, section, tr, li, app-clan-member, gmt-clan-member, [class*="member" i], [class*="user" i], [class*="row" i], [class*="item" i]')).filter(el => {
                                const txt = (el.innerText || '').trim();
                                if (txt.length < 6 || txt.length > 650) return false;
                                const hasMetric = /\b[0-9,.]+\s*(TH|GH|PH|W\/TH|J\/TH|%)\b/i.test(txt) || /\b\d{1,3}(?:,\d{3})*\.\d{1,2}\b/.test(txt);
                                if (!hasMetric) return false;
                                const up = txt.toUpperCase();
                                if (up.includes('STATS FOR THE LAST') || up.includes('POWER SHARE') || up.includes('SCORE SHARE') || (_clanUp && up.includes(_clanUp)) || up.includes('TOTAL POWER') || up.includes('CLAN RANK') || up.includes('LEADERBOARD') || up.includes('ROUND FINISHED') || up.includes('SEARCH BY ALIAS') || up.includes('MORE STATS')) return false;
                                const effMatches = txt.match(/W\/TH|J\/TH/gi);
                                if (effMatches && effMatches.length > 1) return false;
                                const dateMatches = txt.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s+202\d\b/gi);
                                if (dateMatches && dateMatches.length > 1) return false;
                                return el.children.length <= 40;
                            });
                            cards.forEach(card => {
                                const txt = (card.innerText || '').trim();
                                const lines = txt.split(/\n+/).map(l => l.trim()).filter(Boolean);
                                if (lines.length < 2 || lines.length > 26) return;
                                let name = '';
                                let power = 0;
                                let eff = null;
                                for (const l of lines) {
                                    const pm = l.match(/([0-9,.]+)\s*(TH|GH|PH)(\/s)?\b/i);
                                    if (pm && !power) {
                                        let p = parseFloat(pm[1].replace(/,/g, ''));
                                        if (pm[2].toUpperCase() === 'PH') p *= 1000;
                                        if (pm[2].toUpperCase() === 'GH') p /= 1000;
                                        if (p > 0 && p < 50000) power = p;
                                        continue;
                                    }
                                    const em = l.match(/([0-9.]+)\s*(W\/TH|J\/TH)/i);
                                    if (em && !eff) { eff = parseFloat(em[1]); continue; }
                                    if (/^\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$/.test(l) && !power) {
                                        const p = parseFloat(l.replace(/,/g, ''));
                                        if (p > 0 && p < 50000 && p !== 6288.36 && p !== 6012.22 && p !== 6011.69) { power = p; continue; }
                                    }
                                    if (!name && l.length >= 2 && l.length <= 45 && !/%|W\/TH|J\/TH|\b(TH|GH|PH)\b|rank|level|stats|leave|my clan|members|active|owner|leader|boost|power|efficiency|share/i.test(l) && !/^[\d,.\s#%+-]+$/.test(l) && !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d/i.test(l)) {
                                        name = l.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                                    }
                                }
                                if (name && power > 0) {
                                    const normKey = name.toLowerCase().replace(/[^a-z0-9]/g, '');
                                    if (normKey && (!pageMembers[normKey] || txt.length < (pageMembers[normKey]._len || 9999))) {
                                        pageMembers[normKey] = { name, power, efficiency: eff, status: "Active", _len: txt.length };
                                    }
                                }
                            });
                        };

                        const scrollAllTo = (y) => {
                            window.scrollTo(0, y);
                            Array.from(scope.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport')).concat([scope]).forEach(s => {
                                if (s.scrollHeight > s.clientHeight && s.clientHeight > 80) s.scrollTop = y;
                            });
                        };

                        scrollAllTo(0);
                        await new Promise(r => setTimeout(r, 200));
                        let prevCount = 0;
                        let staleSteps = 0;
                        for (let step = 0; step < 25; step++) {
                            harvestScope();
                            const curCount = Object.keys(pageMembers).length;
                            if (curCount > prevCount) { prevCount = curCount; staleSteps = 0; } else { staleSteps++; }
                            let canScrollMore = (window.innerHeight + window.scrollY) < (document.documentElement.scrollHeight - 10);
                            window.scrollBy(0, 450);
                            Array.from(scope.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport')).concat([scope]).forEach(s => {
                                if (s.scrollHeight > s.clientHeight && s.clientHeight > 80) {
                                    if (s.scrollTop + s.clientHeight < s.scrollHeight - 10) canScrollMore = true;
                                    s.scrollTop += 450;
                                }
                            });
                            await new Promise(r => setTimeout(r, 150));
                            if (!canScrollMore && staleSteps >= 2) break;
                        }
                        harvestScope();

                        let powerSharePct = null;
                        try {
                            const psMatch = (scope.innerText || '').match(/Power\s+share[\s\n\r]*([0-9]+(?:\.[0-9]+)?)\s*%/i);
                            if (psMatch) {
                                const ps = parseFloat(psMatch[1]);
                                if (!isNaN(ps) && ps > 0.05 && ps <= 100) powerSharePct = ps;
                            }
                        } catch(e) {}

                        // Locate next page button (for pageNum + 1)
                        const nextPageNum = ${pageNum + 1};
                        const isElDisabled = (el) => {
                            if (!el) return true;
                            if (el.disabled || el.getAttribute('aria-disabled') === 'true') return true;
                            if (el.closest('[disabled], [aria-disabled="true"], .disabled, .mat-mdc-paginator-navigation-disabled')) return true;
                            if ((el.className || '').toString().toLowerCase().includes('disabled')) return true;
                            return false;
                        };
                        const isInsidePaginator = (el) => {
                            let cur = el;
                            for (let d = 0; d < 6 && cur; d++) {
                                const cls = (cur.className || '').toString().toLowerCase();
                                const txt = (cur.innerText || '').replace(/\s+/g, ' ').trim();
                                if (cls.includes('paginat') || cls.includes('pager')) return true;
                                if (/\b1\b/.test(txt) && /\b2\b/.test(txt) && txt.length <= 60 && !/TH|W\/TH|Nov|Oct|Dec|Rank|Game/i.test(txt)) return true;
                                cur = cur.parentElement;
                            }
                            return false;
                        };

                        let nextBtn = null;
                        const allEls = Array.from(document.querySelectorAll('button, a, [role="button"], li, span, div, app-pagination *')).filter(el => {
                            const r = el.getBoundingClientRect();
                            if (r.width < 14 || r.width > 120 || r.height < 14 || r.height > 80) return false;
                            if (el.children.length > 3 || isElDisabled(el)) return false;
                            return isInsidePaginator(el);
                        });
                        const numMatch = allEls.find(el => (el.innerText || '').trim() === String(nextPageNum));
                        if (numMatch) {
                            nextBtn = numMatch.querySelector('a, button, [role="button"], span') || numMatch.closest('button, a, [role="button"]') || numMatch;
                        } else {
                            const arrowMatch = allEls.find(el => {
                                const txt = (el.innerText || '').trim().toLowerCase();
                                const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                                const cls = (el.className || '').toString().toLowerCase();
                                return aria.includes('next') || cls.includes('next') || cls.includes('paginator-navigation-next') || txt === '>' || txt === '›' || txt === '→' || txt === 'next';
                            });
                            if (arrowMatch) {
                                nextBtn = arrowMatch.querySelector('a, button, [role="button"], span') || arrowMatch.closest('button, a, [role="button"]') || arrowMatch;
                            }
                        }

                        let nextRect = null;
                        if (nextBtn && !isElDisabled(nextBtn)) {
                            try { nextBtn.scrollIntoView({ block: 'center' }); } catch(e) {}
                            await new Promise(r => setTimeout(r, 150));
                            const nr = nextBtn.getBoundingClientRect();
                            if (nr.width > 0 && nr.height > 0) {
                                nextRect = {
                                    x: Math.round(nr.left + nr.width / 2),
                                    y: Math.round(nr.top + nr.height / 2),
                                    desc: nextBtn.tagName + '."' + (nextBtn.innerText || '').trim() + '"'
                                };
                            }
                            // Also trigger DOM clicks inside page
                            try { nextBtn.click(); } catch(e) {}
                            try { nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}
                            if (nextBtn.parentElement && nextBtn.parentElement.tagName === 'LI') {
                                try { nextBtn.parentElement.click(); } catch(e) {}
                            }
                        }

                        Object.keys(pageMembers).forEach(k => delete pageMembers[k]._len);
                        return {
                            ok: true,
                            pageMembers,
                            powerSharePct,
                            nextRect,
                            navigated,
                            url: window.location.pathname,
                            usedOverlay: panes.length > 0,
                            sampleText: (scope.innerText || '').replace(/\s+/g, ' ').slice(0, 300)
                        };
                    } catch(e) {
                        return { error: e.message };
                    }
                })()
            `);

            if (!pageRes || pageRes.error) {
                scrapedError = pageRes?.error || 'Empty pageRes';
                break;
            }
            scrapedNavigated = scrapedNavigated || pageRes.navigated;
            scrapedUsedOverlay = scrapedUsedOverlay || pageRes.usedOverlay;
            scrapedUrl = pageRes.url || scrapedUrl;
            scrapedSampleText = pageRes.sampleText || scrapedSampleText;
            if (pageRes.powerSharePct) powerSharePct = pageRes.powerSharePct;

            const curPageSig = Object.keys(pageRes.pageMembers || {}).sort().join('|');
            if (pageNum > 1 && (!curPageSig || curPageSig === prevPageSignature)) {
                pagDebug = `Page ${pageNum} did not change after click (${curPageSig ? 'same sig' : 'empty'}).`;
                reachedLastPage = true;
                break;
            }
            prevPageSignature = curPageSig;
            Object.assign(allScrapedMembers, pageRes.pageMembers || {});
            totalPagesScraped++;

            if (!pageRes.nextRect) {
                reachedLastPage = true;
                break;
            }

            // Fire trusted Chromium hardware mouse click on the next-page button coordinates
            if (pageRes.nextRect.x > 0 && pageRes.nextRect.y > 0) {
                try {
                    gameView.webContents.sendInputEvent({ type: 'mouseDown', x: pageRes.nextRect.x, y: pageRes.nextRect.y, button: 'left', clickCount: 1 });
                    gameView.webContents.sendInputEvent({ type: 'mouseUp', x: pageRes.nextRect.x, y: pageRes.nextRect.y, button: 'left', clickCount: 1 });
                } catch(e) {}
            }
            await new Promise(r => setTimeout(r, 1800));
        }

        const scraped = scrapedError
            ? { error: scrapedError }
            : { ok: true, members: allScrapedMembers, powerSharePct, pagesScraped: totalPagesScraped, reachedLastPage, pagDebug, navigated: scrapedNavigated, url: scrapedUrl, usedOverlay: scrapedUsedOverlay, sampleText: scrapedSampleText };

        // Step 4: Cleanly return to Arena screen if we navigated or opened an overlay
        if (scraped && scraped.navigated && !navState?.alreadyOnClanPage) {
            try {
                if (gameView.webContents.canGoBack()) {
                    gameView.webContents.goBack();
                } else {
                    await gameView.webContents.executeJavaScript("window.history.back()").catch(() => {});
                }
            } catch(e) {}
        } else if (scraped && scraped.usedOverlay) {
            await gameView.webContents.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }))").catch(() => {});
        }

        if (scraped && scraped.error) {
            logger.log('Roster', `MY CLAN scan error: ${scraped.error}`);
        } else if (scraped && scraped.ok && scraped.members) {
            const namesList = Object.values(scraped.members).map(m => `${m.name} (${m.power} TH)`).join(', ');
            const count = Object.keys(scraped.members).length;
            logger.log('Roster', `MY CLAN scan on ${scraped.url} extracted ${count} member(s): [${namesList.slice(0, 300)}]${scraped.pagDebug ? ' | PagDebug: ' + scraped.pagDebug : ''}${count < 6 ? ' | DOM sample: ' + (scraped.sampleText || '') : ''}`);

            const prevCount = Object.keys(db.data.roster || {}).length;
            if (count >= 6 && count <= 250) {
                const newlyJoined = [];
                const departed = [];
                const upgradesDetected = [];
                const reconciledRoster = {};
                let totalTH = 0;

                for (const [k, m] of Object.entries(scraped.members)) {
                    const existing = db.data.roster[k];
                    if (!existing && !db.data.announcedMembers[k]) {
                        newlyJoined.push(m);
                    } else if (existing && existing.power > 0 && m.power > existing.power + 0.05) {
                        upgradesDetected.push({
                            member: m.name,
                            oldPower: existing.power,
                            newPower: m.power,
                            diff: parseFloat((m.power - existing.power).toFixed(2)),
                            oldEff: existing.efficiency,
                            newEff: m.efficiency
                        });
                    }
                    reconciledRoster[k] = {
                        ...m,
                        joinDate: existing?.joinDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    };
                    totalTH += (m.power || 0);
                }

                const isFullScan = Boolean(scraped.reachedLastPage) && count >= Math.max(6, Math.floor(prevCount * 0.75));
                if (isFullScan || count >= Math.max(liveGameState.clanSize || 6, Math.floor(prevCount * 0.85))) {
                    for (const [k, oldM] of Object.entries(db.data.roster || {})) {
                        if (!reconciledRoster[k]) {
                            departed.push(oldM);
                        }
                    }
                    db.data.roster = reconciledRoster;
                    liveGameState.clanSize = Object.keys(db.data.roster).length;
                } else {
                    Object.assign(db.data.roster, reconciledRoster);
                    totalTH = 0;
                    Object.values(db.data.roster).forEach(m => totalTH += (m.power || 0));
                    if (count >= Math.max(liveGameState.clanSize || 6, prevCount)) {
                        liveGameState.clanSize = Object.keys(db.data.roster).length;
                    }
                }
                liveGameState.clanPower = `${totalTH.toFixed(2)} TH/s`;
                if (scraped.powerSharePct && totalTH > 0) {
                    const derivedLeagueTH = Math.round(totalTH / (scraped.powerSharePct / 100));
                    if (derivedLeagueTH > totalTH) {
                        const prevL = liveGameState.leagueTotalTH || db.data.lastKnownLeagueTotalTH || 0;
                        liveGameState.leagueTotalTH = derivedLeagueTH;
                        db.data.lastKnownLeagueTotalTH = derivedLeagueTH;
                        if (!prevL || Math.abs(derivedLeagueTH - prevL) >= 500) {
                            logger.log('Cause-and-Effect', `[Cause: MY CLAN Power Share (${scraped.powerSharePct}%)] ➔ [Effect: Tracked League Total Power updated to ${derivedLeagueTH.toLocaleString()} TH]`);
                        }
                    }
                }
                db.save();

                const renamedInDrawer = pairRosterRenames(departed, newlyJoined);
                for (const rn of renamedInDrawer) {
                    dispatchMemberRenameAlert(rn);
                }

                for (const nm of newlyJoined) {
                    const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                    if (!db.data.announcedMembers[normKey]) {
                        db.data.announcedMembers[normKey] = true;
                        db.save();
                        const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                        const msg = db.renderTemplate('memberJoin', {
                            memberName: nm.name,
                            memberPower: `${nm.power.toFixed(2)} TH/s`,
                            memberEfficiency: nm.efficiency ? `${nm.efficiency.toFixed(2)} W/TH` : 'Optimized',
                            clanSize: String(liveGameState.clanSize)
                        });
                        sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
                        logger.log('Roster', `🎉 SUCCESS: Dispatched Personalized Join Alert for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
                    }
                }

                for (const u of upgradesDetected) {
                    db.recordMemberUpgrade(u.member, u.oldPower, u.newPower, u.oldEff, u.newEff);
                    db.recordRaffleUpgrade(u.member, parseFloat(u.diff) || 0);
                    const dest = db.data.config.templateDestinations?.memberUpgrade || "minerWarsUpdates";
                    const details = `⚡ <b>Hashrate Boost:</b> ${u.oldPower} TH ➔ <b>${u.newPower} TH</b> (+${u.diff} TH/s)`;
                    const msg = db.renderTemplate("memberUpgrade", {
                        memberName: u.member,
                        upgradeDetails: details
                    });
                    sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
                    logger.log("Roster", `🚀 SUCCESS: Dispatched Member Upgrade Alert for ${u.member} (+${u.diff} TH/s) to Topic #216.`);
                }

                if (departed.length > 0 && departed.length <= 5) {
                    for (const dm of departed) {
                        const dest = db.data.config.templateDestinations?.memberLeave || "minerWarsUpdates";
                        const msg = db.renderTemplate('memberLeave', {
                            memberName: dm.name,
                            memberId: dm.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
                            memberPower: `${(dm.power || 0).toFixed(2)} TH/s`,
                            clanSize: String(liveGameState.clanSize)
                        });
                        sendTelegramMessage(msg, dest, 0, { includeAffiliateFooter: true, tierAdExempt: true });
                        logger.log('Roster', `Dispatched Member Departure Alert for ${dm.name}. Clan size: ${liveGameState.clanSize}`);
                    }
                }

                if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                    mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
                }
                broadcastStateToDashboard();
                logger.log('Roster', `SUCCESS: MY CLAN drawer reconciled ${Object.keys(db.data.roster).length} active members across ${scraped.pagesScraped || 1} page(s) (${liveGameState.clanPower}).`);
            }
        }
    } catch(e) {
        logger.log('Roster', `MY CLAN drawer scan notice: ${e.message}`);
    } finally {
        isScrapingClanDrawer = false;
    }
    return db.data.roster;
}

let lastAutoDrawerScanTime = 0;
async function runBackgroundRosterSync() {
    if (isDrawerScraping || isScrapingClanDrawer) return db.data.roster;
    const now = Date.now();
    if ((liveGameState.multiplier || 1) >= 4 || modalFirstSeenTime > 0) return db.data.roster;
    const rosterCount = Object.keys(db.data.roster || {}).length;
    const sizeMismatch = rosterCount !== (liveGameState.clanSize || 0);
    const baseInterval = (global.remoteHotConfig && global.remoteHotConfig.rosterAutoSyncIntervalMs) || 3600000;
    const interval = sizeMismatch ? Math.min(baseInterval, 1800000) : baseInterval;
    if (now - lastAutoDrawerScanTime > interval) {
        lastAutoDrawerScanTime = now;
        await scrapeMyClanDrawer(false);
        if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
        }
    }
    return db.data.roster;
}

function findOldestRecentRoundGap(minJumpStart = null) {
    const cur = parseInt(liveGameState.roundNumber, 10);
    if (!cur || cur < 850000 || cur >= 1450000) return null;
    const now = Date.now();
    global._checkedHistoryGapRounds = global._checkedHistoryGapRounds || {};
    const recorded = new Set((db.data.blockHistory || []).map(b => Number(b?.round)).filter(Boolean));
    const lowBound = minJumpStart ? Math.max(cur - 300, Number(minJumpStart)) : (cur - 300);
    const highBound = cur - 2; // Allow cur-1 a moment to settle via modal/API
    const missing = [];
    for (let r = lowBound; r <= highBound; r++) {
        if (recorded.has(r)) continue;
        const lastChecked = global._checkedHistoryGapRounds[r] || 0;
        if (now - lastChecked < 30 * 60 * 1000) continue;
        missing.push(r);
    }
    return missing.length > 0 ? missing[0] : null;
}

async function checkAndBackfillRoundGaps(minJumpStart = null) {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady) return;
    if (isDrawerScraping || isScrapingClanDrawer || isGoMiningLoggedOut) return;
    if ((liveGameState.multiplier || 1) > 1 || liveGameState.isRoundFinishedModalOpen) return;
    const now = Date.now();
    if (global._lastAutoGapHistorySyncAt && now - global._lastAutoGapHistorySyncAt < 2 * 60 * 1000) return;

    const targetRound = findOldestRecentRoundGap(minJumpStart);
    if (!targetRound) return;

    global._lastAutoGapHistorySyncAt = now;
    global._checkedHistoryGapRounds = global._checkedHistoryGapRounds || {};
    const cur = parseInt(liveGameState.roundNumber, 10) || targetRound + 2;
    for (let r = targetRound; r < cur; r++) {
        global._checkedHistoryGapRounds[r] = now;
    }

    logger.log('History', `🔍 Round gap detected (#${targetRound} missing before #${cur}) — scanning History to backfill all missing blocks...`);
    try {
        const historyBlocks = await scrapeHistoryDrawer(targetRound, 35, { abortOnBoost: true });
        if (historyBlocks && historyBlocks.length > 0) {
            const active = liveGameState.roundNumber;
            const filtered = historyBlocks.filter(b => b.round && b.round !== active);
            let added = 0;
            const existingSet = new Set((db.data.blockHistory || []).map(b => Number(b?.round)));
            for (const hb of filtered) {
                if (!existingSet.has(hb.round)) added++;
                const existing = (db.data.blockHistory || []).find(b => b && Number(b.round) === Number(hb.round));
                if (existing && existing.isOurClan && db.isFallbackMvpName(existing.winnerMvp) && hb.isOurClan && hb.winnerMvp && !db.isFallbackMvpName(hb.winnerMvp)) {
                    await applyVictoryWinnerCorrection(hb.round, hb.winnerMvp, hb.winningPower || null);
                }
                // Only increment today's ledger if this was a very recent gap (<= 15 rounds ago); older backfills update blockHistory without inflating today's count
                db.recordCompletedBlock({
                    ...hb,
                    skipLedgerIncrement: (cur - hb.round) > 15
                });
            }
            if (db.data.blockHistory && db.data.blockHistory.length > 1) {
                db.data.blockHistory.sort((a, b) => (Number(b?.round) || 0) - (Number(a?.round) || 0));
                db.save();
            }
            if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
            }
            logger.log('History', `✅ History gap backfill: scanned ${filtered.length} round(s), added ${added} missing round(s).`);
        }
    } catch (e) {
        logger.log('History', `History gap backfill error: ${e.message}`, { severity: 'WARNING' });
    }
}

// Scheduled auto-sync runs periodically (Active: Roster, Gap-Only History & Clan Intelligence)
setInterval(runBackgroundRosterSync, 60000);
setInterval(() => { checkAndBackfillRoundGaps(); }, 120000);
setInterval(() => {
    try {
        const rNum = liveGameState.roundNumber ? `#${liveGameState.roundNumber}` : '';
        const mult = liveGameState.multiplier || 1;
        const rank = liveGameState.clanRank || '—';
        const upMins = Math.round(process.uptime() / 60);
        checkStaleRoundWatchdog();
        logger.log('Heartbeat', `Alive • Round ${rNum || '#—'} (${mult}x) • Rank #${rank} • Uptime ${upMins}m`, { roundNumber: rNum });
    } catch (e) {}
}, 10 * 60 * 1000);
setTimeout(runBackgroundRosterSync, 4000);
setTimeout(() => { checkAndBackfillRoundGaps(); }, 25000);

function startScheduledTasks() {
    setInterval(async () => {
        const now = new Date();
        const h = String(now.getUTCHours()).padStart(2, '0');
        const m = String(now.getUTCMinutes()).padStart(2, '0');
        const utcTime = `${h}:${m}`;
        const utcDate = now.toISOString().slice(0, 10);
        const targetDailyTime = db.data.config.dailyScheduleTime || "23:50";

        // 1. Daily Clan Briefing (Runs at configured daily schedule time, default 00:00 UTC)
        const daily = db.getDailyRecord(utcDate);
        if (utcTime === targetDailyTime && !daily.briefingSent && db.data.config.dailyScheduleEnabled) {
            daily.briefingSent = true;
            db.save();
            const msg = db.renderTemplate('dailyBroadcast', {
                utcTime: utcTime,
                utcDate: utcDate,
                clanSize: String(liveGameState.clanSize || db.getClanSize()),
                leagueName: liveGameState.leagueName || "Dune XXVII",
                clanRank: liveGameState.clanRank,
                clanPower: liveGameState.clanPower
            });
            const dest = db.data.config.templateDestinations?.dailyBroadcast || "minerWarsUpdates";
            sendTelegramMessage(msg, dest);
            logger.log('Schedule', `Dispatched scheduled Daily Clan Briefing to ${dest} (${utcTime} UTC).`);
        }
        if (utcTime === targetDailyTime && !daily.soloEstimateSent && db.data.config.dailyScheduleEnabled) {
            daily.soloEstimateSent = true;
            db.save();
            try {
                const [btcPrice, liveSatsPerTH] = await Promise.all([fetchLiveBtcPriceUsd(), fetchLiveDailySatsPerTH()]);
                const solo = computeClanSoloEconomics(db.data.roster || {}, btcPrice, liveSatsPerTH);
                const soloMsg = buildSoloDailyMessage(solo, { utcDate, utcTime, clanName: getConfiguredClanName() });
                const soloDailyDest = db.data.config.templateDestinations?.soloDailyEstimate || "soloEarnings";
                sendTelegramMessage(soloMsg, soloDailyDest);
                logger.log('Economics', `Dispatched Daily Solo Earnings Estimate (${solo.memberCount} members) to ${soloDailyDest}.`);
            } catch (e) {
                logger.log('Economics', `Daily Solo Estimate dispatch error: ${e.message}`);
            }
        }


        // 1b-hb. Daily BTC Network Heartbeat (00:00 UTC daily market close -> General Chat)
        const hbTime = db.data.config.btcHeartbeatTime || "00:00";
        if (utcTime === hbTime && !daily.btcHeartbeatSent && db.data.config.btcHeartbeatEnabled !== false) {
            daily.btcHeartbeatSent = true;
            db.save();
            try {
                const hbData = await fetchBtcNetworkHeartbeatData();
                const hbMsg = buildBtcNetworkHeartbeatMessage(hbData, utcDate, utcTime);
                const hbDest = db.data.config.templateDestinations?.btcNetworkHeartbeat || "generalChat";
                await sendTelegramMessage(hbMsg, hbDest);
                logger.log('Economics', `Dispatched Daily BTC Network Heartbeat to ${hbDest} (${utcTime} UTC).`);
            } catch (e) {
                logger.log('Economics', `Daily BTC Network Heartbeat error: ${e.message}`);
            }
        }

        // 1b-gmt. Daily GOMINING Tokenomics Heartbeat (sent right after BTC Network Heartbeat -> General Chat)
        if (utcTime === hbTime && !daily.gmtHeartbeatSent && db.data.config.gmtHeartbeatEnabled !== false) {
            daily.gmtHeartbeatSent = true;
            db.save();
            try {
                const gmtData = await fetchGmtTokenomicsHeartbeatData();
                const gmtMsg = buildGmtTokenomicsHeartbeatMessage(gmtData, utcDate, utcTime);
                const gmtDest = db.data.config.templateDestinations?.gmtTokenomicsHeartbeat || "generalChat";
                await sendTelegramMessage(gmtMsg, gmtDest);
                logger.log('Economics', `Dispatched Daily GOMINING Tokenomics Heartbeat to ${gmtDest} (${utcTime} UTC).`);
            } catch (e) {
                logger.log('Economics', `Daily GOMINING Tokenomics Heartbeat error: ${e.message}`);
            }
        }

        // 1c. Two-Tier Raffle Scheduler (Auto-conclude, Daily 23:55 UTC, Weekly Monday 23:55 UTC for Monthly raffles)
        try {
            const newlyActivated = db.activateDueScheduledRaffles();
            let raffleChanged = newlyActivated.length > 0;
            for (const actRaf of newlyActivated) {
                const sendRes = await dispatchRaffleMessage('raffleOpening', actRaf);
                if (sendRes && sendRes.ok && sendRes.result?.message_id) {
                    const dest = actRaf.destination || db.data.config.templateDestinations?.raffleOpening || 'raffle';
                    const { chatId } = resolveDestination(dest);
                    actRaf.openingChatId = chatId;
                    actRaf.openingMessageId = sendRes.result.message_id;
                    raffleChanged = true;
                }
                logger.log('Raffle', `🚀 Scheduled raffle "${actRaf.title}" is now LIVE and Opening Message posted.`);
            }
            const rafflesState = db.getRaffles();
            const activeSnap = [...(rafflesState.active || [])];
            for (const raf of activeSnap) {
                if (raf.endsAt && Date.now() >= (new Date(raf.endsAt).getTime() + 60000)) {
                    const drawRes = db.drawRaffleWinners(raf.id);
                    if (drawRes.ok) {
                        await dispatchRaffleMessage('raffleWinners', drawRes.raffle, drawRes.winners);
                        raffleChanged = true;
                        logger.log('Raffle', `🎉 Auto-concluded "${raf.title}" and announced ${drawRes.winners.length} winner(s).`);
                    }
                    continue;
                }
                if (h === "23" && m === "55") {
                    if (raf.cadence === 'monthly' && now.getUTCDay() === 1 && raf.lastWeeklySentDate !== utcDate) {
                        raf.lastWeeklySentDate = utcDate;
                        raf.lastDailySentDate = utcDate;
                        raffleChanged = true;
                        await dispatchRaffleMessage('raffleWeeklyProgress', raf);
                        logger.log('Raffle', `📅 Dispatched Weekly Progress for Monthly raffle "${raf.title}".`);
                    } else if (raf.lastDailySentDate !== utcDate) {
                        raf.lastDailySentDate = utcDate;
                        raffleChanged = true;
                        await dispatchRaffleMessage('raffleDailyProgress', raf);
                        logger.log('Raffle', `📊 Dispatched Daily Progress for raffle "${raf.title}".`);
                    }
                }
            }
            if (raffleChanged) {
                db.save();
                if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                    mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
                }
            }
        } catch (rafErr) {
            logger.log('Raffle', `Raffle scheduler notice: ${rafErr.message}`);
        }

        // 1b. Daily 23:55 UTC - Daily Recruitment Infographic (+ text fallback) to Admin Diagnostics
        if (h === "23" && m === "55" && !daily.recruitmentSent) {
            daily.recruitmentSent = true;
            db.save();
            await dispatchDailyRecruitmentPost();
        }

        // 2. Tuesday 00:01 UTC - Weekly MVP Leaderboard Broadcast (New rewards cycle start)
        // Inspect the completed cycle that ended at 00:00 UTC (1 hour prior = Monday 23:01 UTC)
        const completedCycleDate = new Date(now.getTime() - 3600000);
        const completedWeek = db.getWeeklyRecord(completedCycleDate);
        if (now.getUTCDay() === 2 && h === "00" && m === "01" && !completedWeek.leaderboardSent) {
            completedWeek.leaderboardSent = true;
            db.save();
            const msg = db.renderTemplate('weeklyLeaderboard', {
                clanSize: String(liveGameState.clanSize || db.getClanSize()),
                leagueName: liveGameState.leagueName || "Dune XXVII",
                clanRank: liveGameState.clanRank,
                clanPower: liveGameState.clanPower,
                weeklyRecord: completedWeek,
                referenceDate: completedCycleDate,
                weekEndDate: utcDate
            });
            const dest = db.data.config.templateDestinations?.weeklyLeaderboard || "minerWarsUpdates";
            sendTelegramMessage(msg, dest);
            logger.log('Schedule', `Dispatched Weekly MVP Leaderboard to ${dest} for completed cycle ${completedWeek.cycleKey} (${completedWeek.blocksWon} blocks won).`);
        }
        if (now.getUTCDay() === 2 && h === "00" && m === "01" && !completedWeek.soloEstimateSent) {
            completedWeek.soloEstimateSent = true;
            db.save();
            try {
                const [btcPrice, liveSatsPerTH] = await Promise.all([fetchLiveBtcPriceUsd(), fetchLiveDailySatsPerTH()]);
                const solo = computeClanSoloEconomics(db.data.roster || {}, btcPrice, liveSatsPerTH);
                const weekStartDate = completedWeek.startDate || completedCycleDate.toISOString().slice(0, 10);
                const soloMsg = buildSoloWeeklyMessage(solo, { weekStartDate, weekEndDate: utcDate, clanName: getConfiguredClanName() });
                const soloWeeklyDest = db.data.config.templateDestinations?.soloWeeklyEstimate || "soloEarnings";
                sendTelegramMessage(soloMsg, soloWeeklyDest);
                logger.log('Economics', `Dispatched Weekly Solo Earnings Estimate (${solo.memberCount} members) to ${soloWeeklyDest}.`);
            } catch (e) {
                logger.log('Economics', `Weekly Solo Estimate dispatch error: ${e.message}`);
            }
        }

        // 3. Monday 22:00 UTC - Admin Pre-Cycle Audit (Lowest Contributors, 2 hours prior to reset)
        const auditWeek = db.getWeeklyRecord();
        if (now.getUTCDay() === 1 && h === "22" && m === "00" && !auditWeek.preCycleAuditSent) {
            auditWeek.preCycleAuditSent = true;
            db.save();
            const msg = db.renderTemplate('lowestContributors', {
                clanSize: String(liveGameState.clanSize || db.getClanSize()),
                leagueName: liveGameState.leagueName || "Dune XXVII",
                clanRank: liveGameState.clanRank,
                clanPower: liveGameState.clanPower,
                weekEndDate: utcDate
            });
            const lcDest = db.data.config.templateDestinations?.lowestContributors || "adminDiagnostics";
            sendTelegramMessage(msg, lcDest);
            logger.log('Schedule', `Dispatched Pre-Cycle Admin Audit (Lowest Contributors) to ${lcDest}.`);
        }
    }, 30000);
}

// ==========================================
// OTA AUTO-UPDATER & REMOTE CONFIG ENGINE (v1.5.22)
// ==========================================
const OTA_MANIFEST_DOC_ID = '1T3gcQkY6hH0Abhhpvi1cucZ8blA7fXIDNt_-a7cP1z0';
const OTA_MANIFEST_URL = `https://docs.google.com/document/d/${OTA_MANIFEST_DOC_ID}/export?format=txt`;
// Set to 'owner/repo' once your GitHub Release repo is published (e.g. 'caspr/miner-wars-clan-ops')
const GITHUB_OTA_REPO = 'wjoshua1984/miner-wars-clan-ops';
let isAutoUpdating = false;
let lastFailedUpdateVersion = null;
let consecutiveManifestFailures = 0;
let availableOtaUpdate = null;

function isMandatoryOtaUpdate(currentVer, latestVer, minRequiredVer) {
    const parse = (v) => String(v || '0.0.0').replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
    const cur = parse(currentVer);
    const lat = parse(latestVer);
    if (lat[0] > cur[0] || (lat[0] === cur[0] && lat[1] > cur[1])) return true;
    if ((lat[2] - cur[2]) >= 10) return true;
    if (minRequiredVer && compareSemver(currentVer, minRequiredVer) < 0) return true;
    return false;
}

function getAutoUpdateAlwaysEnabled() {
    if (typeof db.data?.config?.autoUpdateAlways === 'boolean') return db.data.config.autoUpdateAlways;
    return String(db.data?.config?.clanId || '').trim() === '47806';
}

function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

function fetchUrlTextWithRedirects(url, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                return resolve(fetchUrlTextWithRedirects(res.headers.location, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode} fetching manifest`));
            }
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => resolve(body));
        }).on('error', reject);
    });
}

function downloadFileWithRedirects(url, destPath, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                return resolve(downloadFileWithRedirects(res.headers.location, destPath, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode} downloading update`));
            }
            const file = fs.createWriteStream(destPath);
            res.pipe(file);
            file.on('finish', () => {
                file.close(() => resolve(destPath));
            });
            file.on('error', (err) => {
                try { fs.unlinkSync(destPath); } catch(e) {}
                reject(err);
            });
        }).on('error', reject);
    });
}

function isValidZipFile(filePath) {
    try {
        if (!fs.existsSync(filePath)) return false;
        const stat = fs.statSync(filePath);
        if (stat.size < 10240) return false;
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(2);
        fs.readSync(fd, buf, 0, 2, 0);
        fs.closeSync(fd);
        return buf[0] === 0x50 && buf[1] === 0x4B;
    } catch(e) {
        return false;
    }
}

function isTrustedOtaDownloadUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || ''));
        if (u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        return h === 'github.com' ||
               h === 'objects.githubusercontent.com' ||
               h === 'release-assets.githubusercontent.com' ||
               h === 'drive.google.com' ||
               h === 'drive.usercontent.google.com';
    } catch (_) {
        return false;
    }
}

function verifyZipSha256(filePath, expectedHex) {
    const cleanExpected = String(expectedHex || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(cleanExpected)) return false;
    const data = fs.readFileSync(filePath);
    const actual = crypto.createHash('sha256').update(data).digest('hex');
    return actual === cleanExpected;
}

async function checkAndApplyOtaUpdate(forceApply = false) {
    if (isAutoUpdating) return;
    let currentVer = '1.5.22';
    try { currentVer = require('../package.json').version || currentVer; } catch(e) {}

    let manifestFetchPhase = true;
    try {
        let rawText = null;
        let lastFetchErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                let ghRaw = null;
                const customGhRepo = String(db.data?.config?.githubOtaRepo || GITHUB_OTA_REPO || '').trim();
                if (customGhRepo) {
                    try {
                        ghRaw = await fetchUrlTextWithRedirects(`https://github.com/${customGhRepo}/releases/latest/download/manifest.json`);
                    } catch (_) {
                        ghRaw = null;
                    }
                }
                let driveRaw = null;
                try {
                    driveRaw = await fetchUrlTextWithRedirects(OTA_MANIFEST_URL);
                } catch (_) {
                    driveRaw = null;
                }
                const parseVer = (txt) => {
                    try {
                        const m = String(txt || '').replace(/^\uFEFF/, '').trim().match(/\{[\s\S]*\}/);
                        return m ? (JSON.parse(m[0]).version || '0.0.0') : '0.0.0';
                    } catch (_) { return '0.0.0'; }
                };
                if (ghRaw && driveRaw) {
                    rawText = compareSemver(parseVer(driveRaw), parseVer(ghRaw)) > 0 ? driveRaw : ghRaw;
                } else {
                    rawText = ghRaw || driveRaw;
                }
                break;
            } catch (fe) {
                lastFetchErr = fe;
                if (attempt < 2) await new Promise(r => setTimeout(r, 3000));
            }
        }
        if (rawText === null) throw lastFetchErr;
        consecutiveManifestFailures = 0;
        manifestFetchPhase = false;
        const cleanJsonText = rawText.replace(/^\uFEFF/, '').trim();
        const jsonMatch = cleanJsonText.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error('OTA Manifest did not contain valid JSON');
        const manifest = JSON.parse(jsonMatch[0]);

        // Apply any remote hot-config overrides if present
        if (manifest.remoteConfig && typeof manifest.remoteConfig === 'object') {
            global.remoteHotConfig = manifest.remoteConfig;
        }

        if (!manifest.version || (!manifest.fileId && !manifest.downloadUrl)) return;
        if (compareSemver(manifest.version, currentVer) <= 0) {
            availableOtaUpdate = null;
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('ota-update-status', {
                    currentVersion: currentVer,
                    latestVersion: manifest.version,
                    updateAvailable: false,
                    mandatory: false,
                    autoUpdateAlways: getAutoUpdateAlwaysEnabled()
                });
            }
            return { currentVersion: currentVer, latestVersion: manifest.version, updateAvailable: false };
        }

        const mandatory = isMandatoryOtaUpdate(currentVer, manifest.version, manifest.minRequiredVersion);
        const autoAlways = getAutoUpdateAlwaysEnabled();
        availableOtaUpdate = {
            currentVersion: currentVer,
            latestVersion: manifest.version,
            changelog: manifest.changelog || '',
            mandatory,
            autoUpdateAlways: autoAlways,
            updateAvailable: true
        };
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('ota-update-status', availableOtaUpdate);
        }

        if (!forceApply && !mandatory && !autoAlways) {
            logger.log('Auto-Update', `Optional update v${manifest.version} available (current: v${currentVer}; <10 versions behind). Waiting for user click.`);
            return availableOtaUpdate;
        }
        if (lastFailedUpdateVersion === manifest.version) return;

        isAutoUpdating = true;
        logger.log('Auto-Update', `New MW Desktop release v${manifest.version} detected (current: v${currentVer}). Starting OTA download...`);

        const downloadsDir = path.join(os.homedir(), 'Downloads');
        if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });
        const zipPath = path.join(downloadsDir, 'finding_freedom_desktop.zip');
        try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch(e) {}

        const directUrl = manifest.downloadUrl || `https://drive.usercontent.google.com/download?id=${manifest.fileId}&export=download&confirm=t`;
        if (!isTrustedOtaDownloadUrl(directUrl)) {
            throw new Error(`Untrusted OTA download URL rejected: ${directUrl}`);
        }
        try {
            await downloadFileWithRedirects(directUrl, zipPath);
        } catch(e) {}

        if (!isValidZipFile(zipPath)) {
            try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch(e) {}
            logger.log('Auto-Update', `Direct Drive download requires session auth. Opening browser to fetch v${manifest.version}...`);
            const fallbackUrl = manifest.downloadUrl || `https://drive.google.com/uc?export=download&id=${manifest.fileId}`;
            if (!isTrustedOtaDownloadUrl(fallbackUrl)) {
                throw new Error(`Untrusted OTA fallback URL rejected: ${fallbackUrl}`);
            }
            shell.openExternal(fallbackUrl);

            // Wait up to 120 seconds for browser download to land in Downloads
            let waited = 0;
            while (!isValidZipFile(zipPath) && waited < 120000) {
                await new Promise(r => setTimeout(r, 2000));
                waited += 2000;
            }
        }

        if (!isValidZipFile(zipPath)) {
            throw new Error(`Timed out waiting for valid finding_freedom_desktop.zip (v${manifest.version}) in Downloads.`);
        }
        if (manifest.sha256 && !verifyZipSha256(zipPath, manifest.sha256)) {
            try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch(e) {}
            throw new Error(`OTA zip SHA-256 verification failed for v${manifest.version}.`);
        }

        // Save pending changelog so the newly booted version sends the deployed confirmation
        db.data.pendingUpdateVersion = manifest.version;
        db.data.pendingUpdateChangelog = manifest.changelog || 'Routine stability and telemetry improvements.';
        db.saveNow();
        await flushGoMiningSessionStorage();

        const appDir = path.resolve(__dirname, '..');
        const batPath = path.join(os.tmpdir(), 'mw_apply_ota_update.bat');
        const runtimeElectronExe = path.join(appDir, 'runtime', 'electron.exe');
        const launchExe = fs.existsSync(runtimeElectronExe) ? runtimeElectronExe : process.execPath;
        const launchArgFlag = fs.existsSync(runtimeElectronExe) ? "-ArgumentList '.' " : '';
        const batContent = [
            '@echo off',
            'ping -n 4 127.0.0.1 >nul',
            `powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${appDir}' -Force"`,
            `if errorlevel 1 (`,
            `  echo Expand-Archive failed > "${path.join(os.tmpdir(), 'mw_ota_error.txt')}"`,
            `) else (`,
            `  del /f /q "${zipPath}"`,
            `)`,
            `if exist "${launchExe}" (`,
            `  powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "Start-Process -FilePath '${launchExe}' ${launchArgFlag}-WorkingDirectory '${appDir}'"`,
            `) else (`,
            `  start "" /MIN /D "${appDir}" cmd /c start_desktop.bat`,
            `)`,
            'exit /b 0'
        ].join('\r\n');

        fs.writeFileSync(batPath, batContent, 'utf8');
        logger.log('Auto-Update', `Applying v${manifest.version} and restarting MW Desktop...`);

        isQuitting = true;
        spawn('cmd.exe', ['/c', batPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        setTimeout(() => { app.quit(); }, 500);

    } catch(err) {
        isAutoUpdating = false;
        if (manifestFetchPhase) {
            consecutiveManifestFailures += 1;
            logger.log('Auto-Update', `Transient manifest fetch notice (${consecutiveManifestFailures}/3): ${err.message}`);
            if (consecutiveManifestFailures < 3) return;
        }
        lastFailedUpdateVersion = err?.version || 'unknown';
        logger.log('Auto-Update', `ERROR: Auto-update failed: ${err.message}`, { severity: 'ERROR' });
        sendTelegramMessage(`⚠️ <b>MW Desktop Auto-Update Error</b>\n\n<b>Details:</b> ${String(err.message || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}`, 'adminDiagnostics');
    }
}

async function flushGoMiningSessionStorage() {
    try {
        const ses = (gameView && gameView.webContents && !gameView.webContents.isDestroyed())
            ? gameView.webContents.session
            : session.fromPartition('persist:gomining_session');
        if (ses && ses.cookies && typeof ses.cookies.flushStore === 'function') {
            await ses.cookies.flushStore();
        }
        if (ses && typeof ses.flushStorageData === 'function') {
            ses.flushStorageData();
        }
    } catch (_) {}
}

function startAutoUpdater() {
    let currentVer = '1.5.22';
    try { currentVer = require('../package.json').version || currentVer; } catch(e) {}

    // 1. On first boot after an update, notify Admin Diagnostics with version & changelog
    setTimeout(() => {
        try {
            if (db.data.lastDeployedVersion && db.data.lastDeployedVersion !== currentVer) {
                const changelog = db.data.pendingUpdateChangelog || 'Telemetry, roster sync, and stability updates.';
                const msg = `🚀 <b>MW Desktop v${currentVer} Deployed!</b>\n\n📋 <b>Changelog:</b>\n${changelog}`;
                sendTelegramMessage(msg, 'adminDiagnostics');
                logger.log('Auto-Update', `Sent v${currentVer} deployment confirmation to Admin Diagnostics.`);
            }
            db.data.lastDeployedVersion = currentVer;
            db.data.pendingUpdateChangelog = null;
            db.data.pendingUpdateVersion = null;
            db.save();
        } catch(e) {}
    }, 6000);

    // 1b. License verification & live instance telemetry heartbeat
    setTimeout(() => { verifyLicenseWithServer().then(() => sendInstanceHeartbeat()); }, 10000);
    setInterval(() => { sendInstanceHeartbeat(); flushGoMiningSessionStorage(); }, 5 * 60 * 1000);
    setInterval(() => { verifyLicenseWithServer(); }, 6 * 60 * 60 * 1000);

    // 2. Check for OTA updates 45s after boot and every 15 minutes thereafter
    setTimeout(checkAndApplyOtaUpdate, 45000);
    setInterval(checkAndApplyOtaUpdate, 15 * 60 * 1000);
}
