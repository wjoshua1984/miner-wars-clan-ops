/**
 * Finding Freedom Desktop - Dashboard UI Controller (renderer.js)
 * v1.0.6: Dynamic Poisson multiplier scaling, real-time live game telemetry,
 * instant Telegram live preview card, and auto-delete lifespan settings.
 */

document.addEventListener('DOMContentLoaded', async () => {
    const esc = (str) => String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    let currentConfig = null;
    let currentTemplateKey = "multiplier";

    // 1. Hoisted DOM Elements
    const tmplSelect = document.getElementById('activeTemplateKeySelect');
    const tmplDest = document.getElementById('activeTemplateDestInput') || document.getElementById('activeTemplateDestSelect');
    const tmplEditor = document.getElementById('activeTemplateTextarea');
    const previewEl = document.getElementById('templatePreviewRender');
    const badgeEl = document.getElementById('previewTargetBadge');
    const autoDeleteCb = document.getElementById('autoDeleteMultipliersInput');
    const expirationInput = document.getElementById('expirationMinutesInput');

    // Comprehensive Context Data for Live Telegram Preview
    const SAMPLE_DATA = {
        multiplier: "8",
        roundNumber: "975,115",
        nextRoundNumber: "975,116",
        blockId: "1,890,320",
        clanName: "",
        clanRank: "28",
        leagueName: "Dune XXVII",
        leagueId: "9",
        clanSize: "5",
        clanPower: "8,634.82 TH/s",
        expirationMinutes: "15",
        winnerClanId: "",
        winnerMemberName: "DCmining@WAGREBORN",
        memberName: "DCmining@WAGREBORN",
        memberId: "dcminingwagreborn",
        memberPower: "5,651.12 TH/s",
        memberEfficiency: "32.08 W/TH",
        utcTime: "00:00",
        utcDate: "2026-11-09",
        weekStartDate: "2026-11-03",
        weekEndDate: "2026-11-10",
        blocksWonToday: "0",
        blocksWonWeek: "0",
        miningUrl: "https://app.gomining.com/miner-wars/mining",
        upgradeDetails: "⚡ <b>Hashrate Boost:</b> 286.00 TH ➔ <b>286.88 TH</b> (+0.88 TH/s)",
        topContributorsToday: "<i>No clan blocks won yet today — hunting in Dune XXVII! 🎯</i>",
        topContributorsWeek: "<i>No clan blocks won yet this cycle — let's strike gold! ⛏️</i>",
        lowestContributorsWeek: "1. <b>Lucath3fish</b> (8.89 TH/s) — <b>0 blocks won</b>\n2. <b>383woohoo383</b> (12.03 TH/s) — <b>0 blocks won</b>\n3. <b>Omar was</b> (18.47 TH/s) — <b>0 blocks won</b>\n4. <b>Caspr</b> (286.88 TH/s) — <b>0 blocks won</b>\n5. <b>DCmining@WAGREBORN</b> (5,651.12 TH/s) — <b>0 blocks won</b>",
    };

    function getEffectiveCustomChannels(cfg) {
        if (Array.isArray(cfg?.customChannels) && cfg.customChannels.length > 0) {
            return cfg.customChannels;
        }
        const seeded = [];
        if (cfg?.channelMinerWars) seeded.push({ id: 'minerWarsUpdates', name: 'Miner Wars Updates', url: cfg.channelMinerWars });
        if (cfg?.channelGeneralChat) seeded.push({ id: 'generalChat', name: 'General Chat', url: cfg.channelGeneralChat });
        if (cfg?.channelWarzone) seeded.push({ id: 'warzone', name: 'WARZONE', url: cfg.channelWarzone });
        if (cfg?.channelSoloEarnings) seeded.push({ id: 'soloEarnings', name: 'Daily Solo Estimated Earnings Report', url: cfg.channelSoloEarnings });
        if (cfg?.channelRaffle) seeded.push({ id: 'raffle', name: 'Raffle Channel', url: cfg.channelRaffle });
        if (seeded.length === 0) {
            seeded.push({ id: 'minerWarsUpdates', name: 'Miner Wars Updates', url: '' });
        }
        return seeded;
    }

    function formatDestinationLabel(destKey, cfg) {
        const raw = String(destKey || '').trim();
        if (!raw) return 'Default Paired Chat';
        if (raw === 'adminDiagnostics') return 'Admin Diagnostics Channel';
        const channels = getEffectiveCustomChannels(cfg || {});
        const matched = channels.find(ch =>
            ch && (ch.id === raw || (ch.name && ch.name.trim().toLowerCase() === raw.toLowerCase()) || (ch.url && ch.url.trim() === raw))
        );
        if (matched) {
            const topicMatch = String(matched.url || '').match(/\/(\d+)$/);
            return topicMatch ? `${matched.name} (Topic #${topicMatch[1]})` : (matched.name || matched.url);
        }
        const tmeTopic = raw.match(/t\.me\/(?:c\/)?[^/]+\/(\d+)/i);
        if (tmeTopic) return `${raw} (Topic #${tmeTopic[1]})`;
        if (raw === 'minerWarsUpdates') return 'Miner Wars Updates';
        if (raw === 'generalChat') return 'General Chat';
        if (raw === 'warzone') return 'WARZONE';
        if (raw === 'soloEarnings') return 'Daily Solo Estimated Earnings Report';
        if (raw === 'raffle') return 'Raffle Channel';
        return raw;
    }

    function refreshChannelDropdowns(channels) {
        const list = Array.isArray(channels) ? channels : [];
        const datalist = document.getElementById('templateDestPresets');
        if (datalist) {
            datalist.innerHTML = '';
            list.forEach(ch => {
                if (!ch || (!ch.name && !ch.url)) return;
                const opt = document.createElement('option');
                opt.value = ch.url || ch.name;
                opt.label = ch.name ? `${ch.name}${ch.url ? ' — ' + ch.url : ''}` : ch.url;
                datalist.appendChild(opt);
            });
            const adminOpt = document.createElement('option');
            adminOpt.value = 'adminDiagnostics';
            adminOpt.label = 'Admin Diagnostics Channel';
            datalist.appendChild(adminOpt);
        }
        const testSel = document.getElementById('testChannelSelect');
        if (testSel) {
            const prev = testSel.value;
            testSel.innerHTML = '';
            list.forEach(ch => {
                if (!ch || !ch.url) return;
                const opt = document.createElement('option');
                opt.value = ch.url;
                opt.textContent = `Test: ${ch.name || ch.url}`;
                testSel.appendChild(opt);
            });
            const adminOpt = document.createElement('option');
            adminOpt.value = 'adminDiagnostics';
            adminOpt.textContent = 'Test: Admin Diagnostics Channel';
            testSel.appendChild(adminOpt);
            if (prev && Array.from(testSel.options).some(o => o.value === prev)) {
                testSel.value = prev;
            }
        }
    }

    function addCustomChannelRow(ch = { id: '', name: '', url: '' }) {
        const container = document.getElementById('customChannelsList');
        if (!container) return;
        const row = document.createElement('div');
        row.className = 'custom-channel-row';
        row.dataset.channelId = ch.id || ('ch_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        row.style.cssText = 'display:grid; grid-template-columns: 1fr 1.4fr 32px; gap:8px; align-items:center;';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'form-input custom-channel-name';
        nameInput.placeholder = 'Channel Name (e.g. WARZONE)';
        nameInput.value = ch.name || '';

        const urlInput = document.createElement('input');
        urlInput.type = 'text';
        urlInput.className = 'form-input custom-channel-url';
        urlInput.placeholder = 't.me/Group/Topic, @channel, or -100...';
        urlInput.value = ch.url || '';

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-secondary';
        delBtn.textContent = '✕';
        delBtn.title = 'Remove channel';
        delBtn.style.cssText = 'padding:6px 0; text-align:center;';
        delBtn.addEventListener('click', () => {
            row.remove();
            refreshChannelDropdowns(collectCustomChannelsFromDOM());
            updateTelegramPreview();
        });

        row.appendChild(nameInput);
        row.appendChild(urlInput);
        row.appendChild(delBtn);
        container.appendChild(row);
    }

    function collectCustomChannelsFromDOM() {
        const rows = document.querySelectorAll('#customChannelsList .custom-channel-row');
        const result = [];
        rows.forEach(row => {
            const name = row.querySelector('.custom-channel-name')?.value?.trim() || '';
            const url = row.querySelector('.custom-channel-url')?.value?.trim() || '';
            if (name || url) {
                result.push({
                    id: row.dataset.channelId || ('ch_' + result.length),
                    name: name || url,
                    url
                });
            }
        });
        return result;
    }

    function renderCustomChannelsList(cfg) {
        const container = document.getElementById('customChannelsList');
        if (!container) return;
        container.innerHTML = '';
        const channels = getEffectiveCustomChannels(cfg);
        channels.forEach(ch => addCustomChannelRow(ch));
        refreshChannelDropdowns(channels);
    }

    function updateTelegramPreview() {
        if (!previewEl) return;
        const rawTemplate = (tmplEditor ? tmplEditor.value : "") || currentConfig?.templates?.[currentTemplateKey] || "";
        const destKey = tmplDest ? tmplDest.value : "minerWarsUpdates";

        document.querySelectorAll('.mult-alert-cb').forEach(cb => {
        cb.addEventListener('change', async () => {
            if (!currentConfig) return;
            currentConfig.selectedMultipliers = Array.from(document.querySelectorAll('.mult-alert-cb'))
                .filter(c => c.checked)
                .map(c => parseInt(c.value, 10));
            await window.electronAPI.saveConfig(currentConfig);
            showToast(`Monitored Multipliers: ${currentConfig.selectedMultipliers.map(m => m + 'x').join(', ') || 'None'}`);
        });
    });

    if (expirationInput) { SAMPLE_DATA.expirationMinutes = expirationInput.value || "15"; }
        const destLabel = formatDestinationLabel(destKey, currentConfig);
        if (badgeEl) badgeEl.textContent = `Destination: ${destLabel}`;

        if (!rawTemplate) {
            previewEl.innerHTML = '<span style="color: #848E9C; font-style: italic;">No template selected...</span>';
            return;
        }

        let rendered = rawTemplate;
        for (const [k, v] of Object.entries(SAMPLE_DATA)) {
            rendered = rendered.split(`{${k}}`).join(v);
        }

        rendered = rendered.replace(/\\n/g, '<br>').replace(/\n/g, '<br>');
        previewEl.innerHTML = rendered;
    }

    // 2. Tab Switching Controller
    const navTabs = document.querySelectorAll('.nav-tab');
    const tabPanes = document.querySelectorAll('.tab-pane');

    navTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const targetId = tab.getAttribute('data-tab');
            activateTab(targetId);
        });
    });

    let logRefreshInterval = null;
    let activeTabId = document.querySelector('.nav-tab.active')?.getAttribute('data-tab') || 'tab-game';
    let lastBlocksSig = '';
    function activateTab(tabId) {
        activeTabId = tabId;
        navTabs.forEach(t => t.classList.toggle('active', t.getAttribute('data-tab') === tabId));
        tabPanes.forEach(p => p.classList.toggle('active', p.id === tabId));

        if (window.electronAPI && typeof window.electronAPI.switchTab === 'function') {
            window.electronAPI.switchTab(tabId);
        }

        if (tabId === 'tab-diagnostics') {
            loadRunningLogs();
            if (typeof loadGithubIssues === 'function') loadGithubIssues(false);
            if (!logRefreshInterval) {
                logRefreshInterval = setInterval(loadRunningLogs, 3000);
            }
        } else {
            if (logRefreshInterval) {
                clearInterval(logRefreshInterval);
                logRefreshInterval = null;
            }
        }
    }

    // 3. Clock & Header Status
    function updateClock() {
        const now = new Date();
        const h = String(now.getUTCHours()).padStart(2, '0');
        const m = String(now.getUTCMinutes()).padStart(2, '0');
        const s = String(now.getUTCSeconds()).padStart(2, '0');
        const clockEl = document.getElementById('headerUtcClock');
        if (clockEl) clockEl.textContent = `${h}:${m}:${s} UTC`;
    }
    setInterval(updateClock, 1000);
    updateClock();

    // Live Active Round Timer is synced directly from liveGameState.roundTimer (no fake local countdown)

    // Continuous 1.5s Fail-Safe Poller for Live Status Strip (Rank, Round, Multiplier)
    setInterval(async () => {
        if (window.electronAPI && typeof window.electronAPI.getLiveGameStatus === 'function') {
            try {
                const live = await window.electronAPI.getLiveGameStatus();
                updateTelemetryUI(live);
            } catch(e) { /* intentionally ignored */ }
        }
    }, 1500);

    // 4. Telemetry UI Updater (Synced with Telegram Live Arena Dashboard)
    function updateTelemetryUI(data) {
        if (!data) return;
        const snap = data.arenaIntel || null;
        if (data.roundNumber) {
            const rEl = document.getElementById('headerRound');
            if (rEl) rEl.textContent = `Round #${data.roundNumber.toLocaleString()}`;
        }
        if (data.multiplier !== undefined && data.multiplier !== null) {
            const m = parseInt(data.multiplier, 10) || 1;
            const mEl = document.getElementById('headerMult');
            if (mEl) mEl.textContent = `${m}x Multiplier`;
            const pNum = parseFloat(String(data.clanPower || "8395.50").replace(/[^0-9.]/g, '')) || 8395.50;
            computePoissonOdds(pNum, m);
        }
        if (data.leagueTotalTH) { cachedLeagueTotalTH = data.leagueTotalTH; }
        if (data.clanPower) {
            const wp = document.getElementById('weeklyPower');
            if (wp) wp.textContent = data.clanPower;
            const op = document.getElementById('oddsEffectivePower');
            if (op) op.textContent = data.clanPower;
        }
        const loPill = document.getElementById('headerLoggedOutPill');
        if (loPill) {
            loPill.style.display = data.isLoggedOut ? 'inline-flex' : 'none';
            if (!loPill.dataset.wired) {
                loPill.dataset.wired = '1';
                loPill.addEventListener('click', () => {
                    const gameTabBtn = document.querySelector('.nav-tab[data-tab="tab-game"]');
                    if (gameTabBtn) gameTabBtn.click();
                });
            }
        }
        if (data.clanRank) {
            const rkEl = document.getElementById('headerRank');
            if (rkEl) rkEl.textContent = `Rank #${data.clanRank}`;
        }
        if (data.leagueName || data.clanRank) {
            const wl = document.getElementById('weeklyLeague');
            const lName = data.leagueName || "Horizon VI";
            const rVal = data.clanRank || 8;
            if (wl) wl.textContent = `${lName} (#${rVal})`;
        }

        const m = snap ? snap.multiplier : (parseInt(data.multiplier, 10) || 1);
        const goEl = document.getElementById('liveGameOdds');
        if (goEl) {
            if (snap) {
                goEl.textContent = snap.gameOddsCompact;
            } else if (data.gameOdds !== null && data.gameOdds !== undefined && data.gameOdds > 0) {
                goEl.textContent = `${Number(data.gameOdds).toFixed(1)}%`;
            }
        }

        const loEl = document.getElementById('liveLearnedOdds');
        if (loEl) {
            if (snap) {
                loEl.textContent = snap.learnedOddsCompact;
            } else if (data.learnedOdds !== null && data.learnedOdds !== undefined && data.learnedOdds > 0) {
                loEl.textContent = `${Number(data.learnedOdds).toFixed(1)}%`;
            }
        }

        const loCapEl = document.getElementById('liveLearnedCaption');
        if (loCapEl) loCapEl.textContent = `🧠 vs ${m}x Pool`;

        const scopeBadge = document.getElementById('poolScopeBadge');
        if (scopeBadge && snap) scopeBadge.textContent = `${m}x • ${snap.poolScopeLabel}`;

        // Render 10-block sweet-spot progress bar
        const barBlocksEl = document.getElementById('sweetSpotBarBlocks');
        const barLabelEl = document.getElementById('sweetSpotBarLabel');
        if (barBlocksEl && snap) {
            const fillHex = snap.fillColor === 'red' ? '#F6465D' : (snap.fillColor === 'yellow' ? '#F7931A' : '#0ECB81');
            let html = '';
            for (let i = 0; i < 10; i++) {
                const bg = i < snap.filledCount ? fillHex : '#1E2329';
                const border = i < snap.filledCount ? fillHex : '#2B313A';
                html += `<span style="display:inline-block;width:16px;height:14px;border-radius:3px;background:${bg};border:1px solid ${border};"></span>`;
            }
            barBlocksEl.innerHTML = html;
            if (barLabelEl) barLabelEl.textContent = `${snap.barLabelPct} / 100%`;
        }

        // Render Pool Pace
        const paceEl = document.getElementById('poolPaceLine');
        if (paceEl && snap && snap.poolPace) {
            const p = snap.poolPace;
            const paceColor = p.color === 'red' ? '#F6465D' : (p.color === 'gold' ? '#F7931A' : (p.color === 'green' ? '#0ECB81' : '#848E9C'));
            paceEl.innerHTML = `<span>${p.emoji}</span><span><strong style="color:#EAECEF;">Pool Pace:</strong> <span style="color:${paceColor};">${p.text}</span></span>`;
        }

        const pNumForAdv = parseFloat(String(data.clanPower || "8395.50").replace(/[^0-9.]/g, '')) || 8395.50;
        const livePpsForAdv = snap ? snap.livePps : ((data.clanPps && data.clanPps > 50000) ? data.clanPps : Math.round(pNumForAdv * 31.25));
        const ppsEl = document.getElementById('oddsLivePps');
        if (ppsEl) {
            ppsEl.textContent = snap
                ? `${snap.livePpsCompact} PPS (Target: ${snap.targetPpsCompact})`
                : `${Number(livePpsForAdv).toLocaleString()} PPS`;
        }

        const estPoolEl = document.getElementById('oddsEstPool');
        if (estPoolEl && snap) {
            estPoolEl.textContent = `${snap.estPoolCompact} PPS (${snap.estPool.toLocaleString()})`;
        }

        const rtEl = document.getElementById('oddsRoundTimer');
        if (rtEl && (snap ? snap.roundTimer : data.roundTimer)) {
            const timerBase = snap ? snap.roundTimer : data.roundTimer;
            const meta = snap && snap.timerMetaPlain ? ` (${snap.timerMetaPlain})` : '';
            rtEl.textContent = `${timerBase}${meta}`;
        }

        if (typeof updateSpellTimingAdvisor === 'function') {
            updateSpellTimingAdvisor(m, pNumForAdv, livePpsForAdv, cachedLeagueTotalTH, data.estLeaguePoolPps, data.learnedPoolSource, data.winnerSweetSpot, snap);
        }
        if (typeof updateTacticalEdgeCard === 'function' && snap && snap.tacticalEdge) {
            updateTacticalEdgeCard(snap.tacticalEdge);
        }
    }

    function updateTacticalEdgeCard(te) {
        if (!te) return;
        const colorMap = { green: '#0ECB81', gold: '#F7931A', red: '#F6465D', purple: '#A78BFA', muted: '#EAECEF' };

        // 1. Power vs Instant
        const tPhase = document.getElementById('teTimingPhaseBadge');
        const tRec = document.getElementById('teTimingRec');
        const tDesc = document.getElementById('teTimingDesc');
        if (tPhase) tPhase.textContent = te.timingSplit.phase;
        if (tRec) {
            tRec.textContent = te.timingSplit.rec;
            tRec.style.color = colorMap[te.timingSplit.color] || '#0ECB81';
        }
        if (tDesc) tDesc.textContent = te.timingSplit.desc;

        // 2. Clan Pile-On
        const pBadge = document.getElementById('tePileOnBadge');
        const pVal = document.getElementById('tePileOnVal');
        const pDesc = document.getElementById('tePileOnDesc');
        if (pBadge) {
            pBadge.textContent = `${te.pileOn.count} Boosting`;
            pBadge.className = te.pileOn.count >= 2 ? 'badge badge-green' : (te.pileOn.count === 1 ? 'badge badge-gold' : 'badge');
        }
        if (pVal) {
            pVal.textContent = te.pileOn.label;
            pVal.style.color = colorMap[te.pileOn.color] || '#EAECEF';
        }
        if (pDesc) pDesc.textContent = te.pileOn.desc;

        // 3. Post-Whale Hangover
        const wHdr = document.getElementById('teHeaderWhaleBadge');
        const wAgo = document.getElementById('teWhaleAgoBadge');
        const wVal = document.getElementById('teWhaleVal');
        const wDesc = document.getElementById('teWhaleDesc');
        if (wHdr) {
            wHdr.textContent = te.whaleHangover.isCooldown ? 'Post-Whale Cooldown' : 'Normal Pool Cycle';
            wHdr.className = te.whaleHangover.isCooldown ? 'badge badge-purple' : 'badge';
        }
        if (wAgo) wAgo.textContent = te.whaleHangover.roundsAgo !== null ? `${te.whaleHangover.roundsAgo}R Ago` : 'Tracking';
        if (wVal) {
            wVal.textContent = te.whaleHangover.label;
            wVal.style.color = colorMap[te.whaleHangover.color] || '#EAECEF';
        }
        if (wDesc) wDesc.textContent = te.whaleHangover.desc;

        // 4. Boosted vs Conserve ROI table
        const roiBody = document.getElementById('teRoiTableBody');
        if (roiBody && te.roi && Array.isArray(te.roi.rows)) {
            const fmtB = (b) => b.total > 0 ? `${b.pct}% (${b.wins}W/${b.total}R)` : `— (0W/0R)`;
            roiBody.innerHTML = te.roi.rows.map(r => {
                const vColor = r.verdict.includes('Boost') || r.verdict.includes('Strike') ? '#0ECB81' : '#848E9C';
                return `<tr style="border-bottom: 1px solid rgba(43,49,58,0.55);">
                    <td style="padding: 6px; font-weight: 700;">${r.multLabel}</td>
                    <td style="padding: 6px; color: ${r.boosted.total > 0 ? '#0ECB81' : '#848E9C'};">${fmtB(r.boosted)}</td>
                    <td style="padding: 6px; color: #EAECEF;">${fmtB(r.conserve)}</td>
                    <td style="padding: 6px; color: ${vColor}; font-weight: 600;">${r.verdict}</td>
                </tr>`;
            }).join('');
        }

        // 5. 24h UTC Pool Heatmap
        const hmGrid = document.getElementById('teHeatmapGrid');
        const hmNow = document.getElementById('teHeatmapNow');
        const hmSum = document.getElementById('teHeatmapSummary');
        if (hmNow && te.heatmap) {
            hmNow.innerHTML = `Now: <strong style="color:#EAECEF;">${String(te.heatmap.currentHour).padStart(2, '0')}:00 UTC</strong>`;
        }
        if (hmSum && te.heatmap) {
            hmSum.innerHTML = `Best: <strong style="color:#0ECB81;">${te.heatmap.bestLabel}</strong> • Peak: <strong style="color:#F6465D;">${te.heatmap.peakLabel}</strong>`;
        }
        if (hmGrid && te.heatmap && Array.isArray(te.heatmap.hours)) {
            hmGrid.innerHTML = te.heatmap.hours.map(h => {
                const bg = h.tier === 'quiet' ? 'rgba(14,203,129,0.25)' : (h.tier === 'mid' ? 'rgba(247,147,26,0.22)' : (h.tier === 'whale' ? 'rgba(246,70,93,0.24)' : '#181A20'));
                const bd = h.tier === 'quiet' ? 'rgba(14,203,129,0.45)' : (h.tier === 'mid' ? 'rgba(247,147,26,0.4)' : (h.tier === 'whale' ? 'rgba(246,70,93,0.45)' : 'rgba(255,255,255,0.06)'));
                const fg = h.tier === 'quiet' ? '#0ECB81' : (h.tier === 'mid' ? '#F7931A' : (h.tier === 'whale' ? '#F6465D' : '#5E6673'));
                const isNow = h.hour === te.heatmap.currentHour ? 'outline:2px solid #EAECEF;outline-offset:1px;' : '';
                const tip = h.count > 0 ? `${String(h.hour).padStart(2,'0')}:00 UTC • Avg ${(h.avgPoolPps/1e6).toFixed(1)}M PPS (${h.count}R)` : `${String(h.hour).padStart(2,'0')}:00 UTC • Collecting`;
                return `<div title="${tip}" style="height:30px;border-radius:4px;display:flex;align-items:flex-end;justify-content:center;font-size:10px;font-weight:700;padding-bottom:3px;background:${bg};border:1px solid ${bd};color:${fg};${isNow}">${String(h.hour).padStart(2,'0')}</div>`;
            }).join('');
        }
    }

    // 5. Load Initial Data
    async function refreshAllDashboardData() {
        if (!window.electronAPI) return;

        try {
            currentConfig = await window.electronAPI.getConfig();
            populateConfigFields(currentConfig);
            if (typeof window.electronAPI.getLicenseStatus === 'function') {
                renderLicenseUi(await window.electronAPI.getLicenseStatus());
            }

            // Fetch live runtime state immediately
            if (typeof window.electronAPI.getLiveGameStatus === 'function') {
                const live = await window.electronAPI.getLiveGameStatus();
                updateTelemetryUI(live);
            }

            await refreshWeeklyTopContributors();
            const roster = await window.electronAPI.getRoster();
            renderRosterTable(roster);

            const upgrades = await window.electronAPI.getUpgradeHistory();
            renderUpgradeHistory(upgrades);

            const daily = await window.electronAPI.getDailyLedger();
            const weekly = await window.electronAPI.getWeeklyLedger();
            renderLedgers(daily, weekly);

            const multHistory = await window.electronAPI.getMultiplierHistory();
            renderMultiplierHistory(multHistory);

            if (typeof window.electronAPI.getBlockHistory === 'function') {
                const blocks = await window.electronAPI.getBlockHistory();
                renderBlockHistory(blocks);
            }

            const diag = await window.electronAPI.getDiagnostics();
            renderDiagnostics(diag);
            await updateAlertStats();
        } catch (e) {
            console.error("[Dashboard Load Error]", e);
        }
    }

    function renderLicenseUi(status) {
        const badge = document.getElementById('licenseTierBadge');
        const hint = document.getElementById('licenseStatusHint');
        const tier = String(status?.tier || 'free').toUpperCase();
        if (badge) {
            badge.textContent = status?.grandfathered ? `${tier} (FOUNDING CLAN)` : tier;
            badge.style.color = tier === 'FREE' ? '#F0B90B' : '#0ECB81';
        }
        if (hint) {
            if (tier === 'PRO') {
                hint.textContent = status?.grandfathered
                    ? 'Pro unlocked (Founding Clan): 1x–256x+, Live Telegram Dashboard, Full Two-Tier Raffles.'
                    : `Pro active${status?.expiresAt ? ' until ' + status.expiresAt.slice(0, 10) : ''}: all multipliers, Live Telegram Dashboard, Full Raffles.`;
            } else if (tier === 'PROMO') {
                hint.textContent = `Promo active${status?.expiresAt ? ' until ' + status.expiresAt.slice(0, 10) : ''}: Pro features unlocked with Partner Spotlight footers.`;
            } else if (tier === 'HYBRID') {
                hint.textContent = `Hybrid active${status?.expiresAt ? ' until ' + status.expiresAt.slice(0, 10) : ''}: up to 32x, Live Telegram Dashboard, Weekly MVP Raffle.`;
            } else {
                hint.textContent = 'Freemium: 1x–8x alerts, Desktop Arena, Partner Spotlight footers.';
            }
        }
    }

    function populateConfigFields(cfg) {
        const brandEl = document.getElementById('headerBrandTitle');
        if (brandEl && cfg?.clanName) brandEl.textContent = cfg.clanName;
        const licIn = document.getElementById('licenseKeyInput');
        if (licIn) licIn.value = cfg?.licenseKey || '';
        const refIn = document.getElementById('clanReferralUrlInput');
        if (refIn) refIn.value = cfg?.clanReferralUrl || '';
        if (!cfg) return;
        if (document.getElementById('clanNameInput')) document.getElementById('clanNameInput').value = cfg.clanName || '';
        if (document.getElementById('clanIdInput')) document.getElementById('clanIdInput').value = cfg.clanId || '';
        if (document.getElementById('telegramModeSelect')) {
            document.getElementById('telegramModeSelect').value = cfg.telegramMode || 'custom';
            updateTelegramModeUI(cfg);
        }
        if (document.getElementById('botTokenInput')) document.getElementById('botTokenInput').value = cfg.telegramBotToken || '';
        if (document.getElementById('adminChatInput')) document.getElementById('adminChatInput').value = cfg.adminChatId || '';
        if (document.getElementById('evBlockGmt1xInput')) document.getElementById('evBlockGmt1xInput').value = cfg.evBlockGmt1x ?? 10;
        if (document.getElementById('evGmtPer1mPpsInput')) document.getElementById('evGmtPer1mPpsInput').value = cfg.evGmtPer1mPps ?? 1.5;
        renderCustomChannelsList(cfg);
        if (document.getElementById('raffleTopicInput')) document.getElementById('raffleTopicInput').value = cfg.channelRaffle || '';
        if (document.getElementById('tmplRaffleOpening')) document.getElementById('tmplRaffleOpening').value = cfg.templates?.raffleOpening || '';
        if (document.getElementById('tmplRaffleDaily')) document.getElementById('tmplRaffleDaily').value = cfg.templates?.raffleDailyProgress || '';
        if (document.getElementById('tmplRaffleWeekly')) document.getElementById('tmplRaffleWeekly').value = cfg.templates?.raffleWeeklyProgress || '';
        if (document.getElementById('tmplRaffleWinners')) document.getElementById('tmplRaffleWinners').value = cfg.templates?.raffleWinners || '';

        if (autoDeleteCb) autoDeleteCb.checked = cfg.autoDeleteMultipliers !== undefined ? !!cfg.autoDeleteMultipliers : true;
        if (expirationInput) expirationInput.value = cfg.expirationMinutes || 15;
    if (document.getElementById('dailyScheduleTimeInput')) document.getElementById('dailyScheduleTimeInput').value = cfg.dailyScheduleTime || '23:50';

        if (tmplSelect) tmplSelect.value = currentTemplateKey;
        if (tmplEditor) tmplEditor.value = cfg.templates?.[currentTemplateKey] || '';
        const dest = cfg.templateDestinations?.[currentTemplateKey] || (['lowestContributors', 'blockEquity', 'recruitmentPost'].includes(currentTemplateKey) ? 'adminDiagnostics' : (['btcNetworkHeartbeat', 'gmtTokenomicsHeartbeat'].includes(currentTemplateKey) ? 'generalChat' : (['soloDailyEstimate', 'soloWeeklyEstimate'].includes(currentTemplateKey) ? 'soloEarnings' : 'minerWarsUpdates')));
        if (tmplDest) tmplDest.value = dest;

        updateTelegramPreview();
    }

    let cachedWeeklyTopContributors = {};
    let cachedLeagueTotalTH = null;
    async function refreshWeeklyTopContributors() {
        try {
            if (window.electronAPI && typeof window.electronAPI.getWeeklyLedger === 'function') {
                const wk = await window.electronAPI.getWeeklyLedger();
                if (wk && wk.topContributors) cachedWeeklyTopContributors = wk.topContributors;
            }
        } catch(e) { /* intentionally ignored */ }
    }

    function renderRosterTable(roster) {
        const tbody = document.getElementById('rosterTableBody');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!roster) return;

        const miners = Object.values(roster).sort((a, b) => (parseFloat(b.power) || 0) - (parseFloat(a.power) || 0));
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

        const avgEff = effPowerSum > 0 ? (weightedEffSum / effPowerSum).toFixed(2) : null;
        const titleEl = document.getElementById('rosterCardTitle');
        if (titleEl) {
            const cLabel = (currentConfig && currentConfig.clanName) ? currentConfig.clanName : 'Clan';
            titleEl.textContent = `👥 Verified ${cLabel} Roster (${miners.length} Members • ${totalPower.toLocaleString(undefined, { minimumFractionDigits: 2 })} TH/s${avgEff ? ' • ' + avgEff + ' W/TH Avg' : ''})`;
        }

        // League-pool 1x round gross estimate: ~102,000 league TH * 42 sats/TH/day * 7 days / 2,000 cycle multiplier weight
        const estLeagueTH = (cachedLeagueTotalTH && cachedLeagueTotalTH > totalPower) ? cachedLeagueTotalTH : Math.max(totalPower * 70, 600000);
        const netPerTHPer1x = 0.0627 * (estLeagueTH / 102000);
        const distributableSats = Math.round(totalPower * netPerTHPer1x);

        const normContributors = {};
        Object.entries(cachedWeeklyTopContributors || {}).forEach(([k, v]) => {
            const nk = String(k || '').trim().toLowerCase();
            if (nk) normContributors[nk] = (normContributors[nk] || 0) + (Number(v) || 0);
        });

        miners.forEach(miner => {
            const power = parseFloat(miner.power) || 0;
            const pct = totalPower > 0 ? (power / totalPower) : 0;
            const share = (pct * 100).toFixed(2);
            const estSats = Math.round(distributableSats * pct);
            const mvpWins = normContributors[String(miner.name || '').trim().toLowerCase()] || 0;
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${esc(miner.name)}</strong></td>
                <td><strong class="text-green">${power.toLocaleString(undefined, { minimumFractionDigits: 2 })} TH/s</strong></td>
                <td>${miner.efficiency ? esc(miner.efficiency.toFixed(2)) + ' W/TH' : 'Optimized'}</td>
                <td>${share}%</td>
                <td>~${estSats.toLocaleString()} sats</td>
                <td>${mvpWins > 0 ? '<span class="badge badge-gold">🏆 ' + mvpWins + '</span>' : '0'}</td>
                <td>${esc(miner.joinDate || 'Oct 2026')}</td>
                <td><span class="badge badge-green">Active</span></td>
            `;
            tbody.appendChild(tr);
        });

        const oddsPow = document.getElementById('oddsEffectivePower');
        if (oddsPow) oddsPow.textContent = `${totalPower.toFixed(2)} TH/s`;
        computePoissonOdds(totalPower, 1);
    }

    function renderUpgradeHistory(upgrades) {
        const tbody = document.getElementById('upgradeHistoryBody');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!Array.isArray(upgrades) || !upgrades.length) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#848E9C;">No upgrades recorded in current cycle.</td></tr>';
            return;
        }

        upgrades.slice(0, 10).forEach(u => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${esc(String(u.timestamp || '').replace('T', ' ').slice(0, 19))}</td>
                <td><strong>${esc(u.member)}</strong></td>
                <td>${u.oldPower} TH</td>
                <td><strong class="text-green">${u.newPower} TH</strong></td>
                <td><span class="badge badge-green">+${u.diff} TH/s</span></td>
                <td><span class="badge badge-gold">Delivered</span></td>
            `;
            tbody.appendChild(tr);
        });
    }

    async function renderLedgers(daily, weekly) {
        if (daily) {
            const b = document.getElementById('dailyBlocksWon');
            const r = document.getElementById('dailyRoundsPlayed');
            const h = document.getElementById('dailyHighMults');
            if (b) b.textContent = daily.blocksWon || 0;
            if (r) r.textContent = daily.roundsPlayed || 0;
            let highCount = 0;
            Object.values(daily.multipliers || {}).forEach(c => highCount += c);
            if (h) h.textContent = highCount;
        }

        if (weekly) {
            const wb = document.getElementById('weeklyBlocksWon');
            const wl = document.getElementById('weeklyLeague');
            if (wb) {
                let wWon = weekly.blocksWon || 0;
                if (wWon === 0 && window.electronAPI && typeof window.electronAPI.getLastWeeklyLedger === 'function') {
                    try {
                        const lastWeek = await window.electronAPI.getLastWeeklyLedger();
                        if (lastWeek && lastWeek.blocksWon > 0) {
                            wb.textContent = `${wWon} (${lastWeek.blocksWon} last cycle)`;
                        } else {
                            wb.textContent = wWon;
                        }
                    } catch(e) { wb.textContent = wWon; }
                } else {
                    wb.textContent = wWon;
                }
            }
            if (wl) wl.textContent = `Dune XXVII (#${currentConfig?.clanRank || 28})`;
        }
    }

    let currentBlockFilter = 'all'; // 'all' or 'ours'
    let cachedBlockHistory = [];

    const expandedClans = new Set();
    let currentBlockSort = 'round_desc';

    function formatCaughtTimestamp(ts) {
        if (!ts) return { short: '—', full: '' };
        try {
            const d = new Date(ts);
            if (isNaN(d.getTime())) return { short: '—', full: '' };
            const short = d.toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit'
            });
            return { short, full: `${d.toLocaleString()} (${d.toISOString()})` };
        } catch (e) {
            return { short: '—', full: '' };
        }
    }

    function renderBlockHistory(blocks) {
        if (Array.isArray(blocks)) cachedBlockHistory = blocks;
        const tbody = document.getElementById('blockHistoryTableBody');
        if (!tbody) return;
        tbody.innerHTML = '';

        const toggleAllBtn = document.getElementById('btnToggleAllClans');
        if (toggleAllBtn) toggleAllBtn.style.display = currentBlockFilter === 'grouped' ? 'inline-block' : 'none';

        if (!Array.isArray(cachedBlockHistory) || !cachedBlockHistory.length) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#848E9C;">Collecting completed block telemetry for odds learning engine...</td></tr>';
            return;
        }

        const ourWins = cachedBlockHistory.filter(b => b.isOurClan || /finding\s*freedom/i.test(b.winnerClan || ''));
        const badge = document.getElementById('totalBlocksLearnedBadge');
        if (badge) {
            badge.textContent = `Tracking ${cachedBlockHistory.length} League Blocks (${ourWins.length} Clan Wins)`;
        }

        const sortRows = (list) => {
            const arr = [...list];
            if (currentBlockSort === 'mult_desc') {
                arr.sort((a, b) => (parseInt(b.multiplier, 10) || 1) - (parseInt(a.multiplier, 10) || 1) || (b.round || 0) - (a.round || 0));
            } else if (currentBlockSort === 'clan_asc') {
                arr.sort((a, b) => String(a.winnerClan || '').localeCompare(String(b.winnerClan || '')) || (b.round || 0) - (a.round || 0));
            } else {
                arr.sort((a, b) => (b.round || 0) - (a.round || 0));
            }
            return arr;
        };

        if (currentBlockFilter === 'grouped') {
            const groups = {};
            cachedBlockHistory.forEach(b => {
                const clanName = (b.winnerClan || 'Unknown Clan').trim();
                if (!groups[clanName]) {
                    groups[clanName] = {
                        clanName,
                        isOurs: b.isOurClan || (currentConfig?.clanName && clanName.toLowerCase() === currentConfig.clanName.trim().toLowerCase()),
                        rows: [],
                        maxMult: 1,
                        weightedWins: 0,
                        latestRound: 0,
                        latestTimestamp: null
                    };
                }
                const g = groups[clanName];
                const m = parseInt(b.multiplier, 10) || 1;
                g.rows.push(b);
                if (m > g.maxMult) g.maxMult = m;
                g.weightedWins += m;
                if ((b.round || 0) > g.latestRound) {
                    g.latestRound = b.round || 0;
                    g.latestTimestamp = b.timestamp || g.latestTimestamp;
                } else if (!g.latestTimestamp && b.timestamp) {
                    g.latestTimestamp = b.timestamp;
                }
            });

            const groupList = Object.values(groups);
            if (currentBlockSort === 'mult_desc') {
                groupList.sort((a, b) => b.maxMult - a.maxMult || b.rows.length - a.rows.length);
            } else if (currentBlockSort === 'clan_asc') {
                groupList.sort((a, b) => a.clanName.localeCompare(b.clanName));
            } else if (currentBlockSort === 'wins_desc') {
                groupList.sort((a, b) => b.rows.length - a.rows.length || b.weightedWins - a.weightedWins);
            } else {
                groupList.sort((a, b) => (b.isOurs ? 1 : 0) - (a.isOurs ? 1 : 0) || b.latestRound - a.latestRound);
            }

            groupList.forEach(g => {
                const isExpanded = expandedClans.has(g.clanName);
                const gTr = document.createElement('tr');
                gTr.style.cursor = 'pointer';
                gTr.style.background = g.isOurs ? 'rgba(247, 147, 26, 0.12)' : 'rgba(255, 255, 255, 0.03)';
                gTr.innerHTML = `
                    <td colspan="2">
                        <span style="margin-right:6px; font-weight:bold;">${isExpanded ? '▼' : '▶'}</span>
                        ${g.isOurs ? '<strong class="text-gold">🏆 ' + esc(g.clanName) + '</strong>' : '<strong>' + esc(g.clanName) + '</strong>'}
                    </td>
                    <td><strong>${g.rows.length} win${g.rows.length === 1 ? '' : 's'}</strong> <span style="color:#848E9C;font-size:11px;">(${g.weightedWins}x weighted)</span></td>
                    <td>Max: <span class="badge ${g.maxMult >= 4 ? 'badge-green' : (g.maxMult > 1 ? 'badge-gold' : '')}">${g.maxMult}x</span></td>
                    <td>Latest: <strong>#${g.latestRound ? g.latestRound.toLocaleString() : '—'}</strong></td>
                    <td><span class="helper-text">${isExpanded ? 'Click to minimize' : 'Click to expand'}</span></td>
                    <td style="font-size:11.5px;color:#848E9C;white-space:nowrap;" title="${formatCaughtTimestamp(g.latestTimestamp).full}">${formatCaughtTimestamp(g.latestTimestamp).short}</td>
                `;
                gTr.addEventListener('click', () => {
                    if (expandedClans.has(g.clanName)) expandedClans.delete(g.clanName);
                    else expandedClans.add(g.clanName);
                    renderBlockHistory();
                });
                tbody.appendChild(gTr);

                if (isExpanded) {
                    sortRows(g.rows).slice(0, 25).forEach(b => {
                        const tr = document.createElement('tr');
                        tr.style.background = 'rgba(11, 14, 17, 0.45)';
                        const mBadge = b.multiplier >= 4 ? 'badge badge-green' : (b.multiplier > 1 ? 'badge badge-gold' : 'badge');
                        tr.innerHTML = `
                            <td style="padding-left:24px;"><strong>#${b.round ? b.round.toLocaleString() : 'Recent'}</strong></td>
                            <td><span class="${mBadge}">${b.multiplier}x Multiplier</span></td>
                            <td>${g.isOurs ? '<span class="text-gold">🏆 ' + esc(b.winnerClan) + '</span>' : esc(b.winnerClan)}</td>
                            <td><span class="text-green">👤 <strong>${esc(b.winnerMvp || 'MVP Miner')}</strong></span>${g.isOurs && b.round ? ` <button type="button" class="btn-edit-mvp" data-round="${esc(b.round)}" data-current="${esc(b.winnerMvp || '')}" title="Reassign Block Winner" style="background:none;border:none;cursor:pointer;padding:0 4px;font-size:12px;opacity:0.8;">✏️</button>` : ''}</td>
                            <td>${esc(b.duration || '—')}</td>
                            <td><span class="badge ${g.isOurs ? 'badge-gold' : ''}">${esc(b.rewards || 'BTC Rewards')}</span></td>
                            <td style="font-size:11.5px;color:#848E9C;white-space:nowrap;" title="${formatCaughtTimestamp(b.timestamp).full}">${formatCaughtTimestamp(b.timestamp).short}</td>
                        `;
                        tbody.appendChild(tr);
                    });
                }
            });
            return;
        }

        const displayList = sortRows(currentBlockFilter === 'ours' ? ourWins : cachedBlockHistory);

        if (displayList.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#848E9C;">No clan block wins recorded in current history cache yet.</td></tr>';
            return;
        }

        displayList.slice(0, 40).forEach(b => {
            const tr = document.createElement('tr');
            const isOurs = b.isOurClan || /finding\s*freedom/i.test(b.winnerClan || '');
            const mBadge = b.multiplier >= 4 ? 'badge badge-green' : (b.multiplier > 1 ? 'badge badge-gold' : 'badge');
            tr.innerHTML = `
                <td><strong>#${b.round ? b.round.toLocaleString() : 'Recent'}</strong></td>
                <td><span class="${mBadge}">${b.multiplier}x Multiplier</span></td>
                <td>${isOurs ? '<strong class="text-gold">🏆 ' + esc(b.winnerClan) + '</strong>' : '<strong>' + esc(b.winnerClan) + '</strong>'}</td>
                <td><span class="text-green">👤 <strong>${esc(b.winnerMvp || 'MVP Miner')}</strong></span>${isOurs && b.round ? ` <button type="button" class="btn-edit-mvp" data-round="${esc(b.round)}" data-current="${esc(b.winnerMvp || '')}" title="Reassign Block Winner" style="background:none;border:none;cursor:pointer;padding:0 4px;font-size:12px;opacity:0.8;">✏️</button>` : ''}</td>
                <td>${esc(b.duration || '—')}</td>
                <td><span class="badge ${isOurs ? 'badge-gold' : ''}">${esc(b.rewards || 'BTC Rewards')}</span></td>
                <td style="font-size:11.5px;color:#848E9C;white-space:nowrap;" title="${formatCaughtTimestamp(b.timestamp).full}">${formatCaughtTimestamp(b.timestamp).short}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    function setBlockFilterButtonStyles(activeId) {
        ['btnFilterAllBlocks', 'btnFilterGroupClan', 'btnFilterClanBlocks'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            if (id === activeId) {
                el.style.background = id === 'btnFilterClanBlocks' ? '#F7931A' : '#2481CC';
                el.style.color = '#fff';
            } else {
                el.style.background = '';
                el.style.color = '';
            }
        });
    }

    document.getElementById('btnFilterAllBlocks')?.addEventListener('click', () => {
        currentBlockFilter = 'all';
        setBlockFilterButtonStyles('btnFilterAllBlocks');
        renderBlockHistory();
    });

    document.getElementById('btnFilterGroupClan')?.addEventListener('click', () => {
        currentBlockFilter = 'grouped';
        setBlockFilterButtonStyles('btnFilterGroupClan');
        renderBlockHistory();
    });

    document.getElementById('btnFilterClanBlocks')?.addEventListener('click', () => {
        currentBlockFilter = 'ours';
        setBlockFilterButtonStyles('btnFilterClanBlocks');
        renderBlockHistory();
    });

    async function openReassignWinnerModal(round, curName) {
        let existing = document.getElementById('ffReassignMvpModal');
        if (existing) existing.remove();

        let rosterNames = [];
        try {
            const rosterObj = await window.electronAPI.getRoster();
            rosterNames = Object.values(rosterObj || {})
                .map(m => String(m?.name || '').trim())
                .filter(Boolean)
                .sort((a, b) => a.localeCompare(b));
        } catch (e) { /* intentionally ignored */ }

        const modal = document.createElement('div');
        modal.id = 'ffReassignMvpModal';
        modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.68);z-index:99999;display:flex;align-items:center;justify-content:center;';
        const initialVal = /squad$/i.test(curName) ? '' : curName;
        modal.innerHTML = `
            <div style="background:#181A20;border:1px solid #2B3139;border-radius:12px;padding:18px 20px;width:360px;max-width:92vw;box-shadow:0 12px 32px rgba(0,0,0,0.5);color:#EAECEF;font-family:inherit;">
                <div style="font-size:15px;font-weight:700;margin-bottom:6px;">✏️ Reassign Round #${round} Winner</div>
                <div style="font-size:12px;color:#848E9C;margin-bottom:12px;">Updates Block History, daily/weekly MVPs, active raffle credit, and saved Telegram alert.</div>
                <input id="ffReassignMvpInput" list="ffReassignRosterList" type="text" placeholder="Enter GoMining member name..." style="width:100%;box-sizing:border-box;padding:9px 11px;border-radius:8px;border:1px solid #2B3139;background:#0B0E11;color:#EAECEF;font-size:13px;outline:none;margin-bottom:8px;">
                <datalist id="ffReassignRosterList"></datalist>
                <div id="ffReassignMvpErr" style="font-size:12px;color:#F6465D;min-height:16px;margin-bottom:10px;"></div>
                <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button id="ffReassignCancelBtn" type="button" style="padding:7px 14px;border-radius:8px;border:1px solid #2B3139;background:#2B3139;color:#EAECEF;cursor:pointer;font-size:12px;">Cancel</button>
                    <button id="ffReassignSaveBtn" type="button" style="padding:7px 14px;border-radius:8px;border:none;background:#F7931A;color:#0B0E11;font-weight:700;cursor:pointer;font-size:12px;">Save Winner</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const datalist = document.getElementById('ffReassignRosterList');
        rosterNames.forEach(nm => {
            const opt = document.createElement('option');
            opt.value = nm;
            datalist.appendChild(opt);
        });

        const input = document.getElementById('ffReassignMvpInput');
        const errEl = document.getElementById('ffReassignMvpErr');
        const saveBtn = document.getElementById('ffReassignSaveBtn');
        const cancelBtn = document.getElementById('ffReassignCancelBtn');
        input.value = initialVal;
        setTimeout(() => { input.focus(); input.select(); }, 20);

        const close = () => modal.remove();
        cancelBtn.addEventListener('click', close);
        modal.addEventListener('click', (ev) => { if (ev.target === modal) close(); });

        const submit = async () => {
            const val = input.value.trim();
            if (!val) {
                errEl.textContent = 'Please enter a member name.';
                input.focus();
                return;
            }
            saveBtn.disabled = true;
            saveBtn.textContent = 'Saving...';
            errEl.textContent = '';
            try {
                const res = await window.electronAPI.reassignBlockWinner({ round, winnerMvp: val });
                if (res && res.ok) {
                    if (Array.isArray(res.blocks)) cachedBlockHistory = res.blocks;
                    renderBlockHistory();
                    close();
                } else {
                    errEl.textContent = res?.error || 'Failed to reassign block winner.';
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Save Winner';
                }
            } catch (err) {
                errEl.textContent = err.message || 'Failed to reassign block winner.';
                saveBtn.disabled = false;
                saveBtn.textContent = 'Save Winner';
            }
        };

        saveBtn.addEventListener('click', submit);
        input.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
            if (ev.key === 'Escape') { ev.preventDefault(); close(); }
        });
    }

    document.getElementById('blockHistoryTableBody')?.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-edit-mvp');
        if (!btn) return;
        e.stopPropagation();
        const round = Number(btn.getAttribute('data-round'));
        const curName = btn.getAttribute('data-current') || '';
        openReassignWinnerModal(round, curName);
    });

    document.getElementById('blockHistorySortSelect')?.addEventListener('change', (e) => {
        currentBlockSort = e.target.value || 'round_desc';
        renderBlockHistory();
    });

    document.getElementById('btnToggleAllClans')?.addEventListener('click', () => {
        if (!Array.isArray(cachedBlockHistory)) return;
        const allClans = new Set(cachedBlockHistory.map(b => (b.winnerClan || 'Unknown Clan').trim()));
        if (expandedClans.size >= allClans.size) {
            expandedClans.clear();
        } else {
            allClans.forEach(c => expandedClans.add(c));
        }
        renderBlockHistory();
    });

    function renderMultiplierHistory(history) {
        const container = document.getElementById('multiplierHistoryTags');
        if (!container) return;
        container.innerHTML = '';
        if (!Array.isArray(history) || !history.length) {
            container.innerHTML = '<span class="helper-text">Waiting for high multiplier events...</span>';
            return;
        }

        history.slice(0, 40).forEach(item => {
            const span = document.createElement('span');
            span.className = `mult-tag ${item.multiplier >= 16 ? 'high' : ''}`;
            const ts = formatCaughtTimestamp(item.timestamp);
            span.textContent = ts.short !== '—' ? `#${item.round}: ${item.multiplier}x · ${ts.short}` : `#${item.round}: ${item.multiplier}x`;
            if (ts.full) span.title = `Caught ${ts.full}`;
            container.appendChild(span);
        });
    }

    function renderDiagnostics(diag) {
        if (!diag) return;
        const md = document.getElementById('diagModalsDismissed');
        const ad = document.getElementById('diagAlertsDelivered');
        const sr = document.getElementById('diagSessionRefreshes');
        if (md) md.textContent = diag.totalModalsDismissed || 0;
        if (ad) ad.textContent = diag.totalAlertsSent || 0;
        if (sr) sr.textContent = diag.totalRefreshes || 0;

        loadRunningLogs();
    }

    async function loadRunningLogs() {
        const logBox = document.getElementById('runtimeActivityLog');
        if (!logBox) return;
        try {
            const logs = await window.electronAPI.getRunningLogs();
            if (logs) {
                logBox.value = logs;
                logBox.scrollTop = logBox.scrollHeight;
            }
        } catch(e) { /* intentionally ignored */ }
    }

    // 6. Poisson Odds Calculator
    function computePoissonOdds(clanHashrate = 359.64, multiplier = 1, leagueTotalHashrate = 26800) {
        const m = parseInt(multiplier, 10) || 1;
        // Solve probability is determined by clan hashrate vs league pool (multiplier affects victory rewards, not solve odds)
        const lambda = clanHashrate / leagueTotalHashrate;
        const prob = (1 - Math.exp(-lambda)) * 100;
        const probFormatted = prob >= 10 ? prob.toFixed(1) : prob.toFixed(2);

        const probEl = document.getElementById('liveWinProbability');
        if (probEl) probEl.textContent = `${probFormatted}%`;

        const effPowerEl = document.getElementById('oddsEffectivePower');
        if (effPowerEl) effPowerEl.textContent = `${clanHashrate.toFixed(2)} TH/s`;

        const curMultEl = document.getElementById('oddsCurrentMultiplier');
        if (curMultEl) {
            if (m > 1) {
                curMultEl.innerHTML = `<span class="text-green">${m}x Multiplier (Counts as ${m} Block Wins on Victory!)</span>`;
            } else {
                curMultEl.textContent = '1x Multiplier (Standard Round)';
            }
        }

        const pillEl = document.getElementById('activeOddsPill');
        if (pillEl) {
            pillEl.textContent = m > 1 ? `${m}x Active Round (${m}x Rewards)` : '1x Standard Round';
            pillEl.className = m >= 4 ? 'badge badge-green' : (m > 1 ? 'badge badge-gold' : 'badge');
        }
    }

    function updateSpellTimingAdvisor(multiplier = 1, clanHashrate = 8395.50, livePps = 262000, leagueTotalTH = null, dynamicPoolPps = null, poolSource = '', winnerSweetSpot = '', snap = null) {
        const m = snap ? snap.multiplier : (parseInt(multiplier, 10) || 1);
        const estLeaguePoolPps = snap ? snap.estPool : Math.max(livePps * 2, dynamicPoolPps || 0);
        const target50 = snap ? snap.target50 : Math.ceil(estLeaguePoolPps * Math.LN2);
        const target80 = snap ? snap.target80 : Math.ceil(estLeaguePoolPps * Math.log(5));

        const modeBadge = document.getElementById('advisorModeBadge');
        const dirText = document.getElementById('advisorDirectiveText');
        const livePpsEl = document.getElementById('advisorLivePps');
        const targetSubEl = document.getElementById('advisorTargetPpsSub');
        const t50El = document.getElementById('advisorTarget50Pps');
        const t50DeltaEl = document.getElementById('advisorTarget50Delta');
        const t80El = document.getElementById('advisorTarget80Pps');
        const t80DeltaEl = document.getElementById('advisorTarget80Delta');
        const evEl = document.getElementById('advisorBoostEv');
        const hitLblEl = document.getElementById('advisorTierHitLabel');
        const hitValEl = document.getElementById('advisorTierHitVal');
        const hitSubEl = document.getElementById('advisorTierHitSub');
        const rivalsEl = document.getElementById('advisorRivalsText');

        if (livePpsEl) livePpsEl.textContent = snap ? `${snap.livePpsCompact} PPS` : `${Number(livePps).toLocaleString()} PPS`;
        if (targetSubEl && snap) targetSubEl.textContent = `Target: ${snap.targetPpsCompact}`;
        if (t50El) t50El.textContent = snap ? `${snap.target50Compact} PPS` : `${target50.toLocaleString()} PPS`;
        if (t50DeltaEl && snap) t50DeltaEl.textContent = snap.delta50 > 0 ? `${snap.delta50Compact} needed` : 'Target Met';
        if (t80El) t80El.textContent = snap ? `${snap.target80Compact} PPS` : `${target80.toLocaleString()} PPS`;
        if (t80DeltaEl && snap) t80DeltaEl.textContent = snap.delta80 > 0 ? `${snap.delta80Compact} needed` : 'Target Met';
        const netEvEl = document.getElementById('advisorBoostNetEv');
        if (evEl && snap) evEl.textContent = `+${snap.deltaOddsPct.toFixed(1)}% odds`;
        if (netEvEl && snap) {
            const sign = snap.netEvGmt >= 0 ? '+' : '';
            netEvEl.textContent = `${sign}${snap.netEvGmt.toFixed(2)} GMT net (${snap.netEvGmt >= 0 ? '+EV' : '-EV'})`;
            netEvEl.style.color = snap.netEvGmt >= 0 ? '#0ECB81' : '#848E9C';
        }
        const pbBanner = document.getElementById('advisorPlaybookBanner');
        const pbSig = document.getElementById('advisorPlaybookSignal');
        const pbMix = document.getElementById('advisorPlaybookMix');
        if (pbBanner && pbSig && pbMix && snap && snap.boostPlaybook) {
            const pb = snap.boostPlaybook;
            const sigHex = pb.signalColor === 'green' ? '#0ECB81' : (pb.signalColor === 'gold' ? '#F7931A' : (pb.signalColor === 'red' ? '#F6465D' : '#EAECEF'));
            pbSig.textContent = `${pb.signalEmoji} ${pb.signalLabel}`;
            pbSig.style.color = sigHex;
            pbMix.textContent = pb.boostMixText;
        }

        if (snap && snap.tierHitRate) {
            const cal = snap.tierHitRate;
            if (cal.totalSamples >= 5 && cal.total > 0) {
                if (hitLblEl) hitLblEl.textContent = `Tier Hit (${cal.label})`;
                if (hitValEl) hitValEl.textContent = `${cal.wins}W / ${cal.total}R`;
                if (hitSubEl) hitSubEl.textContent = `${cal.winRatePct}% actual win rate`;
            } else {
                if (hitLblEl) hitLblEl.textContent = 'Tier Hit Rate';
                if (hitValEl) hitValEl.textContent = `${cal.totalSamples}/5+ rounds`;
                if (hitSubEl) hitSubEl.textContent = 'Calibrating...';
            }
        }

        if (rivalsEl && snap && snap.rivalSummary) {
            rivalsEl.textContent = snap.rivalSummary.replace(/\n+/g, ' • ').replace(/\s{2,}/g, ' ');
        }

        const ssEl = document.getElementById('advisorSweetSpot');
        if (ssEl && (snap?.winnerSweetSpot || winnerSweetSpot)) ssEl.textContent = snap?.winnerSweetSpot || winnerSweetSpot;

        const spellRow = document.getElementById('advisorSpellRow');
        const spellLabel = document.getElementById('advisorSpellLabel');
        const spellImg = document.getElementById('advisorSpellImg');

        if (modeBadge && dirText) {
            if (snap && snap.directive) {
                dirText.textContent = snap.directive;
            }
            if (m >= 32) {
                modeBadge.textContent = `Full Strike (${m}x)`;
                modeBadge.className = 'badge badge-green';
                if (!snap) dirText.textContent = `⚡ ${m}x Multiplier Active! Recommended Clan Action: Activate Level 3 Ultra Spells Now.`;
                if (spellRow && spellLabel && spellImg) {
                    spellLabel.textContent = 'Recommended Level 3 Ultra:';
                    spellLabel.style.color = '#F6465D';
                    spellImg.src = '../assets/spells_lvl3.png';
                    spellRow.style.display = 'flex';
                }
            } else if (m >= 8) {
                modeBadge.textContent = `Coordinated Strike (${m}x)`;
                modeBadge.className = 'badge badge-green';
                if (!snap) dirText.textContent = `⚡ ${m}x Multiplier Active! Recommended Clan Action: Activate Level 2+ Spells Now to Dominate the Pool.`;
                if (spellRow && spellLabel && spellImg) {
                    spellLabel.textContent = 'Recommended Level 2 Super:';
                    spellLabel.style.color = '#A855F7';
                    spellImg.src = '../assets/spells_lvl2.png';
                    spellRow.style.display = 'flex';
                }
            } else if (m === 4) {
                modeBadge.textContent = 'Selective Boost (4x)';
                modeBadge.className = 'badge badge-gold';
                if (!snap) dirText.textContent = `🎯 4x Selective Boost Window: Light individual boosts recommended if competing clan PPS is low.`;
                if (spellRow && spellLabel && spellImg) {
                    spellLabel.textContent = 'Recommended Level 1:';
                    spellLabel.style.color = '#0ECB81';
                    spellImg.src = '../assets/spells_lvl1.png';
                    spellRow.style.display = 'flex';
                }
            } else {
                modeBadge.textContent = `Conserve Mode (${m}x)`;
                modeBadge.className = 'badge';
                if (!snap) dirText.textContent = `🛡️ ${m}x Conserve Mode: Ideal to conserve spells, optional to boost.`;
                if (spellRow && spellLabel && spellImg) {
                    spellLabel.textContent = 'Level 1 Optional:';
                    spellLabel.style.color = '#0ECB81';
                    spellImg.src = '../assets/spells_lvl1.png';
                    spellRow.style.display = 'flex';
                }
            }
        }
    }

    // Alert Tracking & Lifecycle Sync
    async function updateAlertStats() {
        if (!window.electronAPI || typeof window.electronAPI.getAlertStats !== 'function') return;
        try {
            const stats = await window.electronAPI.getAlertStats();
            if (stats) {
                const sSent = document.getElementById('tgStatAlertsSent');
                const sQueue = document.getElementById('tgStatQueueCount');
                const sDel = document.getElementById('tgStatMessagesDeleted');
                const sMod = document.getElementById('tgStatModalsDismissed');

                if (sSent) sSent.textContent = stats.alertsSent || 0;
                if (sQueue) sQueue.textContent = `${stats.queueCount || 0} items`;
                if (sDel) sDel.textContent = stats.messagesDeleted || 0;
                if (sMod) sMod.textContent = stats.modalsDismissed || 0;
            }
        } catch(e) { /* intentionally ignored */ }
    }
    setInterval(async () => {
        if (activeTabId === 'tab-telegram' || activeTabId === 'tab-overview') {
            await updateAlertStats();
        }
        if ((activeTabId === 'tab-intelligence' || activeTabId === 'tab-overview') && typeof window.electronAPI.getBlockHistory === 'function') {
            const blocks = await window.electronAPI.getBlockHistory();
            const sig = Array.isArray(blocks) ? `${blocks.length}:${blocks[0]?.round || ''}:${blocks[0]?.timestamp || ''}` : '';
            if (sig !== lastBlocksSig) {
                lastBlocksSig = sig;
                renderBlockHistory(blocks);
            }
        }
    }, 3000);

    // Live Telegram In-Place Dashboard Controls
    (async () => {
        if (!window.electronAPI || typeof window.electronAPI.getLiveTelegramDashboard !== 'function') return;
        const ldState = await window.electronAPI.getLiveTelegramDashboard();
        const sel = document.getElementById('liveDashDestSelect');
        const cb = document.getElementById('liveDashEnabledCb');
        const st = document.getElementById('liveDashStatusText');
        if (sel && ldState?.destKey) sel.value = ldState.destKey;
        if (cb) cb.checked = !!ldState?.enabled;
        if (st && ldState?.messageId) {
            st.textContent = `Active msg #${ldState.messageId} (${ldState.destKey}) — ${ldState.enabled ? 'Updating every 20s' : 'Paused'}`;
        }
        document.getElementById('btnOpenSetupGuide')?.addEventListener('click', () => {
            window.electronAPI?.openSetupGuide?.();
        });

        document.getElementById('btnUpgradeLicense')?.addEventListener('click', () => {
            window.electronAPI?.openExternalUrl?.('https://minerwarsops.com/?utm_source=desktop_app&utm_medium=referral&utm_campaign=in_app_storefront');
        });

        document.getElementById('btnVerifyLicense')?.addEventListener('click', async () => {
            const key = document.getElementById('licenseKeyInput')?.value.trim() || '';
            if (!window.electronAPI?.verifyLicenseKey) return;
            const res = await window.electronAPI.verifyLicenseKey(key);
            renderLicenseUi(res);
            showToast(res?.valid ? `License verified: ${String(res.tier || 'free').toUpperCase()}` : `License check: ${res?.reason || 'invalid'}`);
        });

        document.getElementById('clanReferralUrlInput')?.addEventListener('change', async (e) => {
            if (!currentConfig) return;
            currentConfig.clanReferralUrl = e.target.value.trim();
            await window.electronAPI.saveConfig(currentConfig);
            showToast('Saved Pro Clan Referral Link');
        });

        document.getElementById('btnLaunchLiveDash')?.addEventListener('click', async () => {
            const destKey = sel ? sel.value : 'adminDiagnostics';
            const res = await window.electronAPI.launchLiveTelegramDashboard(destKey);
            if (res && res.ok) {
                if (cb) cb.checked = true;
                if (st) st.textContent = `Active msg #${res.state.messageId} (${destKey}) — Updating every 20s`;
                showToast('📌 Live Telegram Dashboard launched! Updating in place every 20s.');
            } else {
                showToast(`⚠️ Failed to launch Live Dashboard: ${res?.error || 'Check bot token'}`, true);
            }
        });
        cb?.addEventListener('change', async () => {
            const destKey = sel ? sel.value : 'adminDiagnostics';
            const res = await window.electronAPI.toggleLiveTelegramDashboard(cb.checked, destKey);
            if (res && res.ok && st && res.state?.messageId) {
                st.textContent = `Active msg #${res.state.messageId} (${res.state.destKey}) — ${cb.checked ? 'Updating every 20s' : 'Paused'}`;
            }
            showToast(cb.checked ? 'Live Dashboard auto-updates enabled.' : 'Live Dashboard auto-updates paused.');
        });

        // Live Telegram Tactical Edge Card Controls
        if (typeof window.electronAPI.getLiveTelegramTacticalEdge === 'function') {
            const teState = await window.electronAPI.getLiveTelegramTacticalEdge();
            const teSel = document.getElementById('tacticalEdgeDestSelect');
            const teCb = document.getElementById('tacticalEdgeEnabledCb');
            const teSt = document.getElementById('tacticalEdgeStatusText');
            if (teSel && teState?.destKey) teSel.value = teState.destKey;
            if (teCb) teCb.checked = !!teState?.enabled;
            if (teSt && teState?.messageId) {
                teSt.textContent = `Active msg #${teState.messageId} (${teState.destKey}) — ${teState.enabled ? 'Updating every 25s' : 'Paused'}`;
            }
            document.getElementById('btnLaunchTacticalEdge')?.addEventListener('click', async () => {
                const destKey = teSel ? teSel.value : 'warzone';
                const res = await window.electronAPI.launchLiveTelegramTacticalEdge(destKey);
                if (res && res.ok) {
                    if (teCb) teCb.checked = true;
                    if (teSt) teSt.textContent = `Active msg #${res.state.messageId} (${destKey}) — Updating every 25s`;
                    showToast('🧭 Tactical Edge Telegram Card launched! Updating in place every 25s.');
                } else {
                    showToast(`⚠️ Failed to launch Tactical Edge Card: ${res?.error || 'Check bot token'}`, true);
                }
            });
            teCb?.addEventListener('change', async () => {
                const destKey = teSel ? teSel.value : 'warzone';
                const res = await window.electronAPI.toggleLiveTelegramTacticalEdge(teCb.checked, destKey);
                if (res && res.ok && teSt && res.state?.messageId) {
                    teSt.textContent = `Active msg #${res.state.messageId} (${res.state.destKey}) — ${teCb.checked ? 'Updating every 25s' : 'Paused'}`;
                }
                showToast(teCb.checked ? 'Tactical Edge auto-updates enabled.' : 'Tactical Edge auto-updates paused.');
            });
        }
    })();

    // 7. Template & Configuration Listeners
    if (tmplEditor) {
        let previewDebounce = null;
        tmplEditor.addEventListener('input', () => {
            clearTimeout(previewDebounce);
            previewDebounce = setTimeout(updateTelegramPreview, 150);
        });
    }

    if (tmplSelect) {
        tmplSelect.addEventListener('change', (e) => {
            if (currentConfig && currentConfig.templates) {
                currentConfig.templates[currentTemplateKey] = tmplEditor ? tmplEditor.value : "";
                if (currentConfig.templateDestinations && tmplDest) {
                    currentConfig.templateDestinations[currentTemplateKey] = tmplDest.value.trim();
                }
            }

            currentTemplateKey = e.target.value;
            if (tmplEditor) tmplEditor.value = currentConfig?.templates?.[currentTemplateKey] || '';
            if (tmplDest) tmplDest.value = currentConfig?.templateDestinations?.[currentTemplateKey] || (['lowestContributors', 'blockEquity', 'recruitmentPost'].includes(currentTemplateKey) ? 'adminDiagnostics' : (['btcNetworkHeartbeat', 'gmtTokenomicsHeartbeat'].includes(currentTemplateKey) ? 'generalChat' : (['soloDailyEstimate', 'soloWeeklyEstimate'].includes(currentTemplateKey) ? 'soloEarnings' : 'minerWarsUpdates')));
            updateTelegramPreview();
        });
    }

    if (tmplDest) {
        tmplDest.addEventListener('input', updateTelegramPreview);
        tmplDest.addEventListener('change', updateTelegramPreview);
    }
    document.getElementById('btnAddChannelRow')?.addEventListener('click', () => {
        addCustomChannelRow({ id: '', name: '', url: '' });
    });

    if (expirationInput) {
        const handleExpChange = () => {
            const val = expirationInput.value || "15";
            SAMPLE_DATA.expirationMinutes = val;
            if (currentConfig) {
                currentConfig.expirationMinutes = parseInt(val, 10) || 15;
            }
            if (currentTemplateKey === "multiplier" && tmplEditor) {
                tmplEditor.value = tmplEditor.value
                    .replace(/expires in \d+ minutes/gi, "expires in " + val + " minutes")
                    .replace(/\{expirationMinutes\}/g, "{expirationMinutes}");
                if (currentConfig && currentConfig.templates) {
                    currentConfig.templates.multiplier = tmplEditor.value;
                }
            }
            updateTelegramPreview();
        };

        expirationInput.addEventListener('input', handleExpChange);
        expirationInput.addEventListener('change', handleExpChange);
    }

    document.getElementById('btnSaveAllTemplates')?.addEventListener('click', async () => {
        if (!currentConfig) return;
        if (tmplEditor) currentConfig.templates[currentTemplateKey] = tmplEditor.value;
        if (tmplDest) {
            currentConfig.templateDestinations = currentConfig.templateDestinations || {};
            currentConfig.templateDestinations[currentTemplateKey] = tmplDest.value.trim();
        }
        if (autoDeleteCb) currentConfig.autoDeleteMultipliers = autoDeleteCb.checked;
        if (expirationInput) currentConfig.expirationMinutes = parseInt(expirationInput.value, 10) || 15;

        await window.electronAPI.saveConfig(currentConfig);
        showToast("Templates & Destinations Saved!");
    });

    async function saveTelegramAndChannelFields(toastMsg = "Telegram Settings & Topics Saved!") {
        if (!currentConfig) return;
        const cNameEl = document.getElementById('clanNameInput');
        const cIdEl = document.getElementById('clanIdInput');
        const modeEl = document.getElementById('telegramModeSelect');
        if (modeEl) currentConfig.telegramMode = modeEl.value;
        const botEl = document.getElementById('botTokenInput');
        const adminEl = document.getElementById('adminChatInput');
        if (cNameEl) currentConfig.clanName = cNameEl.value.trim();
        if (cIdEl) currentConfig.clanId = cIdEl.value.trim();
        if (botEl) currentConfig.telegramBotToken = botEl.value.trim();
        if (adminEl) currentConfig.adminChatId = adminEl.value.trim();
        const evRewardEl = document.getElementById('evBlockGmt1xInput');
        const evCostEl = document.getElementById('evGmtPer1mPpsInput');
        if (evRewardEl) currentConfig.evBlockGmt1x = parseFloat(evRewardEl.value) || 10;
        if (evCostEl) currentConfig.evGmtPer1mPps = parseFloat(evCostEl.value) || 1.5;
        if (document.getElementById('customChannelsList')) {
            const customList = collectCustomChannelsFromDOM();
            currentConfig.customChannels = customList;
            const findUrl = (id, namePart) => (customList.find(c => c.id === id || (c.name || '').toLowerCase().includes(namePart)) || {}).url;
            const mwUrl = findUrl('minerWarsUpdates', 'miner wars');
            const genUrl = findUrl('generalChat', 'general');
            const wzUrl = findUrl('warzone', 'warzone');
            const soloUrl = findUrl('soloEarnings', 'solo');
            if (mwUrl !== undefined) currentConfig.channelMinerWars = mwUrl;
            if (genUrl !== undefined) currentConfig.channelGeneralChat = genUrl;
            if (wzUrl !== undefined) currentConfig.channelWarzone = wzUrl;
            if (soloUrl !== undefined) currentConfig.channelSoloEarnings = soloUrl;
            refreshChannelDropdowns(customList);
            updateTelegramPreview();
        }
        if (autoDeleteCb) currentConfig.autoDeleteMultipliers = autoDeleteCb.checked;
        if (expirationInput) currentConfig.expirationMinutes = parseInt(expirationInput.value, 10) || 15;

        await window.electronAPI.saveConfig(currentConfig);
        if (toastMsg) showToast(toastMsg);
    }


    function updateTelegramModeUI(cfg = currentConfig) {
        const mode = document.getElementById('telegramModeSelect')?.value || cfg?.telegramMode || 'custom';
        const sharedPanel = document.getElementById('sharedBotSetupPanel');
        const customGroup = document.getElementById('customBotTokenGroup');
        if (sharedPanel) sharedPanel.style.display = mode === 'shared' ? 'block' : 'none';
        if (customGroup) customGroup.style.display = mode === 'shared' ? 'none' : 'block';
        const cmdEl = document.getElementById('sharedBotLinkCmd');
        if (cmdEl && cfg?.sharedBotPairingCode) cmdEl.textContent = '/link ' + cfg.sharedBotPairingCode;
        const stEl = document.getElementById('sharedBotPairStatus');
        if (stEl) {
            if (cfg?.sharedBotPairedChatId) {
                stEl.style.color = '#0ECB81';
                stEl.textContent = '✅ Paired (' + cfg.sharedBotPairedChatId + ')';
            } else {
                stEl.style.color = '#848E9C';
                stEl.textContent = 'Not paired yet';
            }
        }
        updateTelegramSetupBanners(cfg);
    }

    function updateTelegramSetupBanners(cfg = currentConfig) {
        const mode = String(document.getElementById('telegramModeSelect')?.value || cfg?.telegramMode || 'custom').toLowerCase();
        const tokenInputVal = document.getElementById('botTokenInput')?.value;
        const token = String((tokenInputVal !== undefined && tokenInputVal !== '' ? tokenInputVal : (cfg?.telegramBotToken || ''))).trim();
        const pairedChatId = String(cfg?.sharedBotPairedChatId || '').trim();
        const isIncomplete = mode === 'shared' ? !pairedChatId : !token;
        const tgBanner = document.getElementById('tgSetupBannerTelegram');
        const diagBanner = document.getElementById('tgSetupBannerDiagnostics');
        if (tgBanner) tgBanner.style.display = isIncomplete ? 'block' : 'none';
        if (diagBanner) diagBanner.style.display = isIncomplete ? 'flex' : 'none';
    }

    document.getElementById('botTokenInput')?.addEventListener('input', () => updateTelegramSetupBanners(currentConfig));
    document.getElementById('btnBannerGoTelegram')?.addEventListener('click', () => {
        const tabBtn = document.querySelector('.nav-tab[data-tab="tab-telegram"]');
        if (tabBtn) tabBtn.click();
    });

    document.getElementById('telegramModeSelect')?.addEventListener('change', () => updateTelegramModeUI(currentConfig));
    document.getElementById('btnGenSharedBotCode')?.addEventListener('click', async () => {
        const clanId = document.getElementById('clanIdInput')?.value?.trim() || currentConfig?.clanId || '';
        const res = await window.electronAPI.generateSharedBotCode(clanId);
        if (res && res.ok) {
            if (currentConfig) currentConfig.sharedBotPairingCode = res.code;
            const cmdEl = document.getElementById('sharedBotLinkCmd');
            if (cmdEl) cmdEl.textContent = '/link ' + res.code;
            showToast('Generated /link code: ' + res.code);
        } else {
            showToast(res?.error || 'Could not generate pairing code');
        }
    });
    document.getElementById('btnCheckSharedBotPair')?.addEventListener('click', async () => {
        const clanId = document.getElementById('clanIdInput')?.value?.trim() || currentConfig?.clanId || '';
        const code = currentConfig?.sharedBotPairingCode || '';
        const res = await window.electronAPI.checkSharedBotPairing(clanId, code);
        if (res && res.ok && res.paired) {
            if (currentConfig) currentConfig.sharedBotPairedChatId = res.chatId;
            updateTelegramModeUI(currentConfig);
            showToast('Group paired with @MinerWarsClanOpsBot!');
        } else {
            showToast('Not paired yet — send /link in your group first.');
        }
    });

    document.getElementById('btnSaveTelegramAuth')?.addEventListener('click', () => saveTelegramAndChannelFields("Telegram Credentials & Settings Saved!"));
    document.getElementById('btnSaveChannelConnections')?.addEventListener('click', () => saveTelegramAndChannelFields("Channel & Topic Connections Saved!"));

    document.getElementById('btnToggleManualBlockForm')?.addEventListener('click', () => {
        const panel = document.getElementById('manualBlockWinPanel');
        if (!panel) return;
        panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    });

    document.getElementById('btnCancelManualBlock')?.addEventListener('click', () => {
        const panel = document.getElementById('manualBlockWinPanel');
        if (panel) panel.style.display = 'none';
    });

    document.getElementById('btnSaveManualBlock')?.addEventListener('click', async () => {
        const roundVal = parseInt(document.getElementById('manualBlockRoundInput')?.value || '', 10);
        const countLedger = !!document.getElementById('manualBlockCountLedger')?.checked;
        const countRaffle = !!document.getElementById('manualBlockCountRaffle')?.checked;

        if (!roundVal || roundVal < 500000) {
            showToast('⚠️ Enter a valid Round # (e.g. 978520).');
            return;
        }
        const btn = document.getElementById('btnSaveManualBlock');
        if (btn) { btn.disabled = true; btn.textContent = 'Searching History...'; }
        try {
            if (window.electronAPI && typeof window.electronAPI.recoverMissedBlockWin === 'function') {
                const res = await window.electronAPI.recoverMissedBlockWin({
                    round: roundVal,
                    countLedger,
                    countRaffle
                });
                if (res && res.ok) {
                    if (res.blocks) renderBlockHistory(res.blocks);
                    if (res.stats && typeof updateDashboardStats === 'function') updateDashboardStats(res.stats);
                    const panel = document.getElementById('manualBlockWinPanel');
                    if (panel) panel.style.display = 'none';
                    document.getElementById('manualBlockRoundInput').value = '';
                    showToast(`✅ Verified & imported Round #${roundVal} (${res.multiplier}x) — MVP: ${res.mvpName}!`);
                } else {
                    showToast(`⚠️ ${res?.error || 'Could not verify block in GoMining History.'}`);
                }
            }
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Verify & Import'; }
        }
    });

    document.getElementById('btnSyncHistory')?.addEventListener('click', async () => {
        showToast('Harvesting block history from Arena History panel...');
        if (window.electronAPI && typeof window.electronAPI.syncHistoryNow === 'function') {
            const res = await window.electronAPI.syncHistoryNow();
            if (res && res.blocks) {
                renderBlockHistory(res.blocks);
                showToast(`✅ Harvested ${res.blocks.length} completed blocks from History!`);
            } else if (res && res.error) {
                showToast(`⚠️ History sync: ${res.error}`);
            } else {
                showToast('✅ History sync finished.');
            }
        }
    });

    document.getElementById('btnSyncRosterDesktop')?.addEventListener('click', async () => {
        showToast('Syncing clan roster from GoMining...');
        if (window.electronAPI && typeof window.electronAPI.syncRosterNow === 'function') {
            const res = await window.electronAPI.syncRosterNow();
            if (res && res.roster) {
                renderRosterTable(res.roster);
                showToast(`✅ Roster synced! ${Object.keys(res.roster).length} members active.`);
            } else if (res && res.error) {
                showToast(`⚠️ Sync notice: ${res.error}`);
            } else {
                showToast('✅ Roster sync completed.');
            }
        }
    });

    document.getElementById('btnReloadGameView')?.addEventListener('click', () => {
        if (window.electronAPI && typeof window.electronAPI.reloadGameView === 'function') {
            window.electronAPI.reloadGameView();
            showToast('Reloading game view...');
        }
    });

    document.getElementById('btnRunChannelTest')?.addEventListener('click', async () => {
        await saveTelegramAndChannelFields(null);
        const target = document.getElementById('testChannelSelect')?.value || "minerWarsUpdates";
        showToast(`Dispatching test to ${target}...`);
        const res = await window.electronAPI.testTelegramChannel(target);
        if (res.ok) {
            showToast(`✅ Test message delivered!`);
        } else {
            showToast(`❌ Error: ${res.error || 'Failed'}`);
        }
    });

    document.getElementById('btnTestCurrentTemplate')?.addEventListener('click', async () => {
        try {
            showToast("Sending template test alert...");
            const destVal = tmplDest ? tmplDest.value.trim() : "minerWarsUpdates";
            const res = await window.electronAPI.testSendTemplate(currentTemplateKey, tmplEditor ? tmplEditor.value : "", destVal || "minerWarsUpdates");
            if (res && res.ok) {
                showToast(`✅ Test alert delivered to ${formatDestinationLabel(destVal, currentConfig)}!`);
            } else {
                showToast(`❌ Error: ${res?.error || 'Could not deliver test alert'}`);
            }
        } catch (err) {
            showToast(`❌ Error: ${err?.message || 'Test alert failed'}`);
        }
    });

    function escapeGhHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function formatGhTime(isoStr) {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        if (Number.isNaN(d.getTime())) return '';
        const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
        const day = d.getUTCDate();
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mm = String(d.getUTCMinutes()).padStart(2, '0');
        return `${mon} ${day}, ${hh}:${mm} UTC`;
    }

    function renderGhIssueRow(issue, isClosed) {
        const labelsHtml = (issue.labels || []).map(l => {
            const hex = /^[0-9a-fA-F]{6}$/.test(l.color || '') ? l.color : '30363D';
            return `<span style="display:inline-block;padding:1px 6px;border-radius:10px;font-size:10px;font-weight:600;background:#${hex}26;color:#EAECEF;border:1px solid #${hex}80;">${escapeGhHtml(l.name)}</span>`;
        }).join(' ');
        const timeLabel = isClosed ? `Closed ${formatGhTime(issue.closed_at || issue.updated_at)}` : `Opened ${formatGhTime(issue.created_at)}`;
        const commentsHtml = issue.comments > 0 ? `<span style="color:#848E9C;font-size:11px;">💬 ${issue.comments}</span>` : '';
        const stateDot = isClosed ? '🟣' : '🟢';
        return `
            <div class="gh-issue-row" data-url="${escapeGhHtml(issue.html_url)}" style="padding:8px 10px;background:#0B0E11;border:1px solid #2B313A;border-radius:8px;cursor:pointer;transition:border-color 0.15s;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                    <div style="font-size:12.5px;font-weight:600;color:#EAECEF;line-height:1.35;">
                        <span>${stateDot}</span>
                        <span style="color:#848E9C;margin-right:4px;">#${issue.number}</span>
                        <span>${escapeGhHtml(issue.title)}</span>
                    </div>
                    ${commentsHtml}
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:5px;">
                    <span style="font-size:11px;color:#848E9C;">${timeLabel}</span>
                    ${labelsHtml}
                </div>
            </div>
        `;
    }

    async function loadGithubIssues(force = false) {
        const statusEl = document.getElementById('githubIssuesStatus');
        const containerEl = document.getElementById('githubIssuesContainer');
        const badgeEl = document.getElementById('ghOpenCountBadge');
        const btnEl = document.getElementById('btnRefreshGithubIssues');
        if (!containerEl || !window.electronAPI?.fetchGithubIssues) return;
        if (btnEl) btnEl.disabled = true;
        if (statusEl) {
            statusEl.style.color = '#848E9C';
            statusEl.textContent = force ? 'Refreshing from GitHub...' : 'Loading GitHub issues...';
        }
        try {
            const res = await window.electronAPI.fetchGithubIssues(force);
            if (!res || !res.ok) {
                if (statusEl) {
                    statusEl.style.color = '#F6465D';
                    statusEl.textContent = `Could not load issues: ${res?.error || 'Unknown error'}`;
                }
                if (btnEl) btnEl.disabled = false;
                return;
            }
            const openList = Array.isArray(res.open) ? res.open : [];
            const closedList = Array.isArray(res.closed) ? res.closed : [];
            if (badgeEl) {
                badgeEl.textContent = `${openList.length} Open`;
                badgeEl.className = openList.length > 0 ? 'badge badge-gold' : 'badge badge-green';
            }
            if (statusEl) {
                statusEl.style.color = '#848E9C';
                statusEl.textContent = `Updated ${formatGhTime(res.fetchedAt)}${res.cached ? ' (cached)' : ''}`;
            }
            let html = `<div style="font-size:11px;font-weight:700;color:#0ECB81;text-transform:uppercase;letter-spacing:0.5px;">Open Issues (${openList.length})</div>`;
            if (openList.length === 0) {
                html += `<div style="padding:8px 10px;background:#0B0E11;border:1px solid #2B313A;border-radius:8px;font-size:12px;color:#0ECB81;">✅ No open issues — all caught up!</div>`;
            } else {
                html += openList.map(i => renderGhIssueRow(i, false)).join('');
            }
            html += `<div style="font-size:11px;font-weight:700;color:#B7BDC6;text-transform:uppercase;letter-spacing:0.5px;margin-top:4px;">Recently Closed (Last ${closedList.length})</div>`;
            if (closedList.length === 0) {
                html += `<div style="padding:8px 10px;background:#0B0E11;border:1px solid #2B313A;border-radius:8px;font-size:12px;color:#848E9C;">No recently closed issues found.</div>`;
            } else {
                html += closedList.map(i => renderGhIssueRow(i, true)).join('');
            }
            containerEl.innerHTML = html;
            containerEl.querySelectorAll('.gh-issue-row').forEach(row => {
                row.addEventListener('click', () => {
                    const url = row.getAttribute('data-url');
                    if (url) window.electronAPI.openExternalUrl(url);
                });
            });
        } catch (err) {
            if (statusEl) {
                statusEl.style.color = '#F6465D';
                statusEl.textContent = `Error: ${err.message || 'Failed to load issues'}`;
            }
        }
        if (btnEl) btnEl.disabled = false;
    }

    document.getElementById('btnRefreshGithubIssues')?.addEventListener('click', () => loadGithubIssues(true));
    document.getElementById('btnOpenGithubIssuesRepo')?.addEventListener('click', () => {
        window.electronAPI?.openExternalUrl?.('https://github.com/wjoshua1984/miner-wars-clan-ops/issues');
    });

    document.getElementById('btnSubmitBugReport')?.addEventListener('click', async () => {
        const btn = document.getElementById('btnSubmitBugReport');
        const st = document.getElementById('bugReportStatus');
        const contact = document.getElementById('bugReportContact')?.value.trim() || '';
        const description = document.getElementById('bugReportDesc')?.value.trim() || '';
        const includeLogs = document.getElementById('bugReportIncludeLogs')?.checked !== false;
        const issueTypes = Array.from(document.querySelectorAll('input[name="bugIssueType"]:checked')).map(el => el.value);

        if (!description) {
            if (st) { st.style.color = '#F6465D'; st.textContent = 'Please enter a brief description first.'; }
            return;
        }
        if (btn) btn.disabled = true;
        if (st) { st.style.color = '#848E9C'; st.textContent = 'Capturing logs & sending report...'; }
        try {
            const res = await window.electronAPI.submitBugReport({ contact, description, includeLogs, issueTypes });
            if (res && res.ok) {
                if (st) {
                    st.style.color = '#0ECB81';
                    st.innerHTML = res.issueUrl
                        ? `✅ Sent! <a href="#" id="bugIssueLink" style="color:#F0B90B;text-decoration:underline;">View GitHub Issue</a>`
                        : '✅ Report sent to Telegram Support!';
                    document.getElementById('bugIssueLink')?.addEventListener('click', (e) => {
                        e.preventDefault();
                        window.electronAPI.openExternalUrl(res.issueUrl);
                    });
                }
                const descEl = document.getElementById('bugReportDesc');
                if (descEl) descEl.value = '';
                showToast('✓ Bug report sent!');
                loadGithubIssues(true);
            } else {
                if (st) { st.style.color = '#F6465D'; st.textContent = res?.error || 'Failed to send report.'; }
            }
        } catch (err) {
            if (st) { st.style.color = '#F6465D'; st.textContent = err.message || 'Error sending report.'; }
        }
        if (btn) btn.disabled = false;
    });

    // 8. Real-Time Telemetry Updates from In-Game Poller
    if (window.electronAPI) {
        window.electronAPI.onGameStatus((data) => {
            updateTelemetryUI(data);
        });

        window.electronAPI.onBlockCompleted?.(async (blocks) => {
            renderBlockHistory(blocks);
            await refreshWeeklyTopContributors();
            try {
                const freshRoster = await window.electronAPI.getRoster();
                renderRosterTable(freshRoster);
            } catch (_) { /* intentionally ignored */ }
            showToast('New Block Recorded in Learning Engine!');
        });

        window.electronAPI.onMultiplierAlertFired((evt) => {
            showToast(`🚨 ${evt.multiplier}x Multiplier Alert Dispatched!`);
        });

        window.electronAPI.onRosterUpdated(async (roster) => {
            await refreshWeeklyTopContributors();
            renderRosterTable(roster);
            showToast("Roster updated with fresh hashrates!");
        });

        window.electronAPI.onDiagnosticEvent((errObj) => {
            showToast(`⚠️ Diagnostic Event: ${errObj.title}`);
        });
    }

    function showToast(msg) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.textContent = msg;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2600);
    }


    // Running Log Controls
    document.getElementById('btnCopyRunningLogs')?.addEventListener('click', () => {
        const logBox = document.getElementById('runtimeActivityLog');
        if (!logBox || !logBox.value) {
            showToast("Log is empty!");
            return;
        }
        navigator.clipboard.writeText(logBox.value).then(() => {
            showToast("📋 Log copied to clipboard!");
        }).catch(() => {
            logBox.select();
            document.execCommand('copy');
            showToast("📋 Log copied to clipboard!");
        });
    });

    document.getElementById('btnOpenLogFile')?.addEventListener('click', async () => {
        await window.electronAPI.openLogFile();
        showToast("Opening activity.log...");
    });

    document.getElementById('btnRefreshRunningLogs')?.addEventListener('click', async () => {
        await loadRunningLogs();
        showToast("🔄 Activity log refreshed!");
    });

    if (window.electronAPI.onLogEntry) {
        window.electronAPI.onLogEntry((entry) => {
            const logBox = document.getElementById('runtimeActivityLog');
            if (logBox) {
                logBox.value += (logBox.value ? '\n' : '') + entry;
                logBox.scrollTop = logBox.scrollHeight;
            }
        });
    }

    
    // Manual Live Victory Alert Test
    document.getElementById('btnTestVictoryAlert')?.addEventListener('click', async () => {
        showToast("Dispatching Live Victory Alert Test...");
        if (window.electronAPI && typeof window.electronAPI.testVictoryAlert === 'function') {
            try {
                const res = await window.electronAPI.testVictoryAlert();
                if (res && res.ok) {
                    showToast("✅ Live Victory Test Dispatched to Admin Diagnostics!");
                } else {
                    showToast("❌ Failed: " + (res?.error || "Unknown error"));
                }
            } catch(e) {
                showToast("❌ Error: " + e.message);
            }
        } else {
            showToast("❌ testVictoryAlert API not available");
        }
    });

    // Open Screenshots Folder in Explorer
    
    // Capture Test Screenshot and Open Folder
    document.getElementById('btnTestCaptureScreenshot')?.addEventListener('click', async () => {
        showToast("📸 Capturing screenshot & streaming to Cloud...");
        try {
            if (window.electronAPI && typeof window.electronAPI.testCaptureScreenshot === 'function') {
                const res = await window.electronAPI.testCaptureScreenshot();
                if (res && res.ok) {
                    if (res.driveUrl) {
                        showToast("✅ Screenshot saved to PC & Google Drive!");
                    } else if (res.cloudUploaded) {
                        showToast("✅ Screenshot saved to PC!");
                    } else {
                        showToast("✅ Screenshot saved to PC (" + (res.cloudMessage || "Offline") + ")");
                    }
                } else {
                    showToast("❌ Capture failed: " + (res?.error || "Unknown error"));
                }
            } else {
                showToast("❌ testCaptureScreenshot API not ready. Please reload companion.");
            }
        } catch(e) {
            showToast("❌ Error: " + e.message);
        }
    });

    document.getElementById('btnOpenScreenshots')?.addEventListener('click', async () => {
        if (window.electronAPI && typeof window.electronAPI.openScreenshotsFolder === 'function') {
            await window.electronAPI.openScreenshotsFolder();
            showToast("Opening screenshots folder in Explorer...");
        }
    });


    // ==========================================
    // TWO-TIER RAFFLE SYSTEM UI
    // ==========================================
    let cachedRaffles = { active: [], history: [] };

    function renderRafflesUI(rafflesData) {
        cachedRaffles = rafflesData || { active: [], history: [] };
        const active = cachedRaffles.active || [];
        const scheduled = cachedRaffles.scheduled || [];
        const history = cachedRaffles.history || [];

        const badge = document.getElementById('raffleActiveCountBadge');
        if (badge) badge.textContent = `${active.length} / 2 Active`;

        const listEl = document.getElementById('activeRafflesList');
        if (listEl) {
            if (active.length === 0) {
                listEl.innerHTML = '<p class="helper-text">No active raffles running. Launch one on the left (up to 2 concurrent).</p>';
            } else {
                listEl.innerHTML = active.map(r => {
                    const totalTickets = Object.values(r.entries || {}).reduce((s, e) => s + (e.tickets || 0), 0);
                    const endStr = new Date(r.endsAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
                    const ruleText = r.type === 'upgrades'
                        ? '1 TH = 1 Ticket (no partials)'
                        : (r.mvpScoring === 'weighted' ? 'Weighted by Multiplier' : '1 Block = 1 Ticket');
                    return `
                        <div style="border:1px solid #2B313A;border-radius:8px;padding:10px;background:#12161C;">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                                <strong style="color:#F0B90B;">${esc(r.title)}</strong>
                                <span class="badge badge-green">${esc(String(r.cadence || '').toUpperCase())} • ${totalTickets} Tickets</span>
                            </div>
                            <div style="font-size:12px;color:#B7BDC6;margin:4px 0 8px 0;">
                                ${esc(r.prizeSummary)} • ${esc(ruleText)} • ${r.winnerCount > 1 ? 'Top ' + Number(r.winnerCount) + ' Podium' : '1 Winner'} • Ends ${esc(endStr)}
                            </div>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="btn-secondary btn-raffle-progress" data-id="${r.id}" data-kind="daily" style="font-size:11px;padding:4px 8px;">📊 Post Daily</button>
                                ${r.cadence === 'monthly' ? `<button type="button" class="btn-secondary btn-raffle-progress" data-id="${r.id}" data-kind="weekly" style="font-size:11px;padding:4px 8px;">📅 Post Weekly</button>` : ''}
                                <button type="button" class="btn-primary btn-raffle-draw" data-id="${r.id}" style="font-size:11px;padding:4px 8px;">🏆 Draw Winners</button>
                                <button type="button" class="btn-secondary btn-raffle-cancel" data-id="${r.id}" style="font-size:11px;padding:4px 8px;color:#F6465D;">🗑️ Cancel</button>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        const schedListEl = document.getElementById('scheduledRafflesList');
        if (schedListEl) {
            if (scheduled.length === 0) {
                schedListEl.innerHTML = '<p class="helper-text">No scheduled raffles queued.</p>';
            } else {
                schedListEl.innerHTML = scheduled.map(r => {
                    const startStr = new Date(r.startsAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
                    const endStr = new Date(r.endsAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
                    return `
                        <div style="border:1px dashed #2B313A;border-radius:8px;padding:8px 10px;background:#0F1318;">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                                <strong style="color:#EAECEF;">${esc(r.title)}</strong>
                                <span class="badge" style="background:#2B313A;color:#F0B90B;">🕒 SCHEDULED</span>
                            </div>
                            <div style="font-size:12px;color:#848E9C;margin:4px 0 6px 0;">
                                ${esc(r.prizeSummary)} • Starts ${esc(startStr)} • Ends ${esc(endStr)}
                            </div>
                            <button type="button" class="btn-secondary btn-raffle-cancel-sched" data-id="${r.id}" style="font-size:11px;padding:3px 8px;color:#F6465D;">🗑️ Remove</button>
                        </div>
                    `;
                }).join('');
            }
        }

        const sel = document.getElementById('raffleInspectSelect');
        if (sel) {
            const prevVal = sel.value;
            const all = [...active.map(r => ({ ...r, _tag: 'ACTIVE' })), ...history.map(r => ({ ...r, _tag: 'ENDED' }))];
            sel.innerHTML = all.length === 0
                ? '<option value="">No raffles yet</option>'
                : all.map(r => `<option value="${esc(r.id)}">[${esc(r._tag)}] ${esc(r.title)} (${esc(r.prizeSummary)})</option>`).join('');
            if (prevVal && all.some(r => r.id === prevVal)) sel.value = prevVal;
            else if (all.length > 0) sel.value = all[0].id;
            renderRaffleProgressTable(sel.value);
        }
    }

    function renderRaffleProgressTable(raffleId) {
        const tbody = document.getElementById('raffleProgressTbody');
        if (!tbody) return;
        const all = [...(cachedRaffles.active || []), ...(cachedRaffles.history || [])];
        const raffle = all.find(r => r.id === raffleId);
        if (!raffle) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#848E9C;">No raffle selected.</td></tr>';
            return;
        }
        const entries = Object.values(raffle.entries || {}).sort((a, b) => (b.tickets - a.tickets) || (b.rawUpgradedTH - a.rawUpgradedTH) || (b.rawWins - a.rawWins));
        if (entries.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#848E9C;">No entries recorded for this raffle yet.</td></tr>';
            return;
        }
        tbody.innerHTML = entries.map((e, idx) => {
            const statCol = raffle.type === 'upgrades'
                ? `+${Number(e.rawUpgradedTH || 0).toFixed(2)} TH`
                : `${e.rawWins || 0} win${(e.rawWins || 0) === 1 ? '' : 's'}`;
            const carryCol = raffle.type === 'upgrades'
                ? `${Number(e.carryoverTH || 0).toFixed(2)} / 1.00 TH`
                : '—';
            return `
                <tr>
                    <td>${idx + 1}</td>
                    <td><strong>${esc(e.name)}</strong></td>
                    <td class="text-gold"><strong>${e.tickets || 0}</strong></td>
                    <td>${statCol}</td>
                    <td style="color:#848E9C;">${carryCol}</td>
                </tr>
            `;
        }).join('');
    }

    document.getElementById('raffleTypeSelect')?.addEventListener('change', (e) => {
        const isMvp = e.target.value === 'mvp';
        const grp = document.getElementById('raffleMvpScoringGroup');
        const thGrp = document.getElementById('raffleThPerTicketGroup');
        if (grp) grp.style.display = isMvp ? 'block' : 'none';
        if (thGrp) thGrp.style.display = isMvp ? 'none' : 'block';
    });
    document.getElementById('rafflePrizeTypeSelect')?.addEventListener('change', (e) => {
        const isMiner = e.target.value === 'miner';
        const gmtEl = document.getElementById('raffleGmtFields');
        const minerEl = document.getElementById('raffleMinerFields');
        if (gmtEl) gmtEl.style.display = isMiner ? 'none' : 'block';
        if (minerEl) minerEl.style.display = isMiner ? 'grid' : 'none';
    });
    document.getElementById('raffleInspectSelect')?.addEventListener('change', (e) => {
        renderRaffleProgressTable(e.target.value);
    });

    document.getElementById('btnSaveRaffleChannel')?.addEventListener('click', async () => {
        if (!currentConfig) return;
        const el = document.getElementById('raffleTopicInput');
        if (el) currentConfig.channelRaffle = el.value.trim();
        await window.electronAPI.saveConfig(currentConfig);
        showToast('🎟️ Raffle Channel URL Saved!');
    });

    document.getElementById('btnSaveRaffleTemplates')?.addEventListener('click', async () => {
        if (!currentConfig) return;
        currentConfig.templates = currentConfig.templates || {};
        const o = document.getElementById('tmplRaffleOpening');
        const d = document.getElementById('tmplRaffleDaily');
        const w = document.getElementById('tmplRaffleWeekly');
        const win = document.getElementById('tmplRaffleWinners');
        if (o) currentConfig.templates.raffleOpening = o.value;
        if (d) currentConfig.templates.raffleDailyProgress = d.value;
        if (w) currentConfig.templates.raffleWeeklyProgress = w.value;
        if (win) currentConfig.templates.raffleWinners = win.value;
        await window.electronAPI.saveConfig(currentConfig);
        showToast('💾 Raffle Templates Saved!');
    });

    document.getElementById('raffleStartModeSelect')?.addEventListener('change', (e) => {
        const grp = document.getElementById('raffleCustomStartGroup');
        if (grp) grp.style.display = e.target.value === 'custom' ? 'block' : 'none';
    });

    function resolveScheduledStartIso() {
        const mode = document.getElementById('raffleStartModeSelect')?.value || 'now';
        if (mode === 'now') return null;
        const now = new Date();
        if (mode === 'nextCycle') {
            const day = now.getUTCDay();
            let daysUntilTue = (2 - day + 7) % 7;
            if (daysUntilTue === 0) daysUntilTue = 7;
            return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilTue, 0, 0, 0)).toISOString();
        }
        if (mode === 'nextMonth') {
            return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0)).toISOString();
        }
        const raw = document.getElementById('raffleCustomStartInput')?.value;
        if (!raw) return null;
        return new Date(raw + 'Z').toISOString();
    }

    document.getElementById('btnCreateRaffle')?.addEventListener('click', async () => {
        const startsAt = resolveScheduledStartIso();
        const opts = {
            startsAt,
            title: document.getElementById('raffleTitleInput')?.value.trim(),
            type: document.getElementById('raffleTypeSelect')?.value || 'mvp',
            cadence: document.getElementById('raffleCadenceSelect')?.value || 'weekly',
            mvpScoring: document.getElementById('raffleMvpScoringSelect')?.value || 'flat',
            thPerTicket: Math.max(1, parseInt(document.getElementById('raffleThPerTicketInput')?.value || '1', 10) || 1),
            winnerCount: parseInt(document.getElementById('raffleWinnerCountSelect')?.value || '1', 10),
            prizeType: document.getElementById('rafflePrizeTypeSelect')?.value || 'gmt',
            prizeGmtAmount: document.getElementById('raffleGmtAmountInput')?.value.trim() || '100',
            prizeMinerTH: document.getElementById('raffleMinerThInput')?.value.trim() || '1',
            prizeMinerEff: document.getElementById('raffleMinerEffInput')?.value.trim() || '20',
            destination: document.getElementById('raffleDestSelect')?.value || 'raffle',
            postOpening: true
        };
        const res = await window.electronAPI.createRaffle(opts);
        if (res && res.ok) {
            showToast(res.raffle.status === 'scheduled' ? `🕒 Scheduled "${res.raffle.title}"!` : `🎟️ Launched "${res.raffle.title}"!`);
            renderRafflesUI(await window.electronAPI.getRaffles());
        } else {
            showToast(`⚠️ ${res?.error || 'Could not launch raffle'}`);
        }
    });

    document.getElementById('activeRafflesList')?.addEventListener('click', async (e) => {
        const progBtn = e.target.closest('.btn-raffle-progress');
        if (progBtn) {
            const res = await window.electronAPI.sendRaffleProgress(progBtn.dataset.id, progBtn.dataset.kind);
            showToast(res?.ok ? '📊 Progress update posted to Telegram!' : `⚠️ ${res?.error || 'Failed to post progress'}`);
            return;
        }
        const drawBtn = e.target.closest('.btn-raffle-draw');
        if (drawBtn) {
            const res = await window.electronAPI.drawRaffleWinners(drawBtn.dataset.id);
            if (res?.ok) {
                const names = (res.winners || []).map(w => `#${w.place} ${w.name}`).join(', ') || 'No eligible tickets';
                showToast(`🎉 Winner(s) drawn: ${names}`);
                renderRafflesUI(await window.electronAPI.getRaffles());
            } else {
                showToast(`⚠️ ${res?.error || 'Draw failed'}`);
            }
            return;
        }
        const cancelBtn = e.target.closest('.btn-raffle-cancel');
        if (cancelBtn) {
            if (!confirm('Cancel this raffle?\n\nThis will stop tracking tickets and delete the Raffle Opening message from Telegram.')) {
                return;
            }
            const res = await window.electronAPI.cancelRaffle(cancelBtn.dataset.id);
            showToast(res?.deletedTelegramMsg ? '🗑️ Raffle cancelled & Telegram opening post deleted.' : '🗑️ Raffle cancelled.');
            renderRafflesUI(await window.electronAPI.getRaffles());
        }
    });

    document.getElementById('scheduledRafflesList')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('.btn-raffle-cancel-sched');
        if (!btn) return;
        await window.electronAPI.cancelRaffle(btn.dataset.id);
        showToast('🗑️ Scheduled raffle removed.');
        renderRafflesUI(await window.electronAPI.getRaffles());
    });

    if (window.electronAPI && typeof window.electronAPI.onRafflesUpdated === 'function') {
        window.electronAPI.onRafflesUpdated((data) => renderRafflesUI(data));
    }

    // Initial load
    await refreshAllDashboardData();
    if (window.electronAPI?.getRaffles) { try { renderRafflesUI(await window.electronAPI.getRaffles()); } catch(e) { /* intentionally ignored */ } }
});

