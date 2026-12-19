/**
 * Scheduled Clan Tasks, GitHub-First OTA Auto-Updater (with 24h Drive Backup) & Legacy Cleanup
 */

const OTA_MANIFEST_DOC_ID = '1T3gcQkY6hH0Abhhpvi1cucZ8blA7fXIDNt_-a7cP1z0';
const OTA_MANIFEST_URL = `https://docs.google.com/document/d/${OTA_MANIFEST_DOC_ID}/export?format=txt`;
const GITHUB_OTA_REPO = 'wjoshua1984/miner-wars-clan-ops';
const DRIVE_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

function cleanupLegacyPatchScripts(appDir, fs, path, logger = null) {
    let removed = 0;
    try {
        if (!appDir || !fs.existsSync(appDir)) return 0;
        const entries = fs.readdirSync(appDir, { withFileTypes: true });
        for (const ent of entries) {
            if (!ent.isFile()) continue;
            if (/^(?:apply_v15.*|audit_script|check_error|patch_.*)\.py$/i.test(ent.name)) {
                try {
                    fs.unlinkSync(path.join(appDir, ent.name));
                    removed++;
                } catch (_) { /* intentionally ignored */ }
            }
        }
        if (removed > 0 && logger && typeof logger.log === 'function') {
            logger.log('Auto-Update', `Cleaned up ${removed} legacy root patch script(s).`);
        }
    } catch (_) { /* intentionally ignored */ }
    return removed;
}

