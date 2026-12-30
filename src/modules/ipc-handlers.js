/**
 * Electron IPC Handlers (Dashboard <-> Main Process)
 */

const { isAllowedExternalUrl, isTrustedDashboardSender } = require('./electron-security');

function registerIpcHandlers(deps = {}) {
    const {
        ipcMain: rawIpcMain,
        app,
        shell,
        https,
        fs,
        path,
        db,
        patchGen,
        logger,
        liveGameState,
        state,
        buildArenaIntelligenceSnapshot,
        registerTelegramBotCommands,
        dispatchRaffleMessage,
        getAutoUpdateAlwaysEnabled,
        checkAndApplyOtaUpdate,
        verifyLicenseWithServer,
        getConfiguredClanName,
        buildLiveTelegramDashboardText,
        getLiveDashboardAffiliateAd,
        sendTelegramMessage,
        resolveDestination,
        buildLiveTelegramTacticalEdgeText,
        applyVictoryWinnerCorrection,
        scrapeHistoryDrawer,
        scrapeMyClanDrawer,
        fetchClanRoster,
        flushGoMiningSessionStorage,
        switchTabTo,
        triggerVictoryAlert,
        captureActionScreenshot,
        deleteTelegramMessage,
        getVerifiedWinningMember = () => ({ name: 'Caspr', power: '0.00 TH/s' }),
        updateViewBounds = () => {}
    } = deps;

    const ipcMain = {
        handle(channel, fn) {
            return rawIpcMain.handle(channel, (event, ...args) => {
                if (!isTrustedDashboardSender(event, state?.mainWindow)) {
                    throw new Error(`Unauthorized IPC sender for ${channel}`);
                }
                return fn(event, ...args);
            });
        },
        on(channel, fn) {
            return rawIpcMain.on(channel, (event, ...args) => {
                if (!isTrustedDashboardSender(event, state?.mainWindow)) return;
                return fn(event, ...args);
            });
        }
    };

    function setupIpcHandlers() {
        ipcMain.handle('get-config', () => db.data.config);
        ipcMain.handle('get-live-game-status', () => {
            let arenaIntel = null;
            try { arenaIntel = buildArenaIntelligenceSnapshot(); } catch (e) { /* intentionally ignored */ }
            return { ...liveGameState, arenaIntel };
        });
        ipcMain.handle('save-config', (event, newConfig) => {
            const mergedTemplates = { ...(db.data.config.templates || {}), ...(newConfig.templates || {}) };
            const mergedDests = { ...(db.data.config.templateDestinations || {}), ...(newConfig.templateDestinations || {}) };
            db.data.config = { ...db.data.config, ...newConfig, templates: mergedTemplates, templateDestinations: mergedDests };
            db.save();
            logger.setClanId(db.data?.config?.clanId || '');
            if (typeof registerTelegramBotCommands === 'function') registerTelegramBotCommands();
            if (state.gameView && state.gameView.webContents && !state.gameView.webContents.isDestroyed()) {
                state.gameView.webContents.send('config-updated', db.data.config);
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
            if (state.mainWindow && state.mainWindow.webContents && !state.mainWindow.webContents.isDestroyed()) {
                state.mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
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
                if (state.mainWindow && state.mainWindow.webContents && !state.mainWindow.webContents.isDestroyed()) {
                    state.mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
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
                } catch (e) { /* intentionally ignored */ }
            }
            const res = db.cancelRaffle(raffleId);
            if (state.mainWindow && state.mainWindow.webContents && !state.mainWindow.webContents.isDestroyed()) {
                state.mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
            }
            return { ...res, deletedTelegramMsg };
        });

        ipcMain.handle('get-roster', () => db.data.roster);
        ipcMain.handle('get-live-telegram-dashboard', () => db.data.liveTelegramDashboard || { enabled: false, destKey: 'adminDiagnostics' });
        ipcMain.handle('open-setup-guide', async () => {
            return await shell.openExternal('https://minerwarsops.com/setup-guide.html?utm_source=desktop_app&utm_medium=referral&utm_campaign=in_app_setup');
        });
        ipcMain.handle('get-ota-status', () => {
            let cur = '1.5.246';
            try { cur = require('../../package.json').version || cur; } catch (_) { /* intentionally ignored */ }
            return state.availableOtaUpdate || {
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
            try { cur = require('../../package.json').version || cur; } catch (_) { /* intentionally ignored */ }
            return state.availableOtaUpdate || {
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
                if (!state.gameView || !state.gameView.webContents || state.gameView.webContents.isDestroyed()) {
                    return { ok: false, error: 'Game Arena is not connected. Sign in first.' };
                }
                if (state.isDrawerScraping) {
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

                if (state.mainWindow && state.mainWindow.webContents && !state.mainWindow.webContents.isDestroyed()) {
                    state.mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
                    state.mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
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
            if (!state.gameView || !state.gameView.webContents || state.gameView.webContents.isDestroyed()) {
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
                    if (state.mainWindow && state.mainWindow.webContents) {
                        state.mainWindow.webContents.send('dashboard-block-completed', db.data.blockHistory);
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
                if (state.mainWindow && state.mainWindow.webContents && !state.mainWindow.webContents.isDestroyed()) {
                    state.mainWindow.webContents.send('dashboard-roster-updated', updated);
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
                if (!state.gameView || !state.gameView.webContents || state.gameView.webContents.isDestroyed()) {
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

                const curUrl = state.gameView.webContents.getURL() || '';
                if (!curUrl.includes('app.gomining.com')) {
                    await state.gameView.webContents.loadURL('https://app.gomining.com/auth');
                    await new Promise(r => setTimeout(r, 1200));
                }

                const count = await state.gameView.webContents.executeJavaScript(`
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
                    const ses = state.gameView.webContents.session;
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
                        } catch (_) { /* intentionally ignored */ }
                    }
                }

                await flushGoMiningSessionStorage();
                state.isGoMiningLoggedOut = false;
                lastLoggedOutReason = '';
                liveGameState.loggedOut = false;
                if (state.mainWindow && !state.mainWindow.isDestroyed()) {
                    state.mainWindow.webContents.send('dashboard-game-status', { ...liveGameState, isLoggedOut: false });
                }
                state.gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
                logger.log('System', `✅ Imported browser session (${count} localStorage keys) and reloaded GoMining Arena.`);
                return { ok: true, count };
            } catch (err) {
                return { ok: false, error: err.message || 'Failed to import session.' };
            }
        });

        ipcMain.handle('reload-game-view', () => {
            if (state.gameView && state.gameView.webContents && !state.gameView.webContents.isDestroyed()) {
                updateViewBounds();
                const curUrl = state.gameView.webContents.getURL() || '';
                if (!curUrl || curUrl === 'about:blank' || !curUrl.includes('gomining.com')) {
                    state.gameView.webContents.loadURL('https://app.gomining.com/miner-wars/mining');
                } else {
                    state.gameView.webContents.reload();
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
                    req.setTimeout(15000, () => { try { req.destroy(); } catch (_) { /* intentionally ignored */ } resolve({ ok: false, error: 'GitHub API request timed out' }); });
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
            const dest = (targetKey && String(targetKey).trim()) || "adminDiagnostics";
            const testMsg = `✅ <b>[TEST ALERT] ${getConfiguredClanName()} Companion Connected!</b>\n\nTarget Tested: <b>${dest}</b>\nTelegram Bot API link verified successfully!`;
            return await sendTelegramMessage(testMsg, dest);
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
                    if (!state.mainWindow || state.mainWindow.isDestroyed()) return;
                    try {
                        const prevTab = state.currentActiveTab || 'tab-diagnostics';
                        await state.mainWindow.webContents.executeJavaScript(`
                            new Promise((resolve) => {
                                const btn = document.querySelector('.nav-tab[data-tab="${tabId}"]');
                                if (btn) btn.click();
                                requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 450)));
                            });
                        `);
                        const img = await state.mainWindow.webContents.capturePage();
                        const b64 = encodeResizedJpeg(img);
                        if (b64) screenshots.push({ label, base64: b64 });
                        await state.mainWindow.webContents.executeJavaScript(`
                            new Promise((resolve) => {
                                const btn = document.querySelector('.nav-tab[data-tab="${prevTab}"]') || document.querySelector('.nav-tab[data-tab="tab-diagnostics"]');
                                if (btn) btn.click();
                                requestAnimationFrame(() => setTimeout(resolve, 60));
                            });
                        `);
                    } catch (_) { /* intentionally ignored */ }
                };

                if (issueTypes.includes('roster') && screenshots.length < 5) {
                    await captureDashboardTab('tab-roster', 'Roster & Upgrades Page');
                }
                if (issueTypes.includes('intelligence') && screenshots.length < 5) {
                    await captureDashboardTab('tab-intelligence', 'Clan Intelligence Page');
                }

                if (issueTypes.includes('arena') && screenshots.length < 5) {
                    try {
                        if (state.gameView && !state.gameView.webContents.isDestroyed()) {
                            const [w, h] = (state.mainWindow && !state.mainWindow.isDestroyed()) ? state.mainWindow.getSize() : [1360, 960];
                            const wasOff = (state.currentActiveTab !== 'tab-game');
                            if (wasOff) {
                                state.gameView.setBounds({ x: 0, y: 52, width: w, height: h - 52 });
                                await new Promise(r => setTimeout(r, 90));
                            }
                            const img = await state.gameView.webContents.capturePage();
                            if (wasOff) {
                                state.gameView.setBounds({ x: -10000, y: -10000, width: w, height: h - 52 });
                            }
                            const b64 = encodeResizedJpeg(img);
                            if (b64) screenshots.push({ label: 'Live Game Arena', base64: b64 });
                        }
                    } catch (_) { /* intentionally ignored */ }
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
                    req.setTimeout(30000, () => { try { req.destroy(); } catch (_) { /* intentionally ignored */ } resolve({ ok: false, error: 'Request timed out' }); });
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

        ipcMain.handle('generate-shared-bot-code', async (event, { clanId } = {}) => {
            const cid = String(clanId || db.data.config.clanId || '').trim();
            if (!cid) return { ok: false, error: 'Enter your GoMining Clan ID first.' };
            const previousCode = String(db.data.config.sharedBotPairingCode || '').trim();
            const code = 'MW-' + cid + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
            const relayBase = String(db.data.config.telegramRelayUrl || 'https://clanops.wjoshua1984.workers.dev').replace(/\/+$/, '');
            try {
                const u = new URL(relayBase + '/telegram/pair');
                const bodyStr = JSON.stringify({ clanId: cid, code, previousCode });
                const resJson = await new Promise((resolve) => {
                    const req = https.request({
                        hostname: u.hostname, port: u.port ? Number(u.port) : 443, path: u.pathname, method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr) }
                    }, (res) => {
                        let raw = '';
                        res.on('data', (c) => { raw += c; });
                        res.on('end', () => {
                            try { resolve(JSON.parse(raw)); } catch (_) { resolve({ ok: true }); }
                        });
                    });
                    req.on('error', () => resolve({ ok: false, error: 'Could not reach pairing server.' }));
                    req.write(bodyStr);
                    req.end();
                });
                if (resJson && resJson.ok === false) {
                    return { ok: false, error: resJson.error || 'Pairing rejected by server.' };
                }
            } catch (_) { /* intentionally ignored */ }
            db.data.config.sharedBotPairingCode = code;
            db.save();
            return { ok: true, code };
        });

        ipcMain.handle('check-shared-bot-pairing', async (event, { clanId, code } = {}) => {
            const cid = String(clanId || db.data.config.clanId || '').trim();
            const pcode = String(code || db.data.config.sharedBotPairingCode || '').trim();
            if (!cid || !pcode) return { ok: false, error: 'Missing Clan ID or pairing code.' };
            const relayBase = String(db.data.config.telegramRelayUrl || 'https://clanops.wjoshua1984.workers.dev').replace(/\/+$/, '');
            try {
                const u = new URL(`${relayBase}/telegram/pair-status?clanId=${encodeURIComponent(cid)}&code=${encodeURIComponent(pcode)}`);
                const resJson = await new Promise((resolve) => {
                    const req = https.request({ hostname: u.hostname, port: u.port ? Number(u.port) : 443, path: u.pathname + u.search, method: 'GET' }, (res) => {
                        let b = ''; res.on('data', c => b += c);
                        res.on('end', () => { try { resolve(JSON.parse(b)); } catch (_) { resolve({ ok: false }); } });
                    });
                    req.on('error', () => resolve({ ok: false }));
                    req.end();
                });
                if (resJson && resJson.ok && resJson.paired && resJson.chatId) {
                    db.data.config.sharedBotPairedChatId = String(resJson.chatId);
                    if (!db.data.config.telegramChatId) db.data.config.telegramChatId = String(resJson.chatId);
                    db.save();
                }
                return resJson;
            } catch (e) {
                return { ok: false, error: e.message };
            }
        });

        ipcMain.handle('test-send-template', async (event, { templateKey, customText, destination } = {}) => {
            try {
                const dest = (destination && String(destination).trim())
                    || db.data.config.templateDestinations?.[templateKey]
                    || "adminDiagnostics";
                const rawTmpl = customText || db.data.config.templates?.[templateKey] || "Test message";
                const sampleMember = getVerifiedWinningMember();
                const msg = db.renderTemplate(rawTmpl, {
                    clanRank: liveGameState.clanRank,
                    clanPower: liveGameState.clanPower,
                    roundNumber: liveGameState.roundNumber,
                    multiplier: 16,
                    winnerMemberName: sampleMember.name,
                    memberPower: sampleMember.power
                });
                logger.log('Test', `Triggered test send for template "${templateKey}" to "${dest}".`);
                return await sendTelegramMessage(msg, dest);
            } catch (err) {
                logger.log('Test', `ERROR in test-send-template: ${err.message}`, { severity: 'ERROR' });
                return { ok: false, error: err.message };
            }
        });

        ipcMain.handle('open-external-url', (_event, url) => {
            const safeUrl = isAllowedExternalUrl(url);
            if (safeUrl) return shell.openExternal(safeUrl);
            return false;
        });
    }

    return setupIpcHandlers();
}

module.exports = { registerIpcHandlers };