// Browser Session Import (bypass Google OAuth / Cloudflare Turnstile in embedded view)
document.getElementById('btnOpenGoMiningBrowser')?.addEventListener('click', () => {
    window.electronAPI.openExternalUrl('https://app.gomining.com/miner-wars/mining');
});

document.getElementById('btnCopySessionGrabber')?.addEventListener('click', () => {
    const cmd = '(() => { const j = JSON.stringify({ ls: Object.fromEntries(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)])), ss: Object.fromEntries(Object.keys(sessionStorage).map(k=>[k,sessionStorage.getItem(k)])), cookie: document.cookie }); try { copy(j); } catch(_) { /* intentionally ignored */ } console.log("COPIED! Paste into Miner Wars Clan Ops:"); return j; })()';
    navigator.clipboard.writeText(cmd);
    const st = document.getElementById('sessionImportStatus');
    if (st) { st.style.color = '#0ECB81'; st.textContent = '✓ Console command copied! Paste in Chrome F12 Console on app.gomining.com.'; }
});

document.getElementById('btnImportGoMiningSession')?.addEventListener('click', async () => {
    const inp = document.getElementById('sessionImportInput');
    const st = document.getElementById('sessionImportStatus');
    const raw = inp ? inp.value.trim() : '';
    if (!raw) {
        if (st) { st.style.color = '#F6465D'; st.textContent = 'Paste the session JSON from Chrome first.'; }
        return;
    }
    if (st) { st.style.color = '#848E9C'; st.textContent = 'Applying session...'; }
    const res = await window.electronAPI.importGoMiningSession(raw);
    if (res && res.ok) {
        if (st) { st.style.color = '#0ECB81'; st.textContent = `✓ Imported ${res.count} keys! Switching to Game Arena...`; }
        if (inp) inp.value = '';
        setTimeout(() => { document.querySelector('.nav-tab[data-tab="tab-game"]')?.click(); }, 800);
    } else {
        if (st) { st.style.color = '#F6465D'; st.textContent = res?.error || 'Import failed.'; }
    }
});