function createSchedulerOtaEngine(deps = {}) {
    const {
        app,
        shell,
        session,
        spawn,
        fs,
        path,
        os,
        db,
        logger,
        liveGameState,
        getMainWindow,
        getGameView,
        setIsQuitting,
        setAvailableOtaUpdate,
        appDir,
        fetchLiveBtcPriceUsd,
        fetchLiveDailySatsPerTH,
        computeClanSoloEconomics,
        buildSoloDailyMessage,
        buildSoloWeeklyMessage,
        fetchBtcNetworkHeartbeatData,
        buildBtcNetworkHeartbeatMessage,
        fetchGmtTokenomicsHeartbeatData,
        buildGmtTokenomicsHeartbeatMessage,
        getConfiguredClanName,
        dispatchRaffleMessage,
        resolveDestination,
        dispatchDailyRecruitmentPost,
        sendTelegramMessage,
        fetchUrlTextWithRedirects,
        downloadFileWithRedirects,
        compareSemver,
        isMandatoryOtaUpdate,
        isTrustedOtaDownloadUrl,
        isValidZipFile,
        verifyZipSha256,
        verifyLicenseWithServer,
        sendInstanceHeartbeat
    } = deps;

    let isAutoUpdating = false;
    let lastFailedUpdateVersion = null;
    let consecutiveManifestFailures = 0;

    function getAutoUpdateAlwaysEnabled() {
        if (typeof db.data?.config?.autoUpdateAlways === 'boolean') return db.data.config.autoUpdateAlways;
        return String(db.data?.config?.clanId || '').trim() === '47806';
    }

    async function fetchPreferredOtaManifestRaw(forceApply = false, nowMs = Date.now()) {
        const parseVer = (txt) => {
            try {
                const m = String(txt || '').replace(/^\uFEFF/, '').trim().match(/\{[\s\S]*\}/);
                return m ? (JSON.parse(m[0]).version || '0.0.0') : '0.0.0';
            } catch (_) { return '0.0.0'; }
        };

        let ghRaw = null;
        const customGhRepo = String(db.data?.config?.githubOtaRepo || GITHUB_OTA_REPO || '').trim();
        if (customGhRepo) {
            try {
                ghRaw = await fetchUrlTextWithRedirects(`https://github.com/${customGhRepo}/releases/latest/download/manifest.json`);
            } catch (_) {
                ghRaw = null;
            }
        }

        // Only poll Google Drive once every 24 hours as a backup (or if explicitly forced & GitHub failed)
        const lastDriveCheck = Number(db.data?.config?.lastDriveOtaCheckAt || 0);
        const driveDue = (nowMs - lastDriveCheck) >= DRIVE_BACKUP_INTERVAL_MS;
        let driveRaw = null;
        if (driveDue || (forceApply && !ghRaw)) {
            try {
                driveRaw = await fetchUrlTextWithRedirects(OTA_MANIFEST_URL);
            } catch (_) {
                driveRaw = null;
            }
            if (db.data && db.data.config) {
                db.data.config.lastDriveOtaCheckAt = nowMs;
                if (typeof db.save === 'function') db.save();
            }
        }

        if (ghRaw && driveRaw) {
            return compareSemver(parseVer(driveRaw), parseVer(ghRaw)) > 0 ? driveRaw : ghRaw;
        }
        return ghRaw || driveRaw;
    }

    function startScheduledTasks() {
        setInterval(async () => {
            const now = new Date();
            const h = String(now.getUTCHours()).padStart(2, '0');
            const m = String(now.getUTCMinutes()).padStart(2, '0');
            const utcTime = `${h}:${m}`;
            const utcDate = now.toISOString().slice(0, 10);
            const targetDailyTime = db.data.config.dailyScheduleTime || "23:50";

            const daily = db.getDailyRecord(utcDate);
            if (utcTime === targetDailyTime && !daily.briefingSent && db.data.config.dailyScheduleEnabled) {
                daily.briefingSent = true;
                db.save();
                const msg = db.renderTemplate('dailyBroadcast', {
                    utcTime,
                    utcDate,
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
                const mainWindow = typeof getMainWindow === 'function' ? getMainWindow() : null;
                if (raffleChanged) {
                    db.save();
                    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                        mainWindow.webContents.send('dashboard-raffles-updated', db.getRaffles());
                    }
                }
            } catch (rafErr) {
                logger.log('Raffle', `Raffle scheduler notice: ${rafErr.message}`);
            }

            if (h === "23" && m === "55" && !daily.recruitmentSent) {
                daily.recruitmentSent = true;
                db.save();
                await dispatchDailyRecruitmentPost();
            }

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

    async function flushGoMiningSessionStorage() {
        try {
            const gameView = typeof getGameView === 'function' ? getGameView() : null;
            const ses = (gameView && gameView.webContents && !gameView.webContents.isDestroyed())
                ? gameView.webContents.session
                : session.fromPartition('persist:gomining_session');
            if (ses && ses.cookies && typeof ses.cookies.flushStore === 'function') {
                await ses.cookies.flushStore();
            }
            if (ses && typeof ses.flushStorageData === 'function') {
                ses.flushStorageData();
            }
        } catch (_) { /* intentionally ignored */ }
    }

    async function checkAndApplyOtaUpdate(forceApply = false) {
        if (isAutoUpdating) return;
        let currentVer = '1.5.22';
        try { currentVer = require('../../package.json').version || currentVer; } catch (_) { /* intentionally ignored */ }

        let manifestFetchPhase = true;
        try {
            let rawText = null;
            let lastFetchErr = null;
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    rawText = await fetchPreferredOtaManifestRaw(forceApply);
                    if (rawText) break;
                    lastFetchErr = new Error('OTA manifest unavailable from GitHub and Drive backup');
                } catch (fe) {
                    lastFetchErr = fe;
                    if (attempt < 2) await new Promise(r => setTimeout(r, 3000));
                }
            }
            if (rawText === null) throw lastFetchErr || new Error('OTA manifest fetch returned null');
            consecutiveManifestFailures = 0;
            manifestFetchPhase = false;
            const cleanJsonText = rawText.replace(/^\uFEFF/, '').trim();
            const jsonMatch = cleanJsonText.match(/\{[\s\S]*\}/);
            if (!jsonMatch) throw new Error('OTA Manifest did not contain valid JSON');
            const manifest = JSON.parse(jsonMatch[0]);

            if (manifest.remoteConfig && typeof manifest.remoteConfig === 'object') {
                global.remoteHotConfig = manifest.remoteConfig;
            }

            const mainWindow = typeof getMainWindow === 'function' ? getMainWindow() : null;
            if (!manifest.version || (!manifest.fileId && !manifest.downloadUrl)) return;
            if (compareSemver(manifest.version, currentVer) <= 0) {
                if (setAvailableOtaUpdate) setAvailableOtaUpdate(null);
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
            const otaInfo = {
                currentVersion: currentVer,
                latestVersion: manifest.version,
                changelog: manifest.changelog || '',
                mandatory,
                autoUpdateAlways: autoAlways,
                updateAvailable: true
            };
            if (setAvailableOtaUpdate) setAvailableOtaUpdate(otaInfo);
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('ota-update-status', otaInfo);
            }

            if (!forceApply && !mandatory && !autoAlways) {
                logger.log('Auto-Update', `Optional update v${manifest.version} available (current: v${currentVer}; <10 versions behind). Waiting for user click.`);
                return otaInfo;
            }
            if (lastFailedUpdateVersion === manifest.version) return;

            isAutoUpdating = true;
            logger.log('Auto-Update', `New MW Desktop release v${manifest.version} detected (current: v${currentVer}). Starting OTA download...`);

            const downloadsDir = path.join(os.homedir(), 'Downloads');
            if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });
            const zipPath = path.join(downloadsDir, 'finding_freedom_desktop.zip');
            try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (_) { /* intentionally ignored */ }

            const directUrl = manifest.downloadUrl || `https://drive.usercontent.google.com/download?id=${manifest.fileId}&export=download&confirm=t`;
            if (!isTrustedOtaDownloadUrl(directUrl)) {
                throw new Error(`Untrusted OTA download URL rejected: ${directUrl}`);
            }
            try {
                await downloadFileWithRedirects(directUrl, zipPath);
            } catch (_) { /* intentionally ignored */ }

            if (!isValidZipFile(zipPath)) {
                try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (_) { /* intentionally ignored */ }
                logger.log('Auto-Update', `Direct download requires session auth. Opening browser to fetch v${manifest.version}...`);
                const fallbackUrl = manifest.downloadUrl || `https://drive.google.com/uc?export=download&id=${manifest.fileId}`;
                if (!isTrustedOtaDownloadUrl(fallbackUrl)) {
                    throw new Error(`Untrusted OTA fallback URL rejected: ${fallbackUrl}`);
                }
                shell.openExternal(fallbackUrl);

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
                try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (_) { /* intentionally ignored */ }
                throw new Error(`OTA zip SHA-256 verification failed for v${manifest.version}.`);
            }

            db.data.pendingUpdateVersion = manifest.version;
            db.data.pendingUpdateChangelog = manifest.changelog || 'Routine stability and telemetry improvements.';
            db.saveNow();
            await flushGoMiningSessionStorage();

            const targetAppDir = appDir || path.resolve(__dirname, '..', '..');
            const batPath = path.join(os.tmpdir(), 'mw_apply_ota_update.bat');
            const runtimeElectronExe = path.join(targetAppDir, 'runtime', 'electron.exe');
            const launchExe = fs.existsSync(runtimeElectronExe) ? runtimeElectronExe : process.execPath;
            const launchArgFlag = fs.existsSync(runtimeElectronExe) ? "-ArgumentList '.' " : '';
            const batContent = [
                '@echo off',
                'ping -n 4 127.0.0.1 >nul',
                `powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${targetAppDir}' -Force"`,
                `if errorlevel 1 (`,
                `  echo Expand-Archive failed > "${path.join(os.tmpdir(), 'mw_ota_error.txt')}"`,
                `) else (`,
                `  del /f /q "${zipPath}"`,
                `)`,
                `if exist "${launchExe}" (`,
                `  powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "Start-Process -FilePath '${launchExe}' ${launchArgFlag}-WorkingDirectory '${targetAppDir}'"`,
                `) else (`,
                `  start "" /MIN /D "${targetAppDir}" cmd /c start_desktop.bat`,
                `)`,
                'exit /b 0'
            ].join('\r\n');

            fs.writeFileSync(batPath, batContent, 'utf8');
            logger.log('Auto-Update', `Applying v${manifest.version} and restarting MW Desktop...`);

            if (setIsQuitting) setIsQuitting(true);
            spawn('cmd.exe', ['/c', batPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
            setTimeout(() => { app.quit(); }, 500);

        } catch (err) {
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

    function startAutoUpdater() {
        let currentVer = '1.5.22';
        try { currentVer = require('../../package.json').version || currentVer; } catch (_) { /* intentionally ignored */ }

        // One-time local cleanup of legacy root *.py patch scripts
        const targetAppDir = appDir || path.resolve(__dirname, '..', '..');
        cleanupLegacyPatchScripts(targetAppDir, fs, path, logger);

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
            } catch (_) { /* intentionally ignored */ }
        }, 6000);

        setTimeout(() => { verifyLicenseWithServer().then(() => sendInstanceHeartbeat()); }, 10000);
        setInterval(() => { sendInstanceHeartbeat(); flushGoMiningSessionStorage(); }, 5 * 60 * 1000);
        setInterval(() => { verifyLicenseWithServer(); }, 6 * 60 * 60 * 1000);

        setTimeout(checkAndApplyOtaUpdate, 45000);
        setInterval(checkAndApplyOtaUpdate, 15 * 60 * 1000);
    }

    return {
        startScheduledTasks,
        getAutoUpdateAlwaysEnabled,
        fetchPreferredOtaManifestRaw,
        checkAndApplyOtaUpdate,
        flushGoMiningSessionStorage,
        startAutoUpdater
    };
}

module.exports = {
    OTA_MANIFEST_DOC_ID,
    OTA_MANIFEST_URL,
    GITHUB_OTA_REPO,
    DRIVE_BACKUP_INTERVAL_MS,
    cleanupLegacyPatchScripts,
    createSchedulerOtaEngine
};