// OTA Update Controls (10-version mandatory threshold + manual Check/Update)
function renderOtaStatus(d) {
    if (!d) return;
    const verBadge = document.getElementById('otaCurrentVerBadge');
    const txt = document.getElementById('otaUpdateStatusText');
    const applyBtn = document.getElementById('btnApplyOtaNow');
    const chk = document.getElementById('chkAutoUpdateAlways');
    if (verBadge && d.currentVersion) verBadge.textContent = 'v' + d.currentVersion;
    if (chk && typeof d.autoUpdateAlways === 'boolean') chk.checked = d.autoUpdateAlways;
    if (d.updateAvailable) {
        if (txt) {
            txt.style.color = '#F0B90B';
            txt.textContent = `Update v${d.latestVersion} available${d.mandatory ? ' (Required)' : ''}`;
        }
        if (applyBtn) {
            applyBtn.style.display = 'inline-block';
            applyBtn.textContent = `⬇️ Update to v${d.latestVersion}`;
        }
    } else {
        if (txt) { txt.style.color = '#0ECB81'; txt.textContent = `Up to date (v${d.latestVersion || d.currentVersion})`; }
        if (applyBtn) applyBtn.style.display = 'none';
    }
}

window.electronAPI?.getOtaStatus?.().then(renderOtaStatus).catch(() => {});
window.electronAPI?.onOtaUpdateStatus?.(renderOtaStatus);

document.getElementById('btnCheckOtaUpdates')?.addEventListener('click', async () => {
    const txt = document.getElementById('otaUpdateStatusText');
    if (txt) { txt.style.color = '#848E9C'; txt.textContent = 'Checking for updates...'; }
    const d = await window.electronAPI.checkOtaUpdates();
    renderOtaStatus(d);
});

document.getElementById('btnApplyOtaNow')?.addEventListener('click', async () => {
    const txt = document.getElementById('otaUpdateStatusText');
    if (txt) { txt.style.color = '#F0B90B'; txt.textContent = 'Downloading & applying update...'; }
    await window.electronAPI.applyOtaUpdateNow();
});

document.getElementById('chkAutoUpdateAlways')?.addEventListener('change', async (e) => {
    await window.electronAPI.setAutoUpdateAlways(e.target.checked);
});
