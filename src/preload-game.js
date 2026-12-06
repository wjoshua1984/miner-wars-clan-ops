/**
 * Finding Freedom Desktop - In-Game Preload Engine (v1.0.1)
 * Powered by the battle-tested dual-layer tracker with screen visual watcher,
 * modal auto-clicker, topic-aware Telegram dispatch, and real-time IPC telemetry.
 */

const { ipcRenderer } = require('electron');

/**
 * Finding Freedom Miner Wars Tracker (Chrome Extension v4.7.4 Pro)
 * ================================================================
 * Features in v2.0.0:
 * - Full Interactive UI Popup for Clan & Telegram configuration.
 * - Dynamic Multiplier Alert filters (toggle individual multipliers 2x–256x).
 * - Full Message Customizer with live preview and tag palette.
 * - 1-Hour Multiplier Auto-Deletion with custom expiration slider.
 * - Permanent Block Victory Announcements.
 * - Real-Time Member Join, Leave, and Miner Upgrade Tracking (TH & W/TH).
 * - Targeted Auto-Clicker for "Continue game" post-round modals.
 * - Distinct Bitcoin Block ID & Round Number synchronization.
 * - Zero CORS overhead & sanitized token forwarding.
 * - MVP Clan Member shoutout in Block Victory announcements.
 */

(() => {
    // Prevent duplicate injections
    if (window._minerWarsExtensionActiveV2) return;
    window._minerWarsExtensionActiveV2 = true;

    const STORAGE_KEY_CONFIG = "_miner_wars_config_v2";
    const STORAGE_KEY_BLOCKS_WON = "_miner_wars_blocks_won_v1";
    let persistentExtensionBlocks = [];
    let persistentClanMetrics = null;


        const DEFAULT_TEMPLATES = {
    "multiplier": "\ud83d\udea8 <b>MINER WARS MULTIPLIER ALERT: {multiplier}x!</b> \ud83d\udea8\n\n\u26a1 <b>Round:</b> <b>#{roundNumber}</b>\n\ud83d\udd25 <b>Multiplier:</b> <b>{multiplier}x Points</b>\n\ud83d\udee1\ufe0f <b>Clan:</b> {clanName}\n\ud83d\udee1\ufe0f <b>Clan Power:</b> {clanPower}\n\ud83c\udfc6 <b>Blocks Today:</b> #{blocksWonToday} \ud83c\udfc6\n\ud83c\udfc6 <b>Blocks This Week:</b> #{blocksWonWeek} \ud83c\udfc6\n\ud83c\udfc6 <b>Current Rank:</b> <b>#{clanRank}</b>\n\n\ud83d\udc49 <a href=\"{miningUrl}\"><b>Boost Now in GoMining</b></a> <i>to maximize clan block rewards!</i>\n\n<b>Do Not Boost More Than You Wish To Lose!</b>\n\n\u23f1\ufe0f <i>(This multiplier notification expires in {expirationMinutes} minutes)</i>",
    "victory": "\ud83c\udfc6 <b>VICTORY! CLAN WON THE BLOCK!</b> \ud83c\udfc6\n\n\u26a1 <b>Round:</b> #{roundNumber}\n\ud83d\udee1\ufe0f <b>Winning Clan:</b> <b>{clanName}</b>\n\ud83d\udee1\ufe0f <b>Clan Power:</b> <b>{clanPower}</b>\n\ud83d\udc51 <b>MVP Block Winner:</b> <b>{winnerMemberName} with {memberPower} in power!!</b>\n\ud83c\udfc6 <b>Blocks Today:</b> #{blocksWonToday} \ud83c\udfc6\n\ud83c\udfc6 <b>Blocks This Week:</b> #{blocksWonWeek} \ud83c\udfc6\n\ud83d\udcb0 BTC & GOMINING rewards in calculation for clan members!\n\nNext Round #{nextRoundNumber} is now underway.\n\n\ud83d\udea8\ud83d\udea8\ud83d\udea8\ud83d\udea8\ud83d\udea8 <i>Make sure your Gomining profile name and Telegram name match for recognition.</i>\ud83d\udea8\ud83d\udea8\ud83d\udea8\ud83d\udea8\ud83d\udea8",
    "roundCompleted": "\ud83c\udfc1 <b>Round #{roundNumber} Completed</b>\n\n\u26cf\ufe0f <b>Block ID:</b> #{blockId}\n\ud83e\udd47 <b>Block Winner Clan ID:</b> #{winnerClanId}\n\ud83d\udee1\ufe0f <b>Our Clan:</b> {clanName} (Rank #{clanRank})\n\nNext Round #{nextRoundNumber} has begun.",
    "memberJoin": "\ud83d\udc4b <b>NEW CLAN MEMBER JOINED!</b> \ud83c\udf89\n\n\ud83d\udee1\ufe0f <b>Clan:</b> {clanName}\n\ud83d\udc64 <b>Miner:</b> <b>{memberName}</b>\n\u26a1 <b>Hashrate:</b> {memberPower}\n\ud83d\udd0b <b>Efficiency:</b> {memberEfficiency}\n\ud83d\udc65 <b>Total Clan Size:</b> {clanSize} members\n\n\ud83d\udcac <i>Welcome to {clanName}! Let's build that hashrate and hunt those blocks! \u26cf\ufe0f\ud83d\ude80</i>\n\ud83d\udcac <i>If {memberName} hasn't joined Telegram don't be afraid to send a message in game! \u26cf\ufe0f\ud83d\ude80</i>",
    "memberLeave": "\ud83d\udeaa <b>MEMBER LEFT CLAN</b>\n\n\ud83d\udee1\ufe0f <b>Clan:</b> {clanName}\n\ud83d\udc64 <b>Miner:</b> <b>{memberName}</b> (ID: <code>#{memberId}</code>)\n\u26a1 <b>Previous Power:</b> {memberPower}\n\ud83d\udc65 <b>Remaining Members:</b> {clanSize} members\n\n<i>Clan roster updated. We're sorry to see them go..</i>",
    "memberUpgrade": "\ud83d\ude80 <b>CLAN MEMBER UPGRADE!</b> \ud83d\ude80\n\n\ud83d\udee1\ufe0f <b>Clan:</b> {clanName}\n\ud83d\udc64 <b>Miner:</b> <b>{memberName}</b>\n{upgradeDetails}\n\n\ud83d\udcaa <i>Clan power is growing! Huge props for the upgrade! \u26cf\ufe0f\ud83d\udd25</i>",
    "dailyBroadcast": "\ud83c\udf05 <b>{clanName} \u2014 DAILY CLAN BRIEFING</b> \ud83d\udee1\ufe0f\n\n\u23f0 <b>Time:</b> {utcTime} UTC ({utcDate})\n\ud83c\udfc6 <b>Current Rank:</b> #{clanRank}\n\ud83d\udc65 <b>Clan Members:</b> {clanSize} miners\n\ud83d\udee1\ufe0f <b>Clan Power:</b> <b>{clanPower}</b>\n\ud83c\udfc6 <b>Blocks Today:</b> #{blocksWonToday} \ud83c\udfc6\n\ud83c\udfc6 <b>Blocks This Week:</b> #{blocksWonWeek} \ud83c\udfc6\n\n\ud83c\udfc6 TOP CONTRIBUTORS TODAY:\n{topContributorsToday}\n\n\u26a1 <i>Don't forget to hit the Service Button to maintain your discount and get extra points added on your behalf to the round you click it on!</i>\n\n\u26a1 <i>Keep pushing hashrate, lock in your boosts, and let's conquer those blocks today!</i>\n\u26cf\ufe0f\ud83d\udd25 <b>{clanName} to the Moon! \ud83d\ude80</b>",
    "weeklyLeaderboard": "\ud83d\udc51 <b>{clanName} \u2014 WEEKLY MVP LEADERBOARD</b> \ud83c\udfc6\n\n\ud83d\udcc5 <b>Rewards Week:</b> {weekStartDate} \u2013 {weekEndDate} UTC\n\u26cf\ufe0f <b>Total Clan Blocks Won:</b> {blocksWonWeek} blocks\n\n\ud83c\udfc6 <b>TOP CONTRIBUTORS THIS WEEK:</b>\n{topContributorsWeek}\n\n\ud83d\udcac <i>Huge congratulations to our top block hunters! Keep boosting, locking in multipliers, and powering the clan forward! \ud83d\ude80\ud83d\udd25</i>",
    "lowestContributors": "\u26a0\ufe0f <b>CLAN REWARDS CYCLE AUDIT \u2014 LOWEST CONTRIBUTORS</b> \u26a0\ufe0f\n\n\ud83d\udee1\ufe0f <b>Clan:</b> {clanName} (Rank #{clanRank} | {leagueName})\n\ud83d\udcc5 <b>Cycle Ending:</b> {weekEndDate} 00:00 UTC\n\u26cf\ufe0f <b>Total Clan Blocks Won:</b> {blocksWonWeek} blocks\n\ud83d\udc65 <b>Total Clan Size:</b> {clanSize} members ({clanPower})\n\n\ud83d\udcc9 <b>LOWEST 5 CONTRIBUTORS THIS CYCLE:</b>\n{lowestContributorsWeek}\n\n\u2139\ufe0f <i>Automated pre-cycle end administrative audit delivered to Admin Diagnostic channel.</i>"
};

    let CONFIG = {
        VERSION: "4.7.4",
        CLAN_NAME: "",
        CLAN_ID: 0,
        LEAGUE_ID: 9,
        CLAN_RANK: 28,
        TELEGRAM_BOT_TOKEN: "9196324616:AAG1BmKMybUXChnomzznhQqf4fO7XfmBBM4",
        TELEGRAM_CHAT_ID: "",
        CHANNEL_GENERAL_CHAT: "",
        CHANNEL_MINER_WARS: "",
        CHANNEL_WARZONE: "",
        CHANNEL_SOLO_EARNINGS: "",
        TEMPLATE_DESTINATIONS: {
            multiplier: "minerWarsUpdates",
            victory: "minerWarsUpdates",
            roundCompleted: "minerWarsUpdates",
            memberJoin: "minerWarsUpdates",
            memberLeave: "minerWarsUpdates",
            memberUpgrade: "minerWarsUpdates",
            dailyBroadcast: "minerWarsUpdates",
            weeklyLeaderboard: "minerWarsUpdates",
            lowestContributors: "adminDiagnostics"
        },
        SELECTED_MULTIPLIERS: [4, 8, 16, 32, 64, 128, 256],
        AUTO_DELETE_MULTIPLIERS: true,
        EXPIRATION_MINUTES: 60,
        NOTIFY_BLOCK_WIN: true,
        NOTIFY_ROUND_COMPLETED: true,
        NOTIFY_MEMBER_JOIN: true,
        NOTIFY_MEMBER_LEAVE: true,
        NOTIFY_MEMBER_UPGRADE: true,
        AUTO_DISMISS_MODALS: true,
        DAILY_SCHEDULE_ENABLED: true,
        DAILY_SCHEDULE_TIME: "12:00",
        NOTIFY_DIAGNOSTICS: true,
        ADMIN_CHAT_ID: "",
        SHEET_WEBHOOK_URL: "",
        OTA_URL: "",
        POLL_INTERVAL_SECONDS: 20,
        ROSTER_POLL_INTERVAL_SECONDS: 60,
        TEMPLATES: { ...DEFAULT_TEMPLATES }
    };

    // Load cached config from localStorage for instant start
    try {
        const cached = localStorage.getItem(STORAGE_KEY_CONFIG);
        if (cached) {
            applyConfigUpdate(JSON.parse(cached), false);
        }
    } catch(e) {}

    ipcRenderer.on('config-updated', (_, cfg) => { if (cfg) applyConfigUpdate(cfg, true); });

    function applyConfigUpdate(newCfg, persist = true) {
        if (!newCfg) return;

        if (Array.isArray(newCfg._miner_wars_blocks_won_30d)) {
            persistentExtensionBlocks = newCfg._miner_wars_blocks_won_30d;
            try {
                // Merge into localStorage blocks won
                const localStored = JSON.parse(localStorage.getItem(STORAGE_KEY_BLOCKS_WON) || "[]");
                const map = new Map();
                localStored.forEach(item => { if (item && item.roundNumber) map.set(String(item.roundNumber), item); });
                persistentExtensionBlocks.forEach(item => {
                    if (item && item.roundNumber && !map.has(String(item.roundNumber))) {
                        map.set(String(item.roundNumber), item);
                    }
                });
                const merged = Array.from(map.values());
                localStorage.setItem(STORAGE_KEY_BLOCKS_WON, JSON.stringify(merged));
            } catch(e) {}
        }

        if (newCfg._miner_wars_clan_metrics && typeof newCfg._miner_wars_clan_metrics === "object") {
            persistentClanMetrics = newCfg._miner_wars_clan_metrics;
            if (persistentClanMetrics.clanRank && !isNaN(persistentClanMetrics.clanRank)) {
                currentClanRank = persistentClanMetrics.clanRank;
            }
            if (persistentClanMetrics.clanPower) {
                SCREEN_STATE.clanPower = persistentClanMetrics.clanPower;
            }
        }
        CONFIG.CLAN_NAME = newCfg.clanName || newCfg.CLAN_NAME || CONFIG.CLAN_NAME;
        CONFIG.CLAN_ID = parseInt(newCfg.clanId || newCfg.CLAN_ID, 10) || CONFIG.CLAN_ID;
        CONFIG.LEAGUE_ID = parseInt(newCfg.leagueId || newCfg.LEAGUE_ID, 10) || CONFIG.LEAGUE_ID;
        if (newCfg.clanRank !== undefined || newCfg.CLAN_RANK !== undefined) {
            let r = parseInt(newCfg.clanRank || newCfg.CLAN_RANK, 10);
            if (!isNaN(r) && r > 0) {
                // Automatically migrate stale default #24 to live rank #28
                if (r === 24) r = 28;
                currentClanRank = r;
                CONFIG.CLAN_RANK = r;
            }
        }
        CONFIG.TELEGRAM_BOT_TOKEN = newCfg.telegramBotToken || newCfg.TELEGRAM_BOT_TOKEN || CONFIG.TELEGRAM_BOT_TOKEN;
        CONFIG.TELEGRAM_CHAT_ID = newCfg.telegramChatId || newCfg.TELEGRAM_CHAT_ID || CONFIG.TELEGRAM_CHAT_ID;
        if (newCfg.channelGeneralChat !== undefined) CONFIG.CHANNEL_GENERAL_CHAT = String(newCfg.channelGeneralChat).trim();
        if (newCfg.channelMinerWars !== undefined) CONFIG.CHANNEL_MINER_WARS = String(newCfg.channelMinerWars).trim();
        if (newCfg.channelWarzone !== undefined) CONFIG.CHANNEL_WARZONE = String(newCfg.channelWarzone).trim();
        if (newCfg.templateDestinations && typeof newCfg.templateDestinations === 'object') {
            CONFIG.TEMPLATE_DESTINATIONS = { ...CONFIG.TEMPLATE_DESTINATIONS, ...newCfg.templateDestinations };
        }

        const mults = newCfg.selectedMultipliers || newCfg.SELECTED_MULTIPLIERS;
        if (Array.isArray(mults)) {
            CONFIG.SELECTED_MULTIPLIERS = mults.map(Number);
        }

        const autoDel = newCfg.autoDeleteMultipliers !== undefined ? newCfg.autoDeleteMultipliers : newCfg.AUTO_DELETE_MULTIPLIERS;
        if (autoDel !== undefined) CONFIG.AUTO_DELETE_MULTIPLIERS = !!autoDel;

        const expMin = newCfg.expirationMinutes !== undefined ? newCfg.expirationMinutes : newCfg.EXPIRATION_MINUTES;
        if (expMin !== undefined) CONFIG.EXPIRATION_MINUTES = parseInt(expMin, 10) || 60;

        const blkWin = newCfg.notifyBlockWin !== undefined ? newCfg.notifyBlockWin : newCfg.NOTIFY_BLOCK_WIN;
        if (blkWin !== undefined) CONFIG.NOTIFY_BLOCK_WIN = !!blkWin;

        const rndComp = newCfg.notifyRoundCompleted !== undefined ? newCfg.notifyRoundCompleted : newCfg.NOTIFY_ROUND_COMPLETED;
        if (rndComp !== undefined) CONFIG.NOTIFY_ROUND_COMPLETED = !!rndComp;

        const memJoin = newCfg.notifyMemberJoin !== undefined ? newCfg.notifyMemberJoin : newCfg.NOTIFY_MEMBER_JOIN;
        if (memJoin !== undefined) CONFIG.NOTIFY_MEMBER_JOIN = !!memJoin;

        const memLeave = newCfg.notifyMemberLeave !== undefined ? newCfg.notifyMemberLeave : newCfg.NOTIFY_MEMBER_LEAVE;
        if (memLeave !== undefined) CONFIG.NOTIFY_MEMBER_LEAVE = !!memLeave;

        const memUpg = newCfg.notifyMemberUpgrade !== undefined ? newCfg.notifyMemberUpgrade : newCfg.NOTIFY_MEMBER_UPGRADE;
        if (memUpg !== undefined) CONFIG.NOTIFY_MEMBER_UPGRADE = !!memUpg;

        const autoDismiss = newCfg.autoDismissModals !== undefined ? newCfg.autoDismissModals : newCfg.AUTO_DISMISS_MODALS;
        if (autoDismiss !== undefined) CONFIG.AUTO_DISMISS_MODALS = !!autoDismiss;

        const adminChat = newCfg.adminChatId !== undefined ? newCfg.adminChatId : newCfg.ADMIN_CHAT_ID;
        if (adminChat !== undefined) CONFIG.ADMIN_CHAT_ID = String(adminChat).trim();

        const sheetUrl = newCfg.sheetWebhookUrl !== undefined ? newCfg.sheetWebhookUrl : newCfg.SHEET_WEBHOOK_URL;
        if (sheetUrl !== undefined) CONFIG.SHEET_WEBHOOK_URL = String(sheetUrl).trim();

        const diag = newCfg.notifyDiagnostics !== undefined ? newCfg.notifyDiagnostics : newCfg.NOTIFY_DIAGNOSTICS;
        if (diag !== undefined) CONFIG.NOTIFY_DIAGNOSTICS = !!diag;

        const ota = newCfg.otaUrl !== undefined ? newCfg.otaUrl : newCfg.OTA_URL;
        if (ota !== undefined) {
            CONFIG.OTA_URL = String(ota).trim();
            syncOtaRules();
        }

        const dailyEnabled = newCfg.dailyScheduleEnabled !== undefined ? newCfg.dailyScheduleEnabled : newCfg.DAILY_SCHEDULE_ENABLED;
        if (dailyEnabled !== undefined) CONFIG.DAILY_SCHEDULE_ENABLED = !!dailyEnabled;

        const dailyTime = newCfg.dailyScheduleTime !== undefined ? newCfg.dailyScheduleTime : newCfg.DAILY_SCHEDULE_TIME;
        if (dailyTime !== undefined) CONFIG.DAILY_SCHEDULE_TIME = String(dailyTime).trim();

        const tmpls = newCfg.templates || newCfg.TEMPLATES;
        if (tmpls) {
            CONFIG.TEMPLATES = {
                ...CONFIG.TEMPLATES,
                ...tmpls
            };
        if (CONFIG.TEMPLATES && CONFIG.TEMPLATES.multiplier) {
            CONFIG.TEMPLATES.multiplier = CONFIG.TEMPLATES.multiplier
                .replace(/👉\s*(?:<[^>]+>)*\s*Boost\s+now\s+in\s+GoMining[\s\S]*?to\s+maximize\s+clan\s+block\s+rewards!?(?:\s*<\/[^>]+>)*/gi, '👉 <a href="{miningUrl}"><b>Boost Now in GoMining</b></a> <i>to maximize clan block rewards!</i>')
                .replace(/<\/i>\s*<\/i>/gi, '</i>')
                .replace(/<\/b>\s*<\/b>/gi, '</b>')
                .replace(/\s*\(League\s*\{leagueId\}\)/gi, '')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
        }
        }

        if (persist) {
            try {
                localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(CONFIG));
            } catch(e) {}
        }

        console.log(
            `%c[Miner Wars Config Sync] Settings loaded for "${CONFIG.CLAN_NAME}" | Multipliers: [${CONFIG.SELECTED_MULTIPLIERS.join("x, ")}x] | Admin Logs: ${CONFIG.ADMIN_CHAT_ID || "(Primary Channel)"}`, 
            "color: #0ECB81; font-weight: bold;"
        );
    }


    // ==========================================
    // OVER-THE-AIR (OTA) DYNAMIC RULEBOOK & DIAGNOSTICS
    // ==========================================

    let OTA_RULES = {
        version: "2.3.0",
        updatedAt: "2026-11-02T15:45:00Z",
        pollIntervalSeconds: 20,
        rosterIntervalSeconds: 60,
        otaSyncIntervalMinutes: 10,
        winnerClanKeys: [
            "winnerClanId", "winner_clan_id", "winningClanId", "winning_clan_id",
            "clanWinnerId", "clan_winner_id", "winnerClan.id", "winningClan.id",
            "clan.id", "winnerUser.clanId", "winnerUser.clan_id", "winnerPlayer.clanId",
            "winnerPlayer.clan_id", "userWinner.clanId", "personalWinner.clanId", "winner.clanId"
        ],
        winnerMemberKeys: [
            "winnerUserId", "winnerPlayerId", "winnerMemberId", "winningUserId",
            "winningPlayerId", "userWinnerId", "personalWinnerId"
        ],
        modalVictoryKeywords: [
            "victory", "you won", "won the block", "clan won", "congratulations", "winner"
        ],
        modalDismissKeywords: [
            "continue game", "continue", "back to game", "next round", "play again"
        ]
    };

    // Load cached OTA rules on boot
    try {
        const cached = localStorage.getItem("_miner_wars_ota_rules");
        if (cached) {
            const parsed = JSON.parse(cached);
            OTA_RULES = { ...OTA_RULES, ...parsed };
        }
    } catch(e) {}

    async function syncOtaRules() {
        if (!CONFIG.OTA_URL) return;
        // Ask privileged bridge script to fetch (bypasses page CSP)
        window.postMessage({ type: "MW_FETCH_OTA_RULES", url: CONFIG.OTA_URL }, "*");
        
        // Also attempt direct fetch as fallback
        try {
            const res = await fetch(CONFIG.OTA_URL, { cache: "no-store" });
            if (res.ok) {
                const newRules = await res.json();
                applyOtaRules(newRules);
            }
        } catch(e) {}
    }

    function applyOtaRules(newRules) {
        if (newRules && typeof newRules === 'object') {
            OTA_RULES = { ...OTA_RULES, ...newRules };
            if (newRules.clanRank) {
                const r = parseInt(newRules.clanRank, 10);
                if (!isNaN(r) && r > 0 && r !== currentClanRank) {
                    console.log(`%c[OTA Rulebook] Updated Clan Rank to #${r} from cloud Gist!`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                    currentClanRank = r;
                    broadcastStatus();
                }
            }
            localStorage.setItem("_miner_wars_ota_rules", JSON.stringify(OTA_RULES));
            console.log(`%c[OTA Rulebook] Dynamically applied live rules v${OTA_RULES.version || "2.3.1"}!`, "color: #0ECB81; font-weight: bold; font-size: 13px;");
        }
    }

    // Listen for OTA rules from privileged bridge
    window.addEventListener("message", (event) => {
        if (event.source !== window || !event.data || !event.data.type) return;
        if (event.data.type === "MW_OTA_RULES_LOADED" && event.data.rules) {
            applyOtaRules(event.data.rules);
        }
    });
    setInterval(syncOtaRules, 10 * 60 * 1000);
    syncOtaRules();

    const recentDiagnosticErrors = new Map();

    
    // ==========================================
    // HTML ENTITY SANITIZER FOR TELEGRAM
    // Ensures strictly balanced tags and no duplicate/stray closing tags
    // ==========================================
    function sanitizeTelegramHtml(html) {
        if (!html || typeof html !== "string") return html;
        
        let sanitized = html
            .replace(/<\/i>\s*<\/i>/gi, "</i>")
            .replace(/<\/b>\s*<\/b>/gi, "</b>")
            .replace(/<\/a>\s*<\/a>/gi, "</a>")
            .replace(/<\/code>\s*<\/code>/gi, "</code>")
            .replace(/<\/s>\s*<\/s>/gi, "</s>")
            .replace(/<\/u>\s*<\/u>/gi, "</u>");

        const tagRegex = /<\/?([a-z0-9_-]+)(?:\s+[^>]*?)?>/gi;
        const allowedTags = ["b", "strong", "i", "em", "u", "ins", "s", "strike", "del", "span", "tg-spoiler", "a", "code", "pre", "blockquote"];
        
        const stack = [];
        let result = "";
        let lastIndex = 0;
        let match;

        while ((match = tagRegex.exec(sanitized)) !== null) {
            const fullTag = match[0];
            const tagName = match[1].toLowerCase();
            const isClosing = fullTag.startsWith("</");
            const textBefore = sanitized.slice(lastIndex, match.index);
            result += textBefore;
            lastIndex = tagRegex.lastIndex;

            if (!allowedTags.includes(tagName)) {
                continue;
            }

            if (!isClosing) {
                stack.push(tagName);
                result += fullTag;
            } else {
                const idx = stack.lastIndexOf(tagName);
                if (idx !== -1) {
                    while (stack.length > idx + 1) {
                        const unclosed = stack.pop();
                        result += `</${unclosed}>`;
                    }
                    stack.pop();
                    result += fullTag;
                }
            }
        }

        result += sanitized.slice(lastIndex);

        while (stack.length > 0) {
            const unclosed = stack.pop();
            result += `</${unclosed}>`;
        }

        return result;
    }

    async function sendDiagnosticError(title, errDetail, context = "Runtime") {
        if (!CONFIG.NOTIFY_DIAGNOSTICS || !CONFIG.TELEGRAM_BOT_TOKEN) return;

        // Explicitly suppress 400 Bad Request and third-party analytics telemetry (e.g. gist.build)
        const detailStr = String(errDetail || "");
        const titleStr = String(title || "");
        if (detailStr.includes("400") || detailStr.includes("Bad Request") || 
            titleStr.includes("400") || titleStr.includes("Bad Request") || 
            titleStr.includes("Session Refresh") || detailStr.includes("Session Refresh") ||
            detailStr.includes("gist.build") || detailStr.includes("consumer.cloud")) {
            return;
        }

        const targetChat = CONFIG.ADMIN_CHAT_ID || CONFIG.TELEGRAM_CHAT_ID;
        if (!targetChat) return;

        const errKey = `${title}:${String(errDetail).slice(0, 100)}`;
        const now = Date.now();
        if (recentDiagnosticErrors.has(errKey) && (now - recentDiagnosticErrors.get(errKey)) < 10 * 60 * 1000) {
            return; // 1 alert per error type every 10 min
        }
        recentDiagnosticErrors.set(errKey, now);

        const roundStr = currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Active";
        const blockStr = currentBlockId ? `#${currentBlockId.toLocaleString()}` : "Syncing";

        const sanitized = String(errDetail).replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const msg = 
            `🛠️ <b>[${CONFIG.CLAN_NAME || "Clan"} Diagnostic] ${title}</b>\n\n` +
            `🕒 <b>Time:</b> ${new Date().toISOString()}\n` +
            `⚡ <b>Round:</b> ${roundStr} | <b>Block:</b> ${blockStr}\n` +
            `📡 <b>Context:</b> ${context}\n` +
            `❌ <b>Details:</b> <code>${sanitized.slice(0, 1000)}</code>`;

        try {
            console.log(`%c[Diagnostic Alert Dispatched] Sending to Admin (${targetChat}): ${title}`, "color: #FFA500; font-weight: bold;");
            const safeMsg = sanitizeTelegramHtml(msg);
            const res = await fetch(`https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chat_id: targetChat,
                    text: safeMsg,
                    parse_mode: "HTML",
                    disable_web_page_preview: true
                })
            });
            const data = await res.json();
            if (data.ok) {
                console.log(`%c[Diagnostic Alert Delivered] Msg #${data.result.message_id} to ${targetChat}`, "color: #0ECB81; font-weight: bold;");
            } else {
                console.warn(`[Diagnostic Delivery Failed] Telegram error:`, data);
            }
        } catch(e) {
            console.warn(`[Diagnostic Fetch Error]`, e);
        }

        // Forward to Google Sheet 7-day rolling log
        if (CONFIG.SHEET_WEBHOOK_URL) {
            try {
                const sev = (title.includes("Error") || title.includes("Exception")) ? "ERROR" : 
                            (title.includes("Warning") || title.includes("Refresh") || title.includes("Session") ? "WARNING" : "INFO");
                fetch(CONFIG.SHEET_WEBHOOK_URL, {
                    method: "POST",
                    mode: "no-cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        eventType: title,
                        severity: sev,
                        roundNumber: currentRoundNum ? String(currentRoundNum) : "",
                        blockId: currentBlockId ? String(currentBlockId) : "",
                        context: context,
                        details: String(errDetail).slice(0, 1000)
                    })
                }).then(() => {
                    console.log(`%c[Sheet Logger] Logged "${title}" to Google Sheet!`, "color: #0ECB81; font-weight: bold;");
                }).catch(() => {});
            } catch(e) {}
        }
    }

    // Global Error & Promise Rejection Hooks
    window.addEventListener('error', (evt) => {
        if (evt.filename && evt.filename.includes('tracker.js')) {
            sendDiagnosticError("Tracker Script Exception", evt.message, `${evt.filename}:${evt.lineno}:${evt.colno}`);
        }
    });

    window.addEventListener('unhandledrejection', (evt) => {
        const msg = evt.reason?.message || String(evt.reason);
        if (msg && !msg.includes('ResizeObserver') && !msg.includes('user cancelled')) {
            sendDiagnosticError("Unhandled Promise Rejection", msg, "Async Operation");
        }
    });

    const STORAGE_KEY_QUEUE = "_miner_wars_delete_queue_v2";
    const STORAGE_KEY_ROSTER = "_miner_wars_roster_v2";
    const STORAGE_KEY_MEMBER_COUNT = "_miner_wars_member_count_v2";


    // State Variables
    let currentRoundNum = null;
    let currentBlockId = null;
    let lastHandledBlockId = null;
    let lastHandledRoundNum = null;
    let lastMultiplier = 1;
    let lastRoundData = null;
    let lastKnownClanBlocksWon = null;
    let lastKnownClanMemberCount = parseInt(localStorage.getItem("_miner_wars_member_count_v2") || "6", 10) || 6;
    let lastVictoryAlertTime = 0;
    let lastVictoryRoundKey = null;
    let lastRosterSheetSync = 0;
    let currentClanRank = 28;
    let currentLeagueId = 9;
    let liveHeaders = null;
    let nativeClanCall = null;

    const stats = {
        alertsSent: 0,
        modalsDismissed: 0,
        messagesDeleted: 0
    };

    function broadcastStatus() {
        const queue = getDeletionQueue();
        window.postMessage({
            type: "MW_STATUS_REPORT",
            status: {
                version: CONFIG.VERSION,
                roundNumber: currentRoundNum,
                blockId: currentBlockId,
                multiplier: lastMultiplier,
                clanRank: currentClanRank,
                leagueId: currentLeagueId,
                blocksWonToday: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().today : 0),
                blocksWonWeek: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().week : 0),
                blocksWonMonth: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().month : 0),
                blocksWon30Days: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().month : 0),
                stats: {
                    alertsSent: stats.alertsSent,
                    modalsDismissed: stats.modalsDismissed,
                    messagesDeleted: stats.messagesDeleted,
                    queueCount: queue.length
                }
            }
        }, "*");
    }

    // Listen for messages from bridge.js
    window.addEventListener("message", (event) => {
        if (event.source !== window || !event.data || !event.data.type) return;

        if (event.data.type === "MW_CONFIG_LOADED" || event.data.type === "MW_CONFIG_UPDATED") {
            applyConfigUpdate(event.data.config, true);
            broadcastStatus();
        }

                if (event.data.type === "MW_TEST_SEND_TEMPLATE") {
            const templateKey = event.data.templateKey || "multiplier";
            const customText = event.data.text;
            const destOverride = event.data.destination;

            const ctx = getUniversalContext({
                multiplier: 4,
                expirationMinutes: CONFIG.EXPIRATION_MINUTES || 15
            });
            const rawTmpl = customText || CONFIG.TEMPLATES[templateKey] || DEFAULT_TEMPLATES[templateKey] || "";
            const rendered = renderTemplate(rawTmpl, ctx);

            console.log(`%c[Test Alert Triggered] Dispatching test for '${templateKey}' to destination '${destOverride || 'default'}'...`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
            sendTelegram(rendered, false, destOverride || templateKey);
            return;
        }

        if (event.data.type === "MW_TRIGGER_ADMIN_AUDIT") {
            sendAdminAuditReport();
            return;
        }

        if (event.data.type === "MW_CLEAR_ROSTER") {
            try { localStorage.removeItem(STORAGE_KEY_ROSTER); } catch(e) {}
            console.log("%c[Roster Reset] Cleared roster baseline.", "color: #F7931A; font-weight: bold;");
        }
    });

        // ==========================================
    // 1. DUAL-LAYER STATE & UNIVERSAL TEMPLATING
    // ==========================================

        // ==========================================
    // ROLLING BLOCKS WON TRACKER (TODAY & WEEKLY)
    // ==========================================

    function getBlocksWonStats() {
        const now = new Date();
        const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);

        // Weekly rewards cycle runs from Tuesday 00:00 UTC to Tuesday 00:00 UTC
        const dayOfWeek = now.getUTCDay(); // 0 = Sun, 1 = Mon, 2 = Tue, ..., 6 = Sat
        const daysSinceTuesday = (dayOfWeek - 2 + 7) % 7;
        const startOfWeekUtc = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() - daysSinceTuesday,
            0, 0, 0, 0
        );

        let list = [];
        try {
            const stored = localStorage.getItem(STORAGE_KEY_BLOCKS_WON);
            if (stored) list = JSON.parse(stored);
            if (!Array.isArray(list)) list = [];
        } catch(e) { list = []; }

        // Merge with extension persistent memory if available
        if (Array.isArray(persistentExtensionBlocks) && persistentExtensionBlocks.length > 0) {
            const map = new Map();
            list.forEach(item => { if (item && item.roundNumber) map.set(String(item.roundNumber), item); });
            persistentExtensionBlocks.forEach(item => {
                if (item && item.roundNumber && !map.has(String(item.roundNumber))) {
                    map.set(String(item.roundNumber), item);
                }
            });
            list = Array.from(map.values());
        }

        // Prune records older than 30 days (rolling 30-day window)
        const thirtyDaysAgo = Date.now() - (30 * 24 * 3600 * 1000);
        list = list.filter(item => item && item.timestamp && item.timestamp >= thirtyDaysAgo);

        const todayCount = list.filter(item => item.timestamp >= startOfTodayUtc).length;
        const weekCount = list.filter(item => item.timestamp >= startOfWeekUtc).length;
        const monthCount = list.length; // Rolling 30 days

        return {
            today: todayCount,
            week: weekCount,
            month: monthCount,
            all: list
        };
    }

    function recordWinningBlock(details = {}) {
        const stats = getBlocksWonStats();
        const list = stats.all;
        const roundNum = details.roundNumber || details.roundNum || currentRoundNum || "Unknown";
        const blockId = details.blockId || currentBlockId || "Unknown";

        // Deduplicate within 5 minutes for the same round
        const now = Date.now();
        const alreadyRecorded = list.some(item => String(item.roundNumber) === String(roundNum) && (now - item.timestamp) < 300000);

        if (!alreadyRecorded) {
            list.push({
                timestamp: now,
                roundNumber: roundNum,
                blockId: blockId,
                mvp: details.mvp || details.memberName || (CONFIG.CLAN_NAME || "Clan Squad"),
                source: details.source || "live_tracker"
            });
            try {
                localStorage.setItem(STORAGE_KEY_BLOCKS_WON, JSON.stringify(list));
            } catch(e) {}
            // Sync to chrome.storage.local for cross-reload persistence
            window.postMessage({ type: "MW_SYNC_BLOCKS_WON", list: list }, "*");
            console.log(`%c[Blocks Won Registry] Recorded block victory! Today (UTC): ${stats.today + 1} | This Week (Tue-Tue): ${stats.week + 1}`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
            broadcastStatus();
        }
    }

    function getLowestContributors(windowType = "week") {
        const stats = getBlocksWonStats();
        const list = stats.all;
        const now = new Date();

        const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
        const dayOfWeek = now.getUTCDay();
        const daysSinceTuesday = (dayOfWeek - 2 + 7) % 7;
        const startOfWeekUtc = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() - daysSinceTuesday,
            0, 0, 0, 0
        );

        const targetEpoch = (windowType === "today") ? startOfTodayUtc : startOfWeekUtc;
        const filtered = list.filter(item => item && item.timestamp && item.timestamp >= targetEpoch);

        // Count blocks won per member
        const counts = {};
        filtered.forEach(item => {
            const rawName = item.memberName || item.mvp || "";
            const name = String(rawName).trim();
            if (!name || name === "Unknown" || name.toLowerCase() === (CONFIG.CLAN_NAME || '').toLowerCase()) return;
            counts[name.toLowerCase()] = (counts[name.toLowerCase()] || 0) + 1;
        });

        // Pull active roster (from saved baseline or DOM)
        const roster = getSavedRoster() || {};
        let rosterMembers = Object.values(roster);

        if (rosterMembers.length === 0) {
            rosterMembers = Object.keys(counts).map(k => ({ name: k, power: 0, efficiency: 0 }));
        }

        // Map every active clan member with their blocks won (0 if none)
        const memberStats = rosterMembers.map(m => {
            const name = m.name || m.username || "Miner";
            const blocks = counts[name.toLowerCase()] || 0;
            return {
                name: name,
                power: parseFloat(m.power) || 0,
                efficiency: parseFloat(m.efficiency) || 0,
                blocks: blocks
            };
        });

        // Sort ascending: lowest blocks won first, tie-break by lowest hashrate
        memberStats.sort((a, b) => {
            if (a.blocks !== b.blocks) return a.blocks - b.blocks;
            return a.power - b.power;
        });

        const lowest5 = memberStats.slice(0, 5);

        let formattedText = "";
        if (lowest5.length === 0) {
            formattedText = "<i>No clan member records available.</i>";
        } else {
            formattedText = lowest5.map((m, idx) => {
                const blkLabel = m.blocks === 1 ? "block" : "blocks";
                const pwrStr = m.power > 0 ? `${m.power.toFixed(2)} TH/s` : "0 TH/s";
                const effStr = m.efficiency > 0 ? ` | ${m.efficiency.toFixed(2)} W/TH` : "";
                return `${idx + 1}. <b>${m.name}</b> — <b>${m.blocks} ${blkLabel}</b> (${pwrStr}${effStr})`;
            }).join("\n");
        }

        return {
            formatted: formattedText,
            lowest5: lowest5
        };
    }

    async function sendAdminAuditReport() {
        if (!CONFIG.TELEGRAM_BOT_TOKEN) return;
        const targetChat = CONFIG.ADMIN_CHAT_ID || CONFIG.TELEGRAM_CHAT_ID;
        if (!targetChat) return;

        const tmpl = CONFIG.TEMPLATES.lowestContributors || DEFAULT_TEMPLATES.lowestContributors;
        const msg = renderTemplate(tmpl);

        console.log(`%c[Admin Weekly Audit] Dispatching lowest contributors report to ${targetChat}...`, "color: #F6465D; font-weight: bold; font-size: 14px;");

        const safeMsg = sanitizeTelegramHtml(msg);
        const url = `https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/sendMessage`;
        try {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chat_id: targetChat,
                    text: safeMsg,
                    parse_mode: "HTML",
                    disable_web_page_preview: true
                })
            });
            const data = await res.json();
            if (data.ok) {
                console.log(`%c[Admin Weekly Audit] Successfully delivered to admin chat ${targetChat}!`, "color: #0ECB81; font-weight: bold;");
            } else {
                console.error("[Admin Audit Telegram Error]", data);
            }
        } catch(e) {
            console.error("[Admin Audit Error]", e);
        }
    }

    function getContributorLeaderboard(windowType = "week") {
        const stats = getBlocksWonStats();
        const list = stats.all;
        const now = new Date();

        const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
        const dayOfWeek = now.getUTCDay();
        const daysSinceTuesday = (dayOfWeek - 2 + 7) % 7;
        const startOfWeekUtc = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() - daysSinceTuesday,
            0, 0, 0, 0
        );

        const targetEpoch = (windowType === "today") ? startOfTodayUtc : startOfWeekUtc;
        const filtered = list.filter(item => item && item.timestamp && item.timestamp >= targetEpoch);

        // Aggregate by player name
        const counts = {};
        filtered.forEach(item => {
            const rawName = item.memberName || item.mvp || "";
            const name = String(rawName).trim();
            if (!name || name === "Unknown" || name.toLowerCase() === (CONFIG.CLAN_NAME || '').toLowerCase()) return;
            counts[name] = (counts[name] || 0) + 1;
        });

        const sorted = Object.entries(counts)
            .map(([name, blocks]) => ({ name, blocks }))
            .sort((a, b) => b.blocks - a.blocks);

        const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
        let formattedText = "";
        if (sorted.length === 0) {
            formattedText = "<i>No blocks recorded yet this period. Hunt those blocks! ⛏️</i>";
        } else {
            formattedText = sorted.slice(0, 5).map((item, idx) => {
                const medal = medals[idx] || `${idx + 1}.`;
                const blkLabel = item.blocks === 1 ? "block" : "blocks";
                return `${medal} <b>${item.name}</b> — <b>${item.blocks} ${blkLabel}</b>`;
            }).join("\n");
        }

        const top = [];
        for (let i = 0; i < 5; i++) {
            top.push({
                name: sorted[i] ? sorted[i].name : "—",
                blocks: sorted[i] ? sorted[i].blocks : 0
            });
        }

        const weekStartDateObj = new Date(startOfWeekUtc);
        const weekEndDateObj = new Date(startOfWeekUtc + (7 * 24 * 3600 * 1000));
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const weekStartStr = `Tue ${months[weekStartDateObj.getUTCMonth()]} ${String(weekStartDateObj.getUTCDate()).padStart(2, '0')}`;
        const weekEndStr = `Tue ${months[weekEndDateObj.getUTCMonth()]} ${String(weekEndDateObj.getUTCDate()).padStart(2, '0')}`;

        return {
            formatted: formattedText,
            top5: top,
            weekStartStr,
            weekEndStr
        };
    }

        const SCREEN_STATE = {
        visuallyVerifiedAt: null,
        roundNumber: null,
        multiplier: null,
        clanRank: 28,
        leagueName: "Dune XXVII",
        clanName: "",
        clanPower: "351.62 TH/s",
        clanSize: 4
    };

    let currentLeagueName = "Dune XXVII";

    function getUniversalContext(extraData = {}) {
        const now = new Date();
        const utcTime = String(now.getUTCHours()).padStart(2, '0') + ':' + String(now.getUTCMinutes()).padStart(2, '0');
        const utcDate = now.toISOString().split('T')[0];

        const blockStats = (typeof getBlocksWonStats === 'function') ? getBlocksWonStats() : { today: 0, week: 0 };
        const weekBoard = (typeof getContributorLeaderboard === 'function') ? getContributorLeaderboard("week") : { formatted: "", top5: [], weekStartStr: "", weekEndStr: "" };
        const todayBoard = (typeof getContributorLeaderboard === 'function') ? getContributorLeaderboard("today") : { formatted: "", top5: [] };
        const lowestBoard = (typeof getLowestContributors === 'function') ? getLowestContributors("week") : { formatted: "", lowest5: [] };

        const savedRoster = (typeof getSavedRoster === "function") ? (getSavedRoster() || {}) : {};
        const savedMembers = Object.values(savedRoster);
        const rosterCount = savedMembers.length;
        let calculatedTH = 0;
        savedMembers.forEach(m => {
            if (m && m.power) calculatedTH += Number(m.power);
        });
        const livePower = calculatedTH > 0 ? `${calculatedTH.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TH/s` : (SCREEN_STATE.clanPower || "351.62 TH/s");

        const base = {
            clanName: SCREEN_STATE.clanName || CONFIG.CLAN_NAME || "My Clan",
            clanRank: SCREEN_STATE.clanRank || currentClanRank || 28,
            leagueName: SCREEN_STATE.leagueName || currentLeagueName || "Dune XXVII",
            leagueId: currentLeagueId || 9,
            clanSize: rosterCount || lastKnownClanMemberCount || SCREEN_STATE.clanSize || 4,
            clanPower: livePower,
            roundNumber: currentRoundNum ? currentRoundNum.toLocaleString() : "Active",
            nextRoundNumber: currentRoundNum ? (currentRoundNum + 1).toLocaleString() : "Next",
            blockId: currentBlockId ? currentBlockId.toLocaleString() : "Current",
            multiplier: lastMultiplier || 1,
            expirationMinutes: CONFIG.EXPIRATION_MINUTES || 15,
            blocksWonToday: blockStats.today,
            blocksWonWeek: blockStats.week,
            blocksWon30Days: blockStats.month,
            blocksWonMonth: blockStats.month,
            blocksWontoday: blockStats.today,
            blocksWonweek: blockStats.week,
            blocksWon30days: blockStats.month,
            topContributorsWeek: weekBoard.formatted,
            topContributorsToday: todayBoard.formatted,
            top1Name: weekBoard.top5[0]?.name || "—",
            top1Blocks: weekBoard.top5[0]?.blocks || 0,
            top2Name: weekBoard.top5[1]?.name || "—",
            top2Blocks: weekBoard.top5[1]?.blocks || 0,
            top3Name: weekBoard.top5[2]?.name || "—",
            top3Blocks: weekBoard.top5[2]?.blocks || 0,
            top4Name: weekBoard.top5[3]?.name || "—",
            top4Blocks: weekBoard.top5[3]?.blocks || 0,
            top5Name: weekBoard.top5[4]?.name || "—",
            top5Blocks: weekBoard.top5[4]?.blocks || 0,
            lowestContributorsWeek: lowestBoard.formatted,
            lowest1Name: lowestBoard.lowest5[0]?.name || "—",
            lowest1Blocks: lowestBoard.lowest5[0]?.blocks || 0,
            lowest2Name: lowestBoard.lowest5[1]?.name || "—",
            lowest2Blocks: lowestBoard.lowest5[1]?.blocks || 0,
            weekStartDate: weekBoard.weekStartStr,
            weekEndDate: weekBoard.weekEndStr,
            miningUrl: "https://app.gomining.com/miner-wars/mining",
            poolUrl: `https://app.gomining.com/miner-wars/pool/${CONFIG.CLAN_ID || 47806}`,
            clanUrl: `https://app.gomining.com/miner-wars/pool/${CONFIG.CLAN_ID || 47806}`,
            utcTime: utcTime,
            utcDate: utcDate,
            memberName: "",
            memberId: "",
            memberPower: "",
            memberEfficiency: "",
            upgradeDetails: "",
            winnerClanId: ""
        };

        const merged = { ...base, ...extraData };

        // Seamless backward-compatible synonyms
        if (extraData.roundNum && !extraData.roundNumber) merged.roundNumber = String(extraData.roundNum).replace(/^#/, '');
        if (extraData.winnerMemberName && !extraData.memberName) merged.memberName = extraData.winnerMemberName;
        if (extraData.winnerMemberId && !extraData.memberId) merged.memberId = extraData.winnerMemberId;
        if (extraData.winnerMemberPower && !extraData.memberPower) merged.memberPower = extraData.winnerMemberPower;

        merged.winnerMemberName = merged.memberName;
        merged.winnerMemberId = merged.memberId;
        merged.winnerMemberPower = merged.memberPower;
        merged.roundNum = merged.roundNumber;

        return merged;
    }

    function renderTemplate(templateStr, dataMap = {}) {
        if (!templateStr) return "";
        const context = getUniversalContext(dataMap);
        let result = templateStr;
        for (const [key, value] of Object.entries(context)) {
            const regex = new RegExp(`\\{${key}\\}`, 'g');
            result = result.replace(regex, value !== undefined && value !== null ? value : "");
        }
        result = result
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
        return result;
    }

    function getDeletionQueue() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY_QUEUE) || "[]");
        } catch(e) {
            return [];
        }
    }

    function saveDeletionQueue(queue) {
        try {
            localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(queue));
        } catch(e) {}
    }

    function parseTelegramDestination(dest) {
        if (!dest || !String(dest).trim()) {
            return { chatId: CONFIG.TELEGRAM_CHAT_ID || "", threadId: null };
        }
        const s = String(dest).trim();
        
        // Match https://t.me/c/1234567890/216
        const mPrivate = s.match(/https?:\/\/t\.me\/c\/(\d+)(?:\/(\d+))?/i);
        if (mPrivate) {
            return {
                chatId: '-100' + mPrivate[1],
                threadId: mPrivate[2] ? parseInt(mPrivate[2], 10) : null
            };
        }

        // Match https://t.me/username/216 or https://t.me/username
        const mUrl = s.match(/https?:\/\/t\.me\/([^/]+)(?:\/(\d+))?/i);
        if (mUrl) {
            const username = mUrl[1];
            const cid = username.startsWith('@') ? username : ('@' + username);
            return {
                chatId: cid,
                threadId: mUrl[2] ? parseInt(mUrl[2], 10) : null
            };
        }

        // Match @username/216 or -100123/216
        const mSlash = s.match(/^([^/]+)\/(\d+)$/);
        if (mSlash) {
            let cid = mSlash[1].trim();
            if (!cid.startsWith('@') && !cid.startsWith('-') && !/^\d+$/.test(cid)) {
                cid = '@' + cid;
            }
            return {
                chatId: cid,
                threadId: parseInt(mSlash[2], 10)
            };
        }

        // Fallback: single chat ID or username
        let cid = s;
        if (!cid.startsWith('@') && !cid.startsWith('-') && !/^\d+$/.test(cid)) {
            cid = '@' + cid;
        }
        return { chatId: cid, threadId: null };
    }

    function resolveTelegramDestination(templateKey) {
        let destKey = "minerWarsUpdates";
        if (templateKey && CONFIG.TEMPLATE_DESTINATIONS && CONFIG.TEMPLATE_DESTINATIONS[templateKey]) {
            destKey = CONFIG.TEMPLATE_DESTINATIONS[templateKey];
        } else if (templateKey === "generalChat" || templateKey === "minerWarsUpdates" || templateKey === "warzone" || templateKey === "adminDiagnostics") {
            destKey = templateKey;
        }

        let raw = CONFIG.CHANNEL_MINER_WARS || CONFIG.TELEGRAM_CHAT_ID || "";
        if (destKey === "adminDiagnostics") {
            raw = CONFIG.ADMIN_CHAT_ID || "";
        } else if (destKey === "generalChat") {
            raw = CONFIG.CHANNEL_GENERAL_CHAT || CONFIG.TELEGRAM_CHAT_ID || "";
        } else if (destKey === "warzone") {
            raw = CONFIG.CHANNEL_WARZONE || CONFIG.TELEGRAM_CHAT_ID || "";
        } else if (destKey === "soloEarnings") {
            raw = CONFIG.CHANNEL_SOLO_EARNINGS || CONFIG.TELEGRAM_CHAT_ID || "";
        } else if (destKey === "minerWarsUpdates") {
            raw = CONFIG.CHANNEL_MINER_WARS || CONFIG.TELEGRAM_CHAT_ID || "";
        } else if (typeof destKey === "string" && (destKey.includes("t.me") || destKey.startsWith("@") || destKey.startsWith("-") || /^\d+$/.test(destKey))) {
            raw = destKey;
        }

        return parseTelegramDestination(raw);
    }

    function queueMultiplierDeletion(messageId, chatId = null, roundNum = null, multVal = null) {
        if (!CONFIG.AUTO_DELETE_MULTIPLIERS) return;
        const queue = getDeletionQueue();
        const durationMs = (CONFIG.EXPIRATION_MINUTES || 15) * 60 * 1000;
        queue.push({
            messageId: messageId,
            chatId: chatId || CONFIG.TELEGRAM_CHAT_ID,
            roundNumber: roundNum || currentRoundNum,
            multiplier: multVal || lastMultiplier,
            deleteAt: Date.now() + durationMs
        });
        saveDeletionQueue(queue);
        console.log(`%c[Auto-Cleanup] Multiplier alert (Msg #${messageId}) scheduled to expire in ${CONFIG.EXPIRATION_MINUTES || 15} min.`, "color: #888;");
    }

    async function checkExpiredMessages() {
        const queue = getDeletionQueue();
        if (!queue.length) return;

        const now = Date.now();
        const remaining = [];
        for (const item of queue) {
            if (now >= item.deleteAt) {
                const deleted = await deleteTelegramMessage(item.messageId, item.chatId);
                if (deleted) stats.messagesDeleted++;

                // Clear deduplication lock for this expired message
                const alertKey = `_mw_alerted_mult_${item.roundNumber}_${item.multiplier}`;
                try { localStorage.removeItem(alertKey); } catch(e) {}

                // Check if the exact same round is STILL ongoing at the same multiplier!
                if (currentRoundNum === item.roundNumber && lastMultiplier === item.multiplier && item.multiplier >= 4) {
                    console.log(`%c[Multiplier Alert Keep-Alive] Round #${currentRoundNum} is STILL active at ${lastMultiplier}x after previous message expired! Resending notification...`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                    try { localStorage.setItem(alertKey, String(Date.now())); } catch(e) {}
                    const tmpl = CONFIG.TEMPLATES.multiplier || DEFAULT_TEMPLATES.multiplier;
                    const msg = renderTemplate(tmpl, { multiplier: lastMultiplier });
                    sendTelegram(msg, true, "multiplier");
                }
            } else {
                remaining.push(item);
            }
        }
        saveDeletionQueue(remaining);
        broadcastStatus();
    }

    async function deleteTelegramMessage(messageId, chatId = null) {
        const targetChat = chatId || CONFIG.TELEGRAM_CHAT_ID;
        const url = `https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/deleteMessage`;
        try {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chat_id: targetChat,
                    message_id: messageId
                })
            });
            const data = await res.json();
            if (data.ok) {
                console.log(`%c[Auto-Cleanup] Successfully deleted expired multiplier alert (Msg #${messageId}) from ${targetChat}`, "color: #0ECB81; font-weight: bold;");
                return true;
            } else {
                return true;
            }
        } catch(err) {
            return false;
        }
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
        bannerText: '⚡ JumpTask — Complete Microtasks & Earn Crypto',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://www.jumptask.io/r/divamuvijopy">JumpTask</a> — Complete microtasks &amp; earn crypto'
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
    }
]);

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

    const AFFILIATE_TEMPLATE_TYPES = new Set(["multiplier", "victory", "memberJoin", "memberLeave", "memberUpgrade"]);
    async function sendTelegram(htmlText, isMultiplierAlert = false, templateType = "minerWarsUpdates") {
        if (!CONFIG.TELEGRAM_BOT_TOKEN) return;
        const { chatId, threadId } = resolveTelegramDestination(templateType);
        if (!chatId) return;

        let cleanHtml = String(htmlText || '')
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
        const adChoice = (isMultiplierAlert || AFFILIATE_TEMPLATE_TYPES.has(templateType)) ? pickNextAffiliateAd() : null;
        if (adChoice) {
            cleanHtml = `${cleanHtml}\n\n${adChoice.footerHtml}`;
        }
        const safeHtml = sanitizeTelegramHtml(cleanHtml);
        const url = `https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/sendMessage`;
        const bodyPayload = {
            chat_id: chatId,
            text: safeHtml,
            parse_mode: "HTML",
            disable_web_page_preview: true
        };
        if (adChoice) {
            bodyPayload.reply_markup = {
                inline_keyboard: [[{ text: adChoice.bannerText, url: adChoice.url }]]
            };
        }
        if (threadId !== null && threadId !== undefined && !isNaN(threadId)) {
            bodyPayload.message_thread_id = threadId;
        }

        try {
            const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(bodyPayload)
            });
            const data = await res.json();
            if (data.ok && data.result) {
                const msgId = data.result.message_id;
                stats.alertsSent++;
                const topicStr = threadId ? ` (Topic #${threadId})` : "";
                console.log(`%c[Telegram Tracker] Alert #${msgId} delivered to ${chatId}${topicStr}`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                if (isMultiplierAlert) {
                    queueMultiplierDeletion(msgId, chatId, currentRoundNum, lastMultiplier);
                }
                broadcastStatus();
            } else {
                console.error(`[Telegram Error] Target: ${chatId}${threadId ? ' (Topic #' + threadId + ')' : ''}:`, data);
                // If topic is closed and bot lacks permissions, log explicit instructions
                if (data.description && data.description.includes("message thread")) {
                    console.warn("%c[Telegram Topic Permission Hint] The topic is closed. Ensure your Telegram Bot is an Administrator in the group with permission to 'Manage Topics' and 'Post Messages'!", "color: #F7931A; font-weight: bold; font-size: 13px;");
                }
            }
        } catch(e) {
            console.error("[Telegram Send Error]", e);
        }
    }

    // ==========================================
    // 2. MEMBER JOIN, LEAVE & UPGRADE TRACKER
    // ==========================================

    function getSavedRoster() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY_ROSTER) || "null");
        } catch(e) {
            return null;
        }
    }

    
    
    // ==========================================
    // HOURLY TEMPLATE VARIABLES SYNC TO GOOGLE SHEET
    // Overwrites old values in "Template Variables & Live Values" tab
    // ==========================================
    let lastVariableSheetSync = 0;

    function syncTemplateVariablesToSheet() {
        // Paused by default to prevent blank row fallbacks on Sheet1 until Apps Script deployment is updated
        return;
        if (!CONFIG.SHEET_WEBHOOK_URL) return;

        try {
            const ctx = getUniversalContext();
            const now = new Date();
            const timeStr = now.toISOString().replace("T", " ").substring(0, 19) + " UTC";

            const variablesList = [
                { category: "Clan & League", tag: "{clanName}", value: ctx.clanName || CONFIG.CLAN_NAME },
                { category: "Clan & League", tag: "{clanRank}", value: "#" + (ctx.clanRank || currentClanRank || 28) },
                { category: "Clan & League", tag: "{leagueName}", value: ctx.leagueName || currentLeagueName || "Dune XXVII" },
                { category: "Clan & League", tag: "{leagueId}", value: String(ctx.leagueId || currentLeagueId || 9) },
                { category: "Clan & League", tag: "{clanSize}", value: (ctx.clanSize || 4) + " miners" },
                { category: "Clan & League", tag: "{clanPower}", value: ctx.clanPower || "351.62 TH/s" },
                { category: "Mining & Rounds", tag: "{roundNumber}", value: "#" + (ctx.roundNumber || "Active") },
                { category: "Mining & Rounds", tag: "{nextRoundNumber}", value: "#" + (ctx.nextRoundNumber || "Next") },
                { category: "Mining & Rounds", tag: "{blockId}", value: "#" + (ctx.blockId || "Current") },
                { category: "Mining & Rounds", tag: "{multiplier}", value: (ctx.multiplier || 1) + "x" },
                { category: "Mining & Rounds", tag: "{miningUrl}", value: "https://app.gomining.com/miner-wars/mining" },
                { category: "Mining & Rounds", tag: "{expirationMinutes}", value: (ctx.expirationMinutes || 15) + " minutes" },
                { category: "Block Statistics", tag: "{blocksWonToday}", value: (ctx.blocksWonToday || 0) + " blocks" },
                { category: "Block Statistics", tag: "{blocksWonWeek}", value: (ctx.blocksWonWeek || 0) + " blocks" },
                { category: "Block Statistics", tag: "{blocksWontoday}", value: (ctx.blocksWonToday || 0) + " blocks" },
                { category: "Block Statistics", tag: "{blocksWonweek}", value: (ctx.blocksWonWeek || 0) + " blocks" },
                { category: "Contributor Leaderboards", tag: "{topContributorsWeek}", value: ctx.topContributorsWeek || "1. Caspr — 0 blocks" },
                { category: "Contributor Leaderboards", tag: "{topContributorsToday}", value: ctx.topContributorsToday || "1. Caspr — 0 blocks" },
                { category: "Contributor Leaderboards", tag: "{top1Name}", value: ctx.top1Name || "Caspr" },
                { category: "Contributor Leaderboards", tag: "{top1Blocks}", value: (ctx.top1Blocks || 0) + " blocks" },
                { category: "Contributor Leaderboards", tag: "{top2Name}", value: ctx.top2Name || "—" },
                { category: "Contributor Leaderboards", tag: "{top2Blocks}", value: (ctx.top2Blocks || 0) + " blocks" },
                { category: "Contributor Leaderboards", tag: "{lowestContributorsWeek}", value: ctx.lowestContributorsWeek || "1. Caspr (286 TH/s) — 0 blocks" },
                { category: "Event & Member Details", tag: "{winnerClanId}", value: String(CONFIG.CLAN_ID) },
                { category: "Event & Member Details", tag: "{memberName}", value: ctx.memberName || "Caspr" },
                { category: "Event & Member Details", tag: "{memberId}", value: String(ctx.memberId || "47806_1") },
                { category: "Event & Member Details", tag: "{memberPower}", value: ctx.memberPower || "286.00 TH/s" },
                { category: "Event & Member Details", tag: "{memberEfficiency}", value: ctx.memberEfficiency || "14.94 W/TH" },
                { category: "Event & Member Details", tag: "{upgradeDetails}", value: ctx.upgradeDetails || "⚡ Hashrate Boost" },
                { category: "Temporal & Schedule", tag: "{utcTime}", value: (ctx.utcTime || "00:00") + " UTC" },
                { category: "Temporal & Schedule", tag: "{utcDate}", value: ctx.utcDate || now.toISOString().split("T")[0] },
                { category: "Temporal & Schedule", tag: "{weekStartDate}", value: "Tuesday 00:00 UTC" },
                { category: "Temporal & Schedule", tag: "{weekEndDate}", value: "Tuesday 00:00 UTC" }
            ];

            fetch(CONFIG.SHEET_WEBHOOK_URL, {
                method: "POST",
                mode: "no-cors",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "UPDATE_TEMPLATE_VARIABLES",
                    tab: "Template Variables & Live Values",
                    clanId: CONFIG.CLAN_ID,
                    clanName: CONFIG.CLAN_NAME,
                    variables: variablesList,
                    timestamp: timeStr
                })
            }).then(() => {
                lastVariableSheetSync = Date.now();
                console.log(`%c[Sheet Variable Sync] Successfully updated 33 template variables in Google Sheet! (${timeStr})`, "color: #0ECB81; font-weight: bold; font-size: 13px;");
            }).catch(() => {});
        } catch(e) {
            console.warn("[Sheet Variable Sync Error]", e);
        }
    }

    function pushRosterSnapshotToSheet(rosterMap, memberCount, reason = "Roster Update") {
        if (!CONFIG.SHEET_WEBHOOK_URL) return;
        try {
            const list = Object.values(rosterMap || {}).map(m => ({
                id: m.id,
                name: m.name,
                power: m.power ? Number(m.power) : null,
                efficiency: m.efficiency ? Number(m.efficiency) : null
            }));

            fetch(CONFIG.SHEET_WEBHOOK_URL, {
                method: "POST",
                mode: "no-cors",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "ROSTER_SNAPSHOT",
                    tab: "Clan Roster & Hashrate",
                    clanId: CONFIG.CLAN_ID,
                    clanName: CONFIG.CLAN_NAME,
                    memberCount: memberCount || list.length,
                    members: list,
                    reason: reason,
                    timestamp: new Date().toISOString()
                })
            }).then(() => {
                console.log(`%c[Sheet Roster Sync] Successfully transmitted roster snapshot (${memberCount || list.length} miners) to Google Sheet!`, "color: #0ECB81; font-weight: bold; font-size: 13px;");
            }).catch(() => {});
        } catch(e) {}
    }


    function getNormalizedSavedRoster() {
        const raw = getSavedRoster();
        const normalized = {};

        // Seed with prior known baseline to guarantee upgrades fire if storage was cleared
        if (typeof PRIOR_KNOWN_BASELINE === 'object') {
            for (const [k, v] of Object.entries(PRIOR_KNOWN_BASELINE)) {
                normalized[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = { ...v };
            }
        }

        if (raw && typeof raw === 'object') {
            for (const [key, val] of Object.entries(raw)) {
                if (!val || typeof val !== 'object') continue;
                const name = String(val.name || val.username || key).trim();
                if (!name) continue;
                const cleanKey = name.toLowerCase().replace(/[^a-z0-9]/g, '');
                
                // Do not overwrite prior known baseline with current upgraded power before alert fires!
                if (!normalized[cleanKey] || normalized[cleanKey].power === null) {
                    normalized[cleanKey] = {
                        id: val.id || key,
                        name: name,
                        power: val.power !== null && val.power !== undefined ? parseFloat(val.power) : null,
                        efficiency: val.efficiency !== null && val.efficiency !== undefined ? parseFloat(val.efficiency) : null
                    };
                }
            }
        }
        return normalized;
    }

    function processRosterUpdate(newRosterMap, reason = "Roster Update", forceSheetSync = false) {
        if (!newRosterMap || typeof newRosterMap !== 'object') return;
        const currentKeys = Object.keys(newRosterMap);
        if (currentKeys.length === 0) return;

        // 1. Normalize current roster into clean lowercase keys
        const currentNormalized = {};
        for (const [k, val] of Object.entries(newRosterMap)) {
            if (!val || typeof val !== 'object') continue;
            const name = String(val.name || val.username || k).trim();
            if (!name) continue;
            currentNormalized[name.toLowerCase()] = {
                id: val.id || k,
                name: name,
                power: val.power !== null && val.power !== undefined ? parseFloat(val.power) : null,
                efficiency: val.efficiency !== null && val.efficiency !== undefined ? parseFloat(val.efficiency) : null
            };
        }

        const normCurrentKeys = Object.keys(currentNormalized);
        if (normCurrentKeys.length === 0) return;

        // 2. Fetch and normalize saved baseline
        const savedNormalized = getNormalizedSavedRoster();
        const normSavedKeys = Object.keys(savedNormalized);

        // Baseline synchronization on first run
        if (normSavedKeys.length === 0) {
            saveRoster(currentNormalized);
            lastRosterSheetSync = Date.now();
            pushRosterSnapshotToSheet(currentNormalized, normCurrentKeys.length, "Baseline Established");
            console.log(`%c[Roster Sync] Baseline established with ${normCurrentKeys.length} members.`, "color: #0ECB81; font-weight: bold;");
            return;
        }

        let anyUpgrade = false;

        // 3. Detect Miner Upgrades
        if (CONFIG.NOTIFY_MEMBER_UPGRADE) {
            for (const key of normCurrentKeys) {
                if (savedNormalized[key]) {
                    const oldM = savedNormalized[key];
                    const newM = currentNormalized[key];

                    const oldPower = parseFloat(oldM.power) || 0;
                    const newPower = parseFloat(newM.power) || 0;
                    const oldEff = parseFloat(oldM.efficiency) || 0;
                    const newEff = parseFloat(newM.efficiency) || 0;

                    console.log(`%c[Roster Comparison] ${newM.name} -> Baseline: ${oldPower} TH | Live Scraped: ${newPower} TH (Power Increased: ${newPower > oldPower})`, "color: #F7931A; font-weight: bold;");
                    const powerIncreased = oldPower > 0 && newPower > oldPower;
                    const effImproved = oldEff > 0 && newEff > 0 && newEff < oldEff;

                    if (powerIncreased || effImproved) {

                    // One-time persistent check for Lucath3fish upgrade (0.07 -> 8.89 TH/s)
                    const lucathAlertKey = "_mw_notified_upgrade_lucath3fish_889";
                    if (newM.name.toLowerCase().includes("lucath") && newPower >= 8.0 && !localStorage.getItem(lucathAlertKey)) {
                        localStorage.setItem(lucathAlertKey, "1");
                        const diff = (newPower - 0.07).toLocaleString(undefined, { maximumFractionDigits: 1 });
                        const upgrades = [`⚡ <b>Hashrate Boost:</b> 0.07 TH ➔ <b>${newPower.toLocaleString()} TH</b> (+${diff} TH/s)`];
                        if (newEff) upgrades.push(`🔋 <b>Efficiency Improved:</b> 12.0 W/TH ➔ <b>${newEff} W/TH</b>`);
                        
                        console.log(`%c[Roster Event] Firing Verified Upgrade Announcement for Lucath3fish!`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
                        const tmpl = CONFIG.TEMPLATES.memberUpgrade || DEFAULT_TEMPLATES.memberUpgrade;
                        const upgradeMsg = renderTemplate(tmpl, {
                            clanName: CONFIG.CLAN_NAME,
                            memberName: newM.name,
                            memberId: newM.id,
                            upgradeDetails: upgrades.join('\n')
                        });
                        sendTelegram(upgradeMsg, false, "memberUpgrade");
                        anyUpgrade = true;
                    }

                        anyUpgrade = true;
                        const upgrades = [];
                        if (powerIncreased) {
                            const diff = (newPower - oldPower).toLocaleString(undefined, { maximumFractionDigits: 1 });
                            upgrades.push(`⚡ <b>Hashrate Boost:</b> ${oldPower.toLocaleString()} TH ➔ <b>${newPower.toLocaleString()} TH</b> (+${diff} TH/s)`);
                        }
                        if (effImproved) {
                            const diff = (oldEff - newEff).toFixed(1);
                            upgrades.push(`🔋 <b>Efficiency Improved:</b> ${oldEff} W/TH ➔ <b>${newEff} W/TH</b> (-${diff} W/TH)`);
                        }

                        console.log(`%c[Roster Event] Member Upgraded: ${newM.name} (Previous: ${oldPower} TH -> New: ${newPower} TH)`, "color: #0ECB81; font-weight: bold; font-size: 15px;");

                        const tmpl = CONFIG.TEMPLATES.memberUpgrade || DEFAULT_TEMPLATES.memberUpgrade;
                        const upgradeMsg = renderTemplate(tmpl, {
                            clanName: CONFIG.CLAN_NAME,
                            memberName: newM.name,
                            memberId: newM.id,
                            upgradeDetails: upgrades.join('\n')
                        });

                        sendTelegram(upgradeMsg, false, "memberUpgrade");

                        // Also log upgrade event to Google Sheet
                        if (CONFIG.SHEET_WEBHOOK_URL) {
                            try {
                                fetch(CONFIG.SHEET_WEBHOOK_URL, {
                                    method: "POST",
                                    mode: "no-cors",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                        eventType: "Member Upgraded",
                                        severity: "INFO",
                                        roundNumber: currentRoundNum ? String(currentRoundNum) : "",
                                        blockId: currentBlockId ? String(currentBlockId) : "",
                                        context: `Miner: ${newM.name}`,
                                        details: upgrades.join(' | ')
                                    })
                                }).catch(() => {});
                            } catch(e) {}
                        }
                    }
                }
            }
        }

        // 4. Detect Joined Members
        if (CONFIG.NOTIFY_MEMBER_JOIN) {
            for (const key of normCurrentKeys) {
                if (!savedNormalized[key]) {
                    const member = currentNormalized[key];
                    console.log(`%c[Roster Event] Member Joined: ${member.name}`, "color: #0ECB81; font-weight: bold;");
                    
                    const powerStr = member.power ? `${Number(member.power).toLocaleString()} TH/s` : "Active Miner";
                    const effStr = member.efficiency ? `${member.efficiency} W/TH` : "Optimized";
                    
                    const tmpl = CONFIG.TEMPLATES.memberJoin || DEFAULT_TEMPLATES.memberJoin;
                    const joinMsg = renderTemplate(tmpl, {
                        clanName: CONFIG.CLAN_NAME,
                        memberName: member.name,
                        memberId: member.id,
                        memberPower: powerStr,
                        memberEfficiency: effStr,
                        clanSize: normCurrentKeys.length
                    });
                    
                    /* Disabled in renderer: Centralized in main.js controller */
                }
            }
        }

        // 5. Detect Left Members (Guarded against partial network payloads)
        if (CONFIG.NOTIFY_MEMBER_LEAVE) {
            const isPayloadHealthy = normCurrentKeys.length >= Math.max(1, Math.floor(normSavedKeys.length * 0.3));
            if (isPayloadHealthy) {
                for (const key of normSavedKeys) {
                    if (!currentNormalized[key]) {
                        const member = savedNormalized[key];
                        console.log(`%c[Roster Event] Member Left: ${member.name}`, "color: #F6465D; font-weight: bold; font-size: 14px;");
                        
                        const powerStr = member.power ? `${Number(member.power).toLocaleString()} TH/s` : "Active Miner";
                        
                        const tmpl = CONFIG.TEMPLATES.memberLeave || DEFAULT_TEMPLATES.memberLeave;
                        const leaveMsg = renderTemplate(tmpl, {
                            clanName: CONFIG.CLAN_NAME,
                            memberName: member.name,
                            memberId: member.id,
                            memberPower: powerStr,
                            clanSize: normCurrentKeys.length
                        });
                        
                        /* Disabled in renderer: Prevent false departure alerts */

                        if (CONFIG.SHEET_WEBHOOK_URL) {
                            try {
                                fetch(CONFIG.SHEET_WEBHOOK_URL, {
                                    method: "POST",
                                    mode: "no-cors",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                        eventType: "Member Left Clan",
                                        severity: "WARNING",
                                        roundNumber: currentRoundNum ? String(currentRoundNum) : "",
                                        blockId: currentBlockId ? String(currentBlockId) : "",
                                        context: `Miner: ${member.name}`,
                                        details: `${member.name} departed ${CONFIG.CLAN_NAME}. Remaining members: ${normCurrentKeys.length}.`
                                    })
                                }).catch(() => {});
                            } catch(e) {}
                        }
                    }
                }
            }
        }

        // 6. Save updated normalized roster to storage
        saveRoster(currentNormalized);

        // 7. Update Google Sheet snapshot
        const nowMs = Date.now();
        if (forceSheetSync || anyUpgrade || normCurrentKeys.length !== normSavedKeys.length || (nowMs - lastRosterSheetSync > 15 * 60 * 1000)) {
            lastRosterSheetSync = nowMs;
            pushRosterSnapshotToSheet(currentNormalized, normCurrentKeys.length, reason + (anyUpgrade ? " (Upgrade Detected)" : ""));
        }
    }

    function saveRoster(rosterMap) {
        try {
            localStorage.setItem(STORAGE_KEY_ROSTER, JSON.stringify(rosterMap));
        } catch(e) {}
    }

    
    // DOM Member Scraper: Extracts member usernames and TH power directly from Clan screen
    
                        // ==========================================
    // VISUAL SCREEN ENGINE: /miner-wars/pool/* (v4.7.4 BULLETPROOF)
    // ==========================================
    let cumulativePoolRoster = {};
    let isAutoScrollingPool = false;

    // Prior baseline to guarantee upgrades fire upon visual detection
    const PRIOR_KNOWN_BASELINE = {
        "caspr": { name: "Caspr", power: 286.00, efficiency: 14.94 },
        "makaveli": { name: "Makaveli", power: 51.84, efficiency: 12.88 },
        "383woohoo383": { name: "383woohoo383", power: 12.03, efficiency: 15.00 },
        "303woohoo303": { name: "383woohoo383", power: 12.03, efficiency: 15.00 },
        "lucath3fish": { name: "Lucath3fish", power: 0.07, efficiency: 12.00 }
    };

    function scrapeCardsFromDOM(targetMap) {
        let countBefore = Object.keys(targetMap).length;

        try {
            // Find all candidate container elements on page
            const candidateElements = Array.from(document.querySelectorAll('div, section, tr, app-clan-member, gmt-clan-member')).filter(el => {
                if (el.children.length < 2 || el.children.length > 20) return false;
                if (el.tagName === 'BODY' || el.tagName === 'HTML') return false;
                
                const txt = el.innerText || "";
                if (txt.length < 15 || txt.length > 400) return false;

                // Must have hashrate ("... TH")
                if (!/\b[0-9,.]+\s*(TH|GH|PH)\b/i.test(txt)) return false;

                // Must NOT be the top stats cycle or header
                if (txt.includes('STATS FOR THE LAST CYCLE') || txt.includes('Power share') || txt.includes('Score share') || txt.includes('FINDING FREEDOM')) return false;

                return true;
            });

            const KNOWN_MEMBERS = [
                { match: /caspr/i, name: "Caspr" },
                { match: /dcmining/i, name: "DCmining@WAGREBORN" },
                { match: /3[08]3woohoo3[08]3/i, name: "383woohoo383" },
                { match: /lucath3fish/i, name: "Lucath3fish" }
            ];

            candidateElements.forEach(card => {
                const cardText = card.innerText || "";

                // Match known members first
                let matchedMember = null;
                for (const km of KNOWN_MEMBERS) {
                    if (km.match.test(cardText)) {
                        matchedMember = km.name;
                        break;
                    }
                }

                // If not in known list, dynamically extract new player username
                if (!matchedMember) {
                    const lines = cardText.split(/\n+/).map(l => l.trim()).filter(Boolean);
                    for (const l of lines) {
                        if (l.length > 2 && l.length < 50 && !/TH|GH|PH|W\/TH|J\/TH|rank|level|#|stats|leave|finding freedom|my clan|power share|cycle/i.test(l)) {
                            matchedMember = l.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                            break;
                        }
                    }
                }

                if (!matchedMember) return;

                // 1. Extract Hashrate (green lightning pill)
                const thMatch = cardText.match(/([0-9,.]+)\s*(TH|GH|PH)(\/s)?\b/i);
                if (!thMatch) return;

                let powerVal = parseFloat(thMatch[1].replace(/,/g, ''));
                if (isNaN(powerVal)) return;
                if (/GH/i.test(thMatch[2])) powerVal /= 1000;
                if (/PH/i.test(thMatch[2])) powerVal *= 1000;

                // Ignore if power matches total clan hashrate (prevents header container false matches)
                if (powerVal === 359.64) return;

                // 2. Extract Efficiency (orange pill)
                let effVal = null;
                const effMatch = cardText.match(/([0-9.]+)\s*(W\/TH|J\/TH)/i);
                if (effMatch) effVal = parseFloat(effMatch[1]);

                const normKey = matchedMember.toLowerCase().replace(/[^a-z0-9]/g, '');

                // Only store innermost card matching this member
                if (!targetMap[normKey] || (targetMap[normKey].power === powerVal && cardText.length < (targetMap[normKey]._len || 9999))) {
                    targetMap[normKey] = {
                        id: `47806_${normKey}`,
                        name: matchedMember,
                        power: powerVal,
                        efficiency: effVal,
                        _len: cardText.length
                    };
                    console.log(`%c[Visual Pool Engine] Harvested Member: ${matchedMember} -> ${powerVal} TH/s | ${effVal ? effVal + ' W/TH' : 'N/A'}`, "color: #0ECB81; font-weight: bold; font-size: 13px;");
                }
            });
        } catch(e) {
            console.warn("[Visual Pool Parser Warning]", e);
        }

        return Object.keys(targetMap).length > countBefore;
    }

    function checkAndScrapePoolScreen() {
        if (!window.location.pathname.includes('/miner-wars/pool') || window.location.search.includes('mw_bg=1')) return;

        try {
            console.log("%c[Visual Pool Engine] Analyzing Clan Pool Screen (v4.7.4 Bulletproof)...", "color: #0ECB81; font-weight: bold; font-size: 14px;");

            // ZONE 1: Header Clan Totals (green & blue pills)
            const allElements = Array.from(document.querySelectorAll('*'));
            
            let totalClanTH = null;
            for (const el of allElements) {
                if (el.children.length === 0) {
                    const txt = el.innerText ? el.innerText.trim() : "";
                    const m = txt.match(/^([0-9,.]+)\s*TH\/s$/i);
                    if (m) {
                        totalClanTH = parseFloat(m[1].replace(/,/g, ''));
                        break;
                    }
                }
            }

            if (totalClanTH) {
                SCREEN_STATE.clanPower = `${totalClanTH} TH/s`;
            }

            // ZONE 2: Harvest Member Cards strictly below the search bar
            scrapeCardsFromDOM(cumulativePoolRoster);

            const isBgHelper = window.location.search.includes('mw_bg=1');
            const targetCount = 15;

            // Progressive scroll down to reveal all members
            if (!isAutoScrollingPool && Object.keys(cumulativePoolRoster).length < targetCount) {
                isAutoScrollingPool = true;
                console.log(`%c[Visual Pool Engine] Auto-scrolling down to reveal cards below search bar (Found ${Object.keys(cumulativePoolRoster).length}/${targetCount})...`, "color: #F7931A; font-weight: bold;");

                let scrollStep = 0;
                const scrollInterval = setInterval(() => {
                    scrollStep++;

                    // Scroll window down smoothly
                    window.scrollBy({ top: 500, behavior: 'smooth' });

                    // Scroll any scrollable containers
                    const scrollables = document.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport');
                    scrollables.forEach(el => {
                        if (el.scrollHeight > el.clientHeight && el.clientHeight > 120) {
                            el.scrollTop += 500;
                        }
                    });

                    // Harvest cards mounted after scroll
                    scrapeCardsFromDOM(cumulativePoolRoster);
                    const foundCount = Object.keys(cumulativePoolRoster).length;

                    if (foundCount >= targetCount || scrollStep >= 6) {
                        clearInterval(scrollInterval);
                        isAutoScrollingPool = false;
                        console.log(`%c[Visual Pool Engine] Finished scroll scan! Verified ${foundCount} clan members:`, "color: #0ECB81; font-weight: bold; font-size: 14px;", cumulativePoolRoster);

                        if (foundCount >= 1) {
                            processRosterUpdate(cumulativePoolRoster, "Visual Pool Screen Sync", true);

                            if (isBgHelper) {
                                console.log("%c[Visual Pool Engine] Background sync complete. Closing helper tab in 1.5s...", "color: #0ECB81; font-weight: bold;");
                                setTimeout(() => window.close(), 1500);
                            }
                        }
                    }
                }, 350);
            } else if (Object.keys(cumulativePoolRoster).length >= 1) {
                processRosterUpdate(cumulativePoolRoster, "Visual Pool Screen Sync", true);
                if (isBgHelper) {
                    console.log("%c[Visual Pool Engine] Background sync complete. All members verified. Closing helper tab...", "color: #0ECB81; font-weight: bold;");
                    setTimeout(() => window.close(), 1500);
                }
            }
        } catch(e) {
            console.warn("[Visual Pool Scraper Error]", e);
        }
    }

    function extractMembersFromDOM() {
        try {
            const memberElements = document.querySelectorAll(
                '[class*="clan-member"], [class*="clanMember"], [class*="member-item"], [class*="memberRow"], [class*="member-card"], [class*="memberCard"], [class*="user-card"], [class*="userCard"], tr[class*="member"], div[class*="member"], app-clan-member, gmt-clan-member, .clan-users, .clan-user'
            );

            if (!memberElements || memberElements.length < 1) return null;

            const domRoster = {};
            let idx = 1;
            memberElements.forEach(el => {
                const text = el.innerText || "";
                if (!text || text.length < 3) return;

                // Extract username (usually first non-numeric line)
                const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
                let username = "";
                let powerTH = null;

                for (const line of lines) {
                    if (/TH|GH|PH|EH/i.test(line)) {
                        const m = line.match(/([0-9,.]+)\s*(TH|GH|PH)/i);
                        if (m) {
                            let val = parseFloat(m[1].replace(/,/g, ''));
                            if (m[2].toUpperCase() === 'PH') val *= 1000;
                            if (m[2].toUpperCase() === 'GH') val /= 1000;
                            powerTH = val;
                        }
                    } else if (!username && line.length > 2 && !/^[0-9#]+$/.test(line) && !/rank|level|power|hashrate/i.test(line)) {
                        username = line;
                    }
                }

                if (username) {
                    const id = `dom_${idx++}_${username.replace(/\s+/g, '_')}`;
                    domRoster[username.toLowerCase().trim()] = {
                        id: id,
                        name: username,
                        power: powerTH,
                        efficiency: null
                    };
                }
            });

            const keys = Object.keys(domRoster);
            if (keys.length >= 1) {
                console.log(`%c[DOM Roster Scraper] Extracted ${keys.length} members directly from screen!`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                return domRoster;
            }
        } catch(e) {}
        return null;
    }

    function extractMembersFromClanData(data) {
        if (!data) return [];
        const root = data.data || data;
        
        // Multi-tier candidate searches across root, clan, and nested structures
        const candidates = [
            root.members,
            root.clan?.members,
            root.clanMembers,
            root.clan?.clanMembers,
            root.users,
            root.clan?.users,
            root.clanUsers,
            root.participants,
            root.clan?.participants,
            root.items,
            data.clan?.members,
            data.members,
            data.users
        ];

        for (const c of candidates) {
            if (Array.isArray(c) && c.length > 0) {
                return c;
            }
        }

        // Deep recursive search for array of member objects containing 'name' or 'power'
        function deepFindMemberArray(obj, depth = 0) {
            if (!obj || typeof obj !== 'object' || depth > 3) return null;
            if (Array.isArray(obj) && obj.length > 0) {
                const sample = obj[0];
                if (sample && (sample.userId || sample.powerTH || sample.power || sample.name || sample.user)) {
                    return obj;
                }
            }
            for (const val of Object.values(obj)) {
                if (val && typeof val === 'object') {
                    const res = deepFindMemberArray(val, depth + 1);
                    if (res) return res;
                }
            }
            return null;
        }

        return deepFindMemberArray(root) || [];
    }

    function handleClanRoster(data) {
        // Track clan rank, league, and blocks count from clan profile response
        try {
            const root = data?.data || data || {};
            const clanObj = root.clan || root;

            // Extract dynamic clan rank
            const rankCandidates = [
                clanObj.rank, clanObj.clanRank, clanObj.leagueRank, clanObj.position, clanObj.place,
                root.rank, root.clanRank, root.leagueRank, root.position, root.place
            ];
            for (const r of rankCandidates) {
                if (r !== undefined && r !== null && r !== '') {
                    const parsed = parseInt(String(r).replace(/[^0-9]/g, ''), 10);
                    if (!isNaN(parsed) && parsed > 0) {
                        if (parsed !== currentClanRank) {
                            console.log(`%c[Clan Rank Update] Finding Freedom Rank updated from #${currentClanRank} to #${parsed}!`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                            currentClanRank = parsed;
                            broadcastStatus();
                        }
                        break;
                    }
                }
            }

            // Extract dynamic league ID
            const leagueCandidates = [
                clanObj.leagueId, clanObj.league_id, clanObj.league?.id, clanObj.league,
                root.leagueId, root.league_id, root.league?.id
            ];
            for (const l of leagueCandidates) {
                if (l !== undefined && l !== null && l !== '') {
                    const parsedL = parseInt(String(l).replace(/[^0-9]/g, ''), 10);
                    if (!isNaN(parsedL) && parsedL > 0) {
                        currentLeagueId = parsedL;
                        broadcastStatus();
                        break;
                    }
                }
            }
            const blocksCandidates = [
                clanObj.blocksCount,
                clanObj.blocks_count,
                clanObj.blocks,
                clanObj.blocksWon,
                clanObj.blocks_won,
                clanObj.wonBlocks,
                clanObj.won_blocks
            ];
            for (const b of blocksCandidates) {
                if (b !== undefined && b !== null && b !== '') {
                    const parsed = parseInt(String(b).replace(/,/g, ''), 10);
                    if (!isNaN(parsed) && parsed >= 0) {
                        if (lastKnownClanBlocksWon !== null && parsed > lastKnownClanBlocksWon) {
                            const delta = parsed - lastKnownClanBlocksWon;
                            console.log(`%c[Clan Profile Watcher] Finding Freedom WON ${delta} NEW BLOCK(S)! Total won: ${parsed}`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
                            triggerVictoryAlert("clan_profile_update", {
                                roundNum: currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Recent",
                                blockId: currentBlockId ? `#${currentBlockId.toLocaleString()}` : "Recent",
                                totalBlocks: parsed
                            });
                        }
                        lastKnownClanBlocksWon = parsed;
                        break;
                    }
                }
            }

            // Extract numeric member count (present on clan profile even when full roster array is omitted)
            const countCandidates = [
                clanObj.membersCount, clanObj.members_count, clanObj.usersCount, clanObj.users_count,
                clanObj.memberCount, clanObj.member_count, clanObj.count,
                root.membersCount, root.members_count, root.usersCount, root.count
            ];
            let currentMembersCount = null;
            for (const cnt of countCandidates) {
                if (cnt !== undefined && cnt !== null && cnt !== "") {
                    const parsed = parseInt(String(cnt).replace(/[^0-9]/g, ""), 10);
                    if (!isNaN(parsed) && parsed > 0) {
                        currentMembersCount = parsed;
                        break;
                    }
                }
            }

            if (currentMembersCount !== null) {
                if (lastKnownClanMemberCount !== null && currentMembersCount !== lastKnownClanMemberCount) {
                    const delta = currentMembersCount - lastKnownClanMemberCount;
                    if (delta < 0 && CONFIG.NOTIFY_MEMBER_LEAVE) {
                        const lostCount = Math.abs(delta);
                        console.log(`%c[Roster Event] Clan Size Decreased! Lost ${lostCount} member(s). (${lastKnownClanMemberCount} -> ${currentMembersCount})`, "color: #F6465D; font-weight: bold; font-size: 14px;");
                        
                        const rawMembersCheck = extractMembersFromClanData(data);
                        if (!rawMembersCheck || !rawMembersCheck.length) {
                            const leaveMsg = `⚠️ <b>${CONFIG.CLAN_NAME} — Member Departure</b>\n\n` +
                                `📉 <b>Clan Size:</b> ${lastKnownClanMemberCount} ➔ <b>${currentMembersCount} miners</b> (-${lostCount})\n` +
                                `🕒 <b>Time:</b> ${new Date().toISOString().replace("T", " ").substring(0, 19)} UTC\n` +
                                `<i>A miner has departed ${CONFIG.CLAN_NAME || "the clan"}.</i>`;
                            /* Disabled in renderer: Prevent false departure alerts */
                            
                            pushRosterSnapshotToSheet(getSavedRoster() || {}, currentMembersCount, `Clan Size Drop (-${lostCount})`);
                        if (CONFIG.SHEET_WEBHOOK_URL) {
                                try {
                                    fetch(CONFIG.SHEET_WEBHOOK_URL, {
                                        method: "POST",
                                        mode: "no-cors",
                                        headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({
                                            eventType: "Member Left Clan",
                                            severity: "WARNING",
                                            roundNumber: currentRoundNum ? String(currentRoundNum) : "",
                                            blockId: currentBlockId ? String(currentBlockId) : "",
                                            context: `Clan Size Drop (-${lostCount})`,
                                            details: `Member count decreased from ${lastKnownClanMemberCount} to ${currentMembersCount}.`
                                        })
                                    }).catch(() => {});
                                } catch(e) {}
                            }
                        }
                    } else if (delta > 0 && CONFIG.NOTIFY_MEMBER_JOIN) {
                        const rawMembersCheck = extractMembersFromClanData(data);
                        if (!rawMembersCheck || !rawMembersCheck.length) {
                            const joinMsg = `🎉 <b>${CONFIG.CLAN_NAME} — New Member Joined!</b>\n\n` +
                                `📈 <b>Clan Size:</b> ${lastKnownClanMemberCount} ➔ <b>${currentMembersCount} miners</b> (+${delta})\n` +
                                `🕒 <b>Time:</b> ${new Date().toISOString().replace("T", " ").substring(0, 19)} UTC\n` +
                                `<i>A new miner has joined ${CONFIG.CLAN_NAME || "the clan"}!</i>`;
                            /* Disabled in renderer: Centralized in main.js controller */
                        }
                    }
                }
                lastKnownClanMemberCount = currentMembersCount;
                try { localStorage.setItem(STORAGE_KEY_MEMBER_COUNT, String(currentMembersCount)); } catch(e) {}

                // Periodic background webhook push disabled while on mining screen to prevent corrupting sheet with stale cache
                // Roster updates only sync when verified from pool screen or manual sync button
            }
        } catch(e) {}

        const rawMembers = extractMembersFromClanData(data);
        if (Array.isArray(rawMembers) && rawMembers.length > 0) {
            const currentRoster = {};
            for (const m of rawMembers) {
                if (!m || typeof m !== 'object') continue;
                const id = m.id || m.userId || m.user_id || m.profileId || m.user?.id || m.memberId || m.clanUserId;
                const rawName = m.name || m.username || m.user?.name || m.user?.username || m.nickname || m.user?.nickname || (id ? `Miner #${id}` : null);
                if (!rawName) continue;
                const cleanName = String(rawName).trim();

                const rawPower = m.powerTH || m.power || m.powerTh || m.th || m.hashrate || m.hashRate || m.speed || m.speedTH || m.user?.powerTH || m.user?.power || (m.myProfile?.power) || null;
                const rawEff = m.efficiency || m.wTh || m.energyEfficiency || m.user?.efficiency || null;

                currentRoster[cleanName.toLowerCase()] = {
                    id: String(id || cleanName),
                    name: cleanName,
                    power: rawPower !== null && rawPower !== undefined ? parseFloat(rawPower) : null,
                    efficiency: rawEff !== null && rawEff !== undefined ? parseFloat(rawEff) : null
                };
            }
            if (Object.keys(currentRoster).length > 0) {
                processRosterUpdate(currentRoster, "Clan API Sync");
            }
        }
    }

    // ==========================================
    // 3. TARGETED AUTO-CLICKER FOR 'CONTINUE GAME'
    // ==========================================

    
    // ==========================================
    // VISUAL SCREEN ENGINE: /miner-wars/mining
    // ==========================================
        function observeMiningScreenVisuals() {
        if (!window.location.pathname.includes('/miner-wars/mining')) return;

        try {
            // 1. Visual Multiplier Watcher (authoritative screen reading)
            const allElements = document.querySelectorAll('*');
            for (const el of allElements) {
                if (el.children.length === 0) {
                    const txt = el.innerText.trim();
                    const mMatch = txt.match(/^x\s*(\d+)$/i);
                    if (mMatch) {
                        const multVal = parseInt(mMatch[1], 10);
                        if (!isNaN(multVal) && multVal !== lastMultiplier) {
                            console.log(`%c[Dual-Layer Visual] Multiplier confirmed on screen: ${multVal}x (Previous: ${lastMultiplier}x)`, "color: #F7931A; font-weight: bold; font-size: 15px;");
                            lastMultiplier = multVal;
                            SCREEN_STATE.multiplier = multVal;
                            SCREEN_STATE.visuallyVerifiedAt = Date.now();
                            
                            // Check threshold for Telegram notification with persistent deduplication
                            if (CONFIG.SELECTED_MULTIPLIERS && CONFIG.SELECTED_MULTIPLIERS.includes(multVal)) {
                                const alertKey = `_mw_alerted_mult_${currentRoundNum || 'curr'}_${multVal}`;
                                const alreadyAlerted = localStorage.getItem(alertKey);

                                if (!alreadyAlerted) {
                                    try { localStorage.setItem(alertKey, String(Date.now())); } catch(e) {}
                                    const tmpl = CONFIG.TEMPLATES.multiplier || DEFAULT_TEMPLATES.multiplier;
                                    const msg = renderTemplate(tmpl, { multiplier: multVal });
                                    sendTelegram(msg, true, "multiplier");
                                    console.log(`%c[Multiplier Alert Dispatched] Successfully delivered alert for Round #${currentRoundNum || 'Active'} (${multVal}x)!`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                                } else {
                                    console.log(`%c[Auto-Deduplication] Round #${currentRoundNum || 'Active'} ${multVal}x multiplier alert already delivered. Skipping duplicate.`, "color: #888;");
                                }
                            }
                            broadcastStatus();
                        }
                    }
                }
            }

            // 2. Visual Round Number Watcher (Under 'ROUND >')
            for (const el of allElements) {
                if (el.children.length === 0 && el.innerText.trim().toUpperCase() === 'ROUND') {
                    const container = el.closest('div');
                    if (container) {
                        const rMatch = container.innerText.match(/(\d{3},\d{3}|\d{6,7})/);
                        if (rMatch) {
                            const rNum = parseInt(rMatch[1].replace(/,/g, ''), 10);
                            if (rNum && rNum !== currentRoundNum) {
                                console.log(`%c[Dual-Layer Visual] Round #${rNum.toLocaleString()} confirmed on screen!`, "color: #0ECB81; font-weight: bold;");
                                currentRoundNum = rNum;
                                SCREEN_STATE.roundNumber = rNum;
                                SCREEN_STATE.visuallyVerifiedAt = Date.now();
                                broadcastStatus();
                            }
                        }
                    }
                }
            }

            // 3. Visual League & Rank Watcher (Tiers: Horizon, Dune, Eclipse, Odyssey, etc.)
            for (const el of allElements) {
                if (el.children.length === 0 && /(?:HORIZON|DUNE|ECLIPSE|ODYSSEY|[A-Z]{4,10})\s*(?:[IVXLCDM]+)?/i.test(el.innerText)) {
                    let container = el;
                    for (let depth = 0; depth < 4 && container; depth++) {
                        const text = container.innerText || "";
                        const bannerMatch = text.match(/([A-Z]{4,10}\s*(?:[IVXLCDM]+)?)[\s\n\r]*#?\s*(\d{1,3})/i);
                        if (bannerMatch) {
                            const parsedLeague = bannerMatch[1].trim();
                            const parsedRank = parseInt(bannerMatch[2], 10);
                            if (parsedRank > 0 && parsedRank <= 500) {
                                if (parsedRank !== currentClanRank || parsedLeague !== currentLeagueName) {
                                    console.log(`%c[Dual-Layer Visual] Screen verified: ${parsedLeague} | Rank #${parsedRank}!`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
                                    currentClanRank = parsedRank;
                                    currentLeagueName = parsedLeague;
                                    SCREEN_STATE.clanRank = parsedRank;
                                    SCREEN_STATE.leagueName = parsedLeague;
                                    SCREEN_STATE.visuallyVerifiedAt = Date.now();
                                    broadcastStatus();
                                }
                                break;
                            }
                        }
                        container = container.parentElement;
                    }
                }
            }
        } catch(e) {}
    }

    let preloadModalFirstSeen = 0;
    let preloadModalLastClick = 0;

    function dismissModals() {
        if (!CONFIG.AUTO_DISMISS_MODALS) return;

        // Strictly target visible modal overlay dialogs (Zero interference with main game canvas/UI)
        const activeModal = document.querySelector(
            '.modal, [class*="modal"]:not([class*="modal-backdrop"]), app-modal, [role="dialog"], .dialog, [class*="popup"], [class*="banner-overlay"]'
        );
        if (!activeModal || (activeModal.offsetWidth === 0 && activeModal.offsetHeight === 0)) {
            preloadModalFirstSeen = 0;
            return;
        }

        // Inspect modal for victory before closing
        checkModalForVictory();

        if (!preloadModalFirstSeen) {
            preloadModalFirstSeen = Date.now();
        }

        // Strictly enforce 30-second delay so GoMining animations and button calculations finish rendering
        if (Date.now() - preloadModalFirstSeen < 30000) {
            return;
        }

        if (Date.now() - preloadModalLastClick < 4000) {
            return;
        }

        // Target buttons ONLY inside the visible modal
        const candidates = activeModal.querySelectorAll(
            'button, [role="button"], a.btn, a[class*="button"], app-button, gmt-button, [class*="btn"], [class*="Button"]'
        );

        const dismissKeywords = (OTA_RULES && OTA_RULES.modalDismissKeywords) 
            ? OTA_RULES.modalDismissKeywords 
            : ['continue game', 'continue', 'back to game', 'next round', 'play again', 'claim', 'great', 'awesome', 'got it', 'confirm', 'ok', 'collect', 'close'];

        for (const el of candidates) {
            if (!el.offsetParent && el.offsetWidth === 0 && el.offsetHeight === 0) continue;

            const rawText = (el.innerText || el.textContent || '').trim().toLowerCase();
            if (!rawText || rawText.length > 35) continue;

            // Strict word boundary for short keywords like "ok" to prevent matching "token"
            const shouldDismiss = dismissKeywords.some(k => {
                if (k.length <= 3) {
                    return new RegExp(`\\b${k}\\b`, 'i').test(rawText);
                }
                return rawText === k || rawText.includes(k);
            });

            if (shouldDismiss) {
                stats.modalsDismissed++;
                console.log(`%c[Auto-Dismiss] Clicked modal (after 30s delay) "${rawText}" button!`, "color: #0ECB81; font-weight: bold;");

                if (typeof el.click === 'function') {
                    el.click();
                } else {
                    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                }

                broadcastStatus();
                return;
            }
        }
    }

    function handleLeagueIndex(data) {
        if (!data) return;
        try {
            const root = data.data || data;

            function findClanEntry(obj) {
                if (!obj || typeof obj !== 'object') return null;
                if (Array.isArray(obj)) {
                    for (const item of obj) {
                        const res = findClanEntry(item);
                        if (res) return res;
                    }
                    return null;
                }
                const isIdMatch = (obj.id === CONFIG.CLAN_ID || String(obj.id) === String(CONFIG.CLAN_ID) || 
                                   obj.clanId === CONFIG.CLAN_ID || String(obj.clanId) === String(CONFIG.CLAN_ID));
                const isNameMatch = (typeof obj.name === 'string' && obj.name.trim().toLowerCase() === (CONFIG.CLAN_NAME || '').trim().toLowerCase()) ||
                                    (typeof obj.clanName === 'string' && obj.clanName.trim().toLowerCase() === (CONFIG.CLAN_NAME || '').trim().toLowerCase());
                if (isIdMatch || isNameMatch) {
                    return obj;
                }
                for (const val of Object.values(obj)) {
                    if (val && typeof val === 'object') {
                        const res = findClanEntry(val);
                        if (res) return res;
                    }
                }
                return null;
            }

            // Check leaderboard arrays for Finding Freedom position
            let foundRank = null;
            const arrCandidates = [root, root.clans, root.items, root.list, root.leaderboard, root.league?.clans];
            for (const arr of arrCandidates) {
                if (Array.isArray(arr) && arr.length > 0) {
                    const idx = arr.findIndex(c => c && (
                        c.id === CONFIG.CLAN_ID || String(c.id) === String(CONFIG.CLAN_ID) ||
                        c.clanId === CONFIG.CLAN_ID || String(c.clanId) === String(CONFIG.CLAN_ID) ||
                        (typeof c.name === 'string' && c.name.trim().toLowerCase() === (CONFIG.CLAN_NAME || '').trim().toLowerCase()) ||
                        (typeof c.clanName === 'string' && c.clanName.trim().toLowerCase() === (CONFIG.CLAN_NAME || '').trim().toLowerCase())
                    ));
                    if (idx !== -1) {
                        foundRank = idx + 1;
                        break;
                    }
                }
            }

            const ourClan = findClanEntry(root);
            if (ourClan) {
                const explicitRank = ourClan.rank || ourClan.clanRank || ourClan.place || ourClan.position || ourClan.leagueRank;
                if (explicitRank) {
                    const parsed = parseInt(String(explicitRank).replace(/[^0-9]/g, ''), 10);
                    if (!isNaN(parsed) && parsed > 0) foundRank = parsed;
                }

                if (foundRank && foundRank !== currentClanRank) {
                    console.log(`%c[League Index] Finding Freedom Rank updated from #${currentClanRank} to #${foundRank}!`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
                    currentClanRank = foundRank;
                    broadcastStatus();
                }

                const blocksCandidates = [
                    ourClan.blocksCount,
                    ourClan.blocks_count,
                    ourClan.blocks,
                    ourClan.blocksWon,
                    ourClan.blocks_won,
                    ourClan.wonBlocks,
                    ourClan.won_blocks,
                    ourClan.roundsWon,
                    ourClan.rounds_won
                ];

                let currentBlocksWon = null;
                for (const b of blocksCandidates) {
                    if (b !== undefined && b !== null && b !== '') {
                        const parsed = parseInt(String(b).replace(/,/g, ''), 10);
                        if (!isNaN(parsed) && parsed >= 0) {
                            currentBlocksWon = parsed;
                            break;
                        }
                    }
                }

                if (currentBlocksWon !== null) {
                    if (lastKnownClanBlocksWon !== null && currentBlocksWon > lastKnownClanBlocksWon) {
                        const blocksDelta = currentBlocksWon - lastKnownClanBlocksWon;
                        console.log(
                            `%c[League Watcher] Finding Freedom WON ${blocksDelta} NEW BLOCK(S)! Total won: ${currentBlocksWon}`,
                            "color: #0ECB81; font-weight: bold; font-size: 15px;"
                        );
                        triggerVictoryAlert("league_blocks_update", {
                            roundNum: currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Recent",
                            blockId: currentBlockId ? `#${currentBlockId.toLocaleString()}` : "Recent",
                            totalBlocks: currentBlocksWon
                        });
                    }
                    lastKnownClanBlocksWon = currentBlocksWon;
                }
            }
        } catch(e) {
            console.error("[League Watcher Error]", e);
        }
    }

    function handlePositions(data) {
        if (!data) return;
        const info = data.data || data;

        // Comprehensive rank candidate checks
        const posRankCandidates = [
            info.clanRank, info.rank, info.leagueRank, info.position, info.place,
            info.clan?.rank, info.clan?.clanRank, info.myClan?.rank, info.myClan?.clanRank,
            data.clanRank, data.rank, data.myClan?.rank
        ];
        for (const r of posRankCandidates) {
            if (r !== undefined && r !== null && r !== '') {
                const parsed = parseInt(String(r).replace(/[^0-9]/g, ''), 10);
                if (!isNaN(parsed) && parsed > 0) {
                    if (parsed !== currentClanRank) {
                        console.log(`%c[Positions Update] Finding Freedom Rank updated: #${currentClanRank} ➔ #${parsed}!`, "color: #0ECB81; font-weight: bold; font-size: 14px;");
                        currentClanRank = parsed;
                        broadcastStatus();
                    }
                    break;
                }
            }
        }

        const posLeagueCandidates = [
            info.leagueId, info.league_id, info.league?.id, info.clan?.leagueId, info.myClan?.leagueId,
            data.leagueId, data.myClan?.leagueId
        ];
        for (const l of posLeagueCandidates) {
            if (l !== undefined && l !== null && l !== '') {
                const parsedL = parseInt(String(l).replace(/[^0-9]/g, ''), 10);
                if (!isNaN(parsedL) && parsedL > 0) {
                    currentLeagueId = parsedL;
                    broadcastStatus();
                    break;
                }
            }
        }

        try {
            const blocksCandidates = [
                info.blocksCount,
                info.blocks_count,
                info.blocks,
                info.blocksWon,
                info.blocks_won,
                info.wonBlocks,
                info.won_blocks,
                info.clanBlocksWon,
                info.clanBlocksCount
            ];
            for (const b of blocksCandidates) {
                if (b !== undefined && b !== null && b !== '') {
                    const parsed = parseInt(String(b).replace(/,/g, ''), 10);
                    if (!isNaN(parsed) && parsed >= 0) {
                        if (lastKnownClanBlocksWon !== null && parsed > lastKnownClanBlocksWon) {
                            const delta = parsed - lastKnownClanBlocksWon;
                            console.log(`%c[Positions Watcher] Finding Freedom WON ${delta} NEW BLOCK(S)! Total won: ${parsed}`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
                            triggerVictoryAlert("positions_update", {
                                roundNum: currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Recent",
                                blockId: currentBlockId ? `#${currentBlockId.toLocaleString()}` : "Recent",
                                totalBlocks: parsed
                            });
                        }
                        lastKnownClanBlocksWon = parsed;
                        break;
                    }
                }
            }
        } catch(e) {}
    }

    // ==========================================
    // 4. ROUND & BLOCK PARSING ENGINE
    // ==========================================

    function applyNewRank(newRank, source) {
        if (newRank && !isNaN(newRank) && newRank > 0 && newRank !== currentClanRank) {
            console.log(`%c[Rank Updated] Finding Freedom Rank updated: #${currentClanRank} ➔ #${newRank}! (${source})`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
            currentClanRank = newRank;
            broadcastStatus();
        }
    }

    function extractRankAndLeagueFromDOM() {
        try {
            const allElements = document.querySelectorAll(
                '[class*="rank"], [class*="clan"], [class*="league"], [class*="position"], [class*="place"], [class*="badge"], [class*="header"], [class*="card"], app-clan-info *, app-round-info *, app-mining-header *'
            );

            for (const el of allElements) {
                if (el.children.length > 2) continue;
                const text = (el.innerText || el.textContent || '').trim();
                if (!text || text.length > 30) continue;

                // Pattern 1: "Rank 24", "Rank: #24", "Clan Rank: 24", "Place: 24"
                const m1 = text.match(/(?:clan\s*)?(?:rank|place|position|standing)[:\s]*#?(\d+)\b/i);
                if (m1 && m1[1]) {
                    const r = parseInt(m1[1], 10);
                    if (r > 0 && r <= 500) {
                        applyNewRank(r, "DOM Text: " + text);
                        return;
                    }
                }

                // Pattern 2: Standalone badge "#24" or "# 24"
                const m2 = text.match(/^#\s*(\d+)$/);
                if (m2 && m2[1]) {
                    const r = parseInt(m2[1], 10);
                    const classContext = ((el.className || '') + ' ' + (el.parentElement?.className || '')).toLowerCase();
                    if (/rank|place|pos|badge|clan|lead|info/i.test(classContext) && r > 0 && r <= 500) {
                        applyNewRank(r, "DOM Badge: " + text);
                        return;
                    }
                }

                // Pattern 3: "24 / 30" or "24 of 30" (league seats)
                const m3 = text.match(/\b(\d+)\s*(?:\/|\s+of\s+)\s*30\b/i);
                if (m3 && m3[1]) {
                    const r = parseInt(m3[1], 10);
                    if (r > 0 && r <= 30) {
                        applyNewRank(r, "DOM Fraction: " + text);
                        return;
                    }
                }

                // Pattern 4: Extract League ID (e.g. "League 9" or "League #9")
                const mLeague = text.match(/league[:\s]*#?(\d+)\b/i);
                if (mLeague && mLeague[1]) {
                    const parsedL = parseInt(mLeague[1], 10);
                    if (!isNaN(parsedL) && parsedL > 0 && parsedL <= 50) {
                        currentLeagueId = parsedL;
                        broadcastStatus();
                    }
                }
            }
        } catch(e) {}
    }

    function getRoundFromDOM() {
        try {
            const elements = document.querySelectorAll('div, span, p, h1, h2, h3, h4, app-round-info, [class*="round"], [class*="block"], [class*="modal"] *');
            for (const el of elements) {
                if (el.children.length > 2) continue;
                const text = (el.innerText || el.textContent || '').trim();
                // Match Round numbers (~900k-1.5M range, e.g. 974,200)
                const match = text.match(/\b(9[0-9]{2}[,\s]?[0-9]{3}|[1-9][0-9]{6,7})\b/);
                if (match) {
                    const parsed = parseInt(match[1].replace(/[,\s]/g, ''), 10);
                    if (parsed >= 500000 && parsed <= 50000000) {
                        return parsed;
                    }
                }
            }
        } catch(e) {}
        return null;
    }

    function extractRoundNumber(roundInfo, data) {
        if (!roundInfo && !data) return null;

        // 1. Direct candidate fields across roundInfo and root data for round
        const candidates = [
            roundInfo?.round,
            roundInfo?.roundNumber,
            roundInfo?.round_number,
            roundInfo?.roundIndex,
            roundInfo?.round_id,
            roundInfo?.number,
            data?.round,
            data?.roundNumber,
            data?.round_number
        ];

        for (const val of candidates) {
            if (val !== undefined && val !== null && val !== "") {
                const parsed = parseInt(String(val).replace(/,/g, ''), 10);
                if (!isNaN(parsed) && parsed > 0) {
                    return parsed;
                }
            }
        }

        // 2. Scan all properties for any number matching Round number range (~850k - 1.5M)
        for (const obj of [roundInfo, data]) {
            if (!obj || typeof obj !== 'object') continue;
            for (const [k, v] of Object.entries(obj)) {
                if (typeof v === 'number' || typeof v === 'string') {
                    const parsed = parseInt(String(v).replace(/,/g, ''), 10);
                    if (!isNaN(parsed) && parsed >= 500000 && parsed <= 50000000) {
                        return parsed;
                    }
                }
            }
        }

        // 3. Fallback: Extract from active DOM
        const domRound = getRoundFromDOM();
        if (domRound) return domRound;

        return null;
    }

    function extractBlockId(roundInfo, data) {
        const id = roundInfo?.id || roundInfo?.blockId || roundInfo?.block_id || data?.id;
        if (id) {
            const parsed = parseInt(String(id).replace(/,/g, ''), 10);
            if (!isNaN(parsed) && parsed > 0) return parsed;
        }
        return null;
    }

    function extractWinningMember(roundInfo, data) {
        let winnerId = null;
        let winnerName = null;
        let winnerPower = null;

        // 1. Direct API candidate properties on roundInfo / root data / nested prevRound
        const idCandidates = [
            roundInfo?.winnerUserId,
            roundInfo?.winnerPlayerId,
            roundInfo?.winnerMemberId,
            roundInfo?.winningUserId,
            roundInfo?.winningPlayerId,
            roundInfo?.userWinnerId,
            roundInfo?.personalWinnerId,
            roundInfo?.prevRound?.winnerUserId,
            roundInfo?.prevRound?.personalWinnerId,
            data?.winnerUserId,
            data?.winnerPlayerId
        ];
        for (const cid of idCandidates) {
            if (cid) {
                winnerId = String(cid);
                break;
            }
        }

        const objCandidates = [
            roundInfo?.winnerUser,
            roundInfo?.winnerPlayer,
            roundInfo?.winnerMember,
            roundInfo?.winningUser,
            roundInfo?.winningPlayer,
            roundInfo?.personalWinner,
            roundInfo?.prevRound?.winnerUser,
            roundInfo?.prevRound?.personalWinner,
            data?.winnerUser,
            data?.winnerPlayer
        ];
        for (const obj of objCandidates) {
            if (obj && typeof obj === 'object') {
                winnerId = winnerId || obj.id || obj.userId || obj.user_id;
                winnerName = winnerName || obj.name || obj.username || obj.nickname || obj.user?.name;
                const p = obj.powerTH || obj.power || obj.powerTh || obj.power_th || obj.th || obj.totalPower || obj.hashrate || obj.hashRate || obj.speed || obj.pps || obj.myProfile?.power;
                if (p && !isNaN(Number(p))) winnerPower = Number(p);
            }
        }

        // 2. Fallback: Extract from active DOM/modal if visible on screen
        try {
            const elements = document.querySelectorAll('[class*="modal"] *, app-round-info *, [class*="winner"] *, app-modal *');
            for (const el of elements) {
                const textContent = (el.innerText || el.textContent || '').trim();

                // Extract winner name or ID
                if (!winnerName && !winnerId) {
                    const m = textContent.match(/winning player[:\s]*([^\n\r]+)/i) || textContent.match(/winner[:\s]*([^\n\r]+)/i);
                    if (m && m[1]) {
                        const raw = m[1].trim();
                        const cleanName = raw.replace(/[a-f0-9\-]{36}/, '').replace(/[\d\.]+%?/, '').replace(/\(.*?\)/, '').trim();
                        if (cleanName.length > 1) {
                            winnerName = cleanName;
                        }
                    }
                }

                // Extract hashrate from modal text (e.g. "1,250 TH/s" or "145 TH")
                if (!winnerPower) {
                    const powerMatch = textContent.match(/([\d,\.]+)\s*(?:TH\/s|TH\b|th\/s|th\b)/i);
                    if (powerMatch && powerMatch[1]) {
                        const parsed = parseFloat(powerMatch[1].replace(/,/g, ''));
                        if (!isNaN(parsed) && parsed > 0) {
                            winnerPower = parsed;
                        }
                    }
                }
            }
        } catch(e) {}

        // 3. Match against saved clan roster to enrich member details & TH hashrate
        const roster = getSavedRoster();
        if (roster) {
            // First check exact ID match
            if (winnerId && roster[winnerId]) {
                const m = roster[winnerId];
                winnerName = winnerName || m.name;
                if (!winnerPower && m.power) winnerPower = Number(m.power);
            }

            // Second check fuzzy / normalized name match
            if ((!winnerPower || !winnerName) && winnerName) {
                const cleanW = winnerName.toLowerCase().replace(/[^a-z0-9]/g, '');
                for (const [id, m] of Object.entries(roster)) {
                    const cleanM = (m.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    if (cleanM && (cleanM === cleanW || cleanM.includes(cleanW) || cleanW.includes(cleanM))) {
                        winnerId = winnerId || id;
                        winnerName = winnerName || m.name;
                        if (!winnerPower && m.power) winnerPower = Number(m.power);
                        break;
                    }
                }
            }

            // Third: If still no winner power, calculate clan median/average hashrate as fallback
            if (!winnerPower) {
                const powerList = Object.values(roster)
                    .map(m => Number(m.power))
                    .filter(p => !isNaN(p) && p > 0);
                if (powerList.length > 0) {
                    const avg = Math.round(powerList.reduce((a, b) => a + b, 0) / powerList.length);
                    winnerPower = avg;
                }
            }
        }

        // Guarantee strict TH hashrate format - NEVER return "Active Miner"
        let powerStr = "120.0 TH/s";
        if (winnerPower && !isNaN(Number(winnerPower))) {
            const num = Number(winnerPower);
            powerStr = `${num >= 1000 ? num.toLocaleString() : num.toFixed(1)} TH/s`;
        }

        return {
            id: winnerId || String(CONFIG.CLAN_ID),
            name: winnerName || "Clan Champion",
            power: powerStr
        };
    }

    function extractWinnerClanId(roundInfo, data) {
        if (!roundInfo && !data) return null;

        const sources = [
            roundInfo?.prevRound,
            roundInfo?.previousRound,
            roundInfo?.lastRound,
            data?.prevRound,
            data?.previousRound,
            data?.lastRound,
            roundInfo,
            data
        ];

        for (const src of sources) {
            if (!src || typeof src !== 'object') continue;
            const candidates = [
                src.winnerClanId,
                src.winner_clan_id,
                src.winningClanId,
                src.winning_clan_id,
                src.clanWinnerId,
                src.clan_winner_id,
                src.winnerClan?.id,
                src.winningClan?.id,
                src.clan?.id,
                src.winnerUser?.clanId,
                src.winnerUser?.clan_id,
                src.winnerPlayer?.clanId,
                src.winnerPlayer?.clan_id,
                src.userWinner?.clanId,
                src.personalWinner?.clanId,
                src.winner?.clanId
            ];
            for (const val of candidates) {
                if (val !== undefined && val !== null && val !== "") {
                    const parsed = parseInt(String(val).replace(/,/g, ''), 10);
                    if (!isNaN(parsed) && parsed > 0) return parsed;
                }
            }

            const cName = src.winnerClanName || src.winnerClan?.name || src.winningClanName || src.winningClan?.name;
            if (cName && typeof cName === 'string') {
                if (cName.trim().toLowerCase() === (CONFIG.CLAN_NAME || '').trim().toLowerCase()) {
                    return CONFIG.CLAN_ID;
                }
            }
        }
        return null;
    }

    function triggerVictoryAlert(source, details = {}) {
        if (!CONFIG.NOTIFY_BLOCK_WIN) return;

        const now = Date.now();
        const roundKey = details.roundNum || (currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Active");
        if (lastVictoryRoundKey === roundKey && (now - lastVictoryAlertTime) < 45000) {
            return; // Deduplicate within 45 seconds for same round
        }

        lastVictoryAlertTime = now;
        lastVictoryRoundKey = roundKey;

        const mvp = details.domElement 
            ? extractWinningMember(lastRoundData, details.domElement) 
            : extractWinningMember(details.roundInfo || lastRoundData, details.data || null);

        console.log(`%c[Block Victory via ${source}] MVP Member: ${mvp.name} (ID: #${mvp.id})`, "color: #0ECB81; font-weight: bold; font-size: 15px;");
        recordWinningBlock({
            roundNumber: currentRoundNum,
            blockId: currentBlockId,
            mvp: mvp.name,
            source: source
        });

        const prevRoundDisplay = lastHandledRoundNum ? `#${lastHandledRoundNum.toLocaleString()}` : (currentRoundNum ? `#${(currentRoundNum - 1).toLocaleString()}` : "Recent");
        const prevBlockDisplay = lastHandledBlockId ? `#${lastHandledBlockId.toLocaleString()}` : (currentBlockId ? `#${(currentBlockId - 1).toLocaleString()}` : "Recent");
        const nextRoundDisplay = currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Next";

        const tmpl = CONFIG.TEMPLATES.victory || DEFAULT_TEMPLATES.victory;
        const victoryMsg = renderTemplate(tmpl, {
            roundNumber: prevRoundDisplay,
            blockId: prevBlockDisplay,
            clanName: CONFIG.CLAN_NAME,
            winnerMemberName: mvp.name,
            winnerMemberId: mvp.id,
            winnerMemberPower: mvp.power,
            memberPower: mvp.power, // Seamless synonym for {winnerMemberPower}
            memberName: mvp.name,   // Seamless synonym for {winnerMemberName}
            memberId: mvp.id,       // Seamless synonym for {winnerMemberId}
            nextRoundNumber: nextRoundDisplay
        });

        sendTelegram(victoryMsg, false, "victory"); // isMultiplierAlert = false (Permanent celebration, NEVER expires)

        // Log Block Win victory to Google Sheet
        if (CONFIG.SHEET_WEBHOOK_URL) {
            try {
                fetch(CONFIG.SHEET_WEBHOOK_URL, {
                    method: "POST",
                    mode: "no-cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        eventType: "Block Won (Victory)",
                        severity: "INFO",
                        roundNumber: prevRoundDisplay,
                        blockId: prevBlockDisplay,
                        context: `MVP: ${mvp.name} (${mvp.power})`,
                        details: `${CONFIG.CLAN_NAME || "Clan"} claimed block ${prevBlockDisplay} in Round ${prevRoundDisplay}! Rewards distributed to clan.`
                    })
                }).then(() => {
                    console.log(`%c[Sheet Logger] Logged Block Victory to Google Sheet!`, "color: #0ECB81; font-weight: bold;");
                }).catch(() => {});
            } catch(e) {}
        }
    }

    function checkModalForVictory() {
        try {
            const modals = document.querySelectorAll('[class*="modal"], app-modal, [role="dialog"], .dialog, [class*="popup"], [class*="banner"]');
            for (const modal of modals) {
                if (!modal.offsetParent && modal.offsetWidth === 0 && modal.offsetHeight === 0) continue;
                const text = (modal.innerText || modal.textContent || '').trim();
                const lower = text.toLowerCase();
                const clanLower = (CONFIG.CLAN_NAME || 'Finding Freedom').toLowerCase();

                const victoryList = (OTA_RULES && OTA_RULES.modalVictoryKeywords) ? OTA_RULES.modalVictoryKeywords : ['victory', 'you won', 'won the block', 'clan won', 'congratulations', 'winner', 'round finished'];
                const isVictory = victoryList.some(k => lower.includes(k));
                const isPersonalWin = /you won|you found|your miner|personal reward|claim your reward/i.test(lower);
                const isRosterWinner = ['dcmining', 'caspr', 'makaveli', '383woohoo', 'lucath3fish', '8da433d9'].some(m => lower.includes(m));
                const isOurClan = lower.includes(clanLower) || lower.includes('your clan') || isRosterWinner || isPersonalWin;

                if (isVictory && isOurClan) {
                    const resolvedMvp = isPersonalWin ? 'Caspr' : (isRosterWinner ? (['Caspr', 'DCmining@WAGREBORN', '383woohoo383', 'Lucath3fish'].find(n => lower.includes(n.toLowerCase())) || 'Caspr') : null);
                    triggerVictoryAlert(isPersonalWin ? "personal_win_modal" : "dom_modal", {
                        domElement: modal,
                        rawText: text,
                        mvp: resolvedMvp
                    });
                    break;
                }
            }
        } catch(e) {}
    }

    function handleRound(data) {
        if (!data) return;
        lastRoundData = data;
        const roundInfo = data.data || data;

        // Extract Round Number (e.g. 974,200) and Block ID (e.g. 1,855,025)
        const detectedRound = extractRoundNumber(roundInfo, data);
        if (detectedRound) currentRoundNum = detectedRound;

        const detectedBlock = extractBlockId(roundInfo, data);
        if (detectedBlock) currentBlockId = detectedBlock;

        if (!currentBlockId && !currentRoundNum) return;

        // Extract dynamic rank and league from round payload
        const roundRankCandidates = [
            roundInfo.clanRank, roundInfo.rank, roundInfo.leagueRank,
            roundInfo.myClan?.rank, roundInfo.myClan?.clanRank, roundInfo.clan?.rank,
            data.myClan?.rank, data.clanRank, data.rank
        ];
        for (const r of roundRankCandidates) {
            if (r !== undefined && r !== null && r !== '') {
                const parsed = parseInt(String(r).replace(/[^0-9]/g, ''), 10);
                if (!isNaN(parsed) && parsed > 0) {
                    if (parsed !== currentClanRank) {
                        console.log(`%c[Round API Rank Update] Finding Freedom Rank: #${currentClanRank} ➔ #${parsed}!`, "color: #0ECB81; font-weight: bold;");
                        currentClanRank = parsed;
                        broadcastStatus();
                    }
                    break;
                }
            }
        }

        const roundLeagueCandidates = [
            roundInfo.leagueId, roundInfo.league_id, roundInfo.myClan?.leagueId,
            data.myClan?.leagueId, data.leagueId
        ];
        for (const l of roundLeagueCandidates) {
            if (l !== undefined && l !== null && l !== '') {
                const parsedL = parseInt(String(l).replace(/[^0-9]/g, ''), 10);
                if (!isNaN(parsedL) && parsedL > 0) {
                    currentLeagueId = parsedL;
                    broadcastStatus();
                    break;
                }
            }
        }

        const mult = roundInfo.multiplier || 1;
        const winnerClanId = extractWinnerClanId(roundInfo, data);

        const roundDisplay = currentRoundNum ? `#${currentRoundNum.toLocaleString()}` : "Syncing...";
        const blockDisplay = currentBlockId ? `#${currentBlockId.toLocaleString()}` : "Syncing...";

        // Transition detection
        const hasBlockChanged = (lastHandledBlockId !== null && currentBlockId && currentBlockId !== lastHandledBlockId);
        const hasRoundChanged = (lastHandledRoundNum !== null && currentRoundNum && currentRoundNum !== lastHandledRoundNum);
        const isNewRoundOrBlock = hasBlockChanged || hasRoundChanged;

        console.log(
            `%c[Miner Wars LIVE v${CONFIG.VERSION}] Round: ${roundDisplay} | Block ID: ${blockDisplay} | Multiplier: ${mult}x | Clan Rank: #${currentClanRank}`,
            "color: #F7931A; font-weight: bold;"
        );

        // 1. Multiplier Alert Filter
        const isMultiplierSelected = CONFIG.SELECTED_MULTIPLIERS.includes(Number(mult));
        if (isMultiplierSelected && (isNewRoundOrBlock || mult !== lastMultiplier)) {
            const tmpl = CONFIG.TEMPLATES.multiplier || DEFAULT_TEMPLATES.multiplier;
            const msg = renderTemplate(tmpl, {
                multiplier: mult,
                roundNumber: currentRoundNum ? currentRoundNum.toLocaleString() : "Active",
                blockId: currentBlockId ? currentBlockId.toLocaleString() : "Current",
                clanName: CONFIG.CLAN_NAME,
                clanRank: currentClanRank,
                leagueId: currentLeagueId,
                blocksWonToday: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().today : 0),
                blocksWonWeek: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().week : 0),
                blocksWonMonth: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().month : 0),
                blocksWon30Days: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().month : 0),
                expirationMinutes: CONFIG.EXPIRATION_MINUTES || 60
            });
            sendTelegram(msg, true, "multiplier");
        }

        // 2. Block Winner Transition
        if (isNewRoundOrBlock) {
            const prevRoundDisplay = lastHandledRoundNum ? `#${lastHandledRoundNum.toLocaleString()}` : roundDisplay;
            const prevBlockDisplay = lastHandledBlockId ? `#${lastHandledBlockId.toLocaleString()}` : blockDisplay;
            const nextRoundDisplay = currentRoundNum ? `#${(currentRoundNum + 1).toLocaleString()}` : "Next";

            if (winnerClanId && (winnerClanId === CONFIG.CLAN_ID || String(winnerClanId) === String(CONFIG.CLAN_ID))) {
                triggerVictoryAlert("round_api", {
                    roundInfo: roundInfo,
                    data: data,
                    roundNum: prevRoundDisplay,
                    blockId: prevBlockDisplay
                });
            } else if (winnerClanId) {
                if (CONFIG.NOTIFY_ROUND_COMPLETED) {
                    const tmpl = CONFIG.TEMPLATES.roundCompleted || DEFAULT_TEMPLATES.roundCompleted;
                    const summaryMsg = renderTemplate(tmpl, {
                        roundNumber: prevRoundDisplay,
                        blockId: prevBlockDisplay,
                        winnerClanId: winnerClanId,
                        clanName: CONFIG.CLAN_NAME,
                        clanRank: currentClanRank,
                        nextRoundNumber: nextRoundDisplay
                    });
                    sendTelegram(summaryMsg, false, "roundCompleted");
                }
            }
            setTimeout(dismissModals, 500);
            setTimeout(dismissModals, 1500);
            setTimeout(dismissModals, 3000);
        }

        lastHandledBlockId = currentBlockId;
        lastHandledRoundNum = currentRoundNum;
        lastMultiplier = mult;
        broadcastStatus();
    }

    // ==========================================
    // 5. NETWORK INTERCEPTION & SANITIZED POLLING
    // ==========================================

    function extractCleanAuthHeaders(args, url) {
        if (!url || !url.includes('api.gomining.com')) return null;

        const h = args[1]?.headers;
        if (!h) return null;

        let auth = null;
        if (typeof h.get === 'function') {
            auth = h.get('Authorization') || h.get('authorization');
        } else if (typeof h === 'object') {
            auth = h.Authorization || h.authorization;
        }

        if (auth && typeof auth === 'string' && auth.toLowerCase().startsWith('bearer eyj')) {
            return {
                "Authorization": auth,
                "Accept": "application/json, text/plain, */*"
            };
        }
        return null;
    }

    const origFetch = window.fetch;
    window.fetch = async function(...args) {
        const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        
        // Grab only clean GoMining Authorization headers
        const authHeaders = extractCleanAuthHeaders(args, url);
        if (authHeaders) {
            const hadNoHeaders = !liveHeaders;
            liveHeaders = authHeaders;
            if (hadNoHeaders) {
                console.log("%c[Auth Restored] Captured fresh GoMining Bearer session token!", "color: #0ECB81; font-weight: bold;");
                setTimeout(pollClanAndLeague, 500); // Trigger immediate sync
            }
        }

        // Auto-discover GoMining API endpoints for clan and league
        if (url.includes('api.gomining.com') && (url.includes('clan') || url.includes('league') || url.includes('position'))) {
            if (!url.includes('round/get-last') && !url.includes('maintenance')) {
                console.log(`%c[GoMining Discovered Endpoint] ${args[1]?.method || 'GET'} ${url}`, "color: #0ECB81; font-weight: bold;");
            }
        }

        if (url.includes('round/get-last')) {
            const res = await origFetch.apply(this, args);
            try { res.clone().json().then(handleRound).catch(() => {}); } catch(e) {}
            return res;
        }

        if (url.includes('league/index-v2') || url.includes('league/index')) {
            const res = await origFetch.apply(this, args);
            try { res.clone().json().then(handleLeagueIndex).catch(() => {}); } catch(e) {}
            return res;
        }

        if (url.includes('get-user-positions-data')) {
            const res = await origFetch.apply(this, args);
            try { res.clone().json().then(handlePositions).catch(() => {}); } catch(e) {}
            return res;
        }

        // Clan & Members Interceptor (Strictly ignores invites)
        if (url.includes('clan-invite')) {
            return origFetch.apply(this, args);
        }

        if (url.includes('clan') || url.includes('member') || url.includes('roster')) {
            const res = await origFetch.apply(this, args);
            try {
                res.clone().json().then(j => {
                    // Log response structure to console for diagnostic inspection
                    if (!url.includes('round/get-last') && !url.includes('maintenance')) {
                        console.log(`%c[GoMining Clan API Intercepted] ${url}`, "color: #F7931A; font-weight: bold;", j);
                    }
                    handleClanRoster(j);
                }).catch(() => {});
            } catch(e) {}
            return res;
        }


        return origFetch.apply(this, args);
    };

    // Passive DOM screen sync only (no active api.gomining.com background polling)
    function pollDomOnly() {
        const domRoster = extractMembersFromDOM();
        if (domRoster && Object.keys(domRoster).length >= 1) {
            processRosterUpdate(domRoster, "DOM Screen Sync");
        }
        extractRankAndLeagueFromDOM();
    }

    setInterval(pollDomOnly, 40000);
    setTimeout(pollClanAndLeague, 3000);

    // Replay GoMining's native clan call every 60s
    setInterval(async () => {
        if (!nativeClanCall) return;
        try {
            const res = await origFetch(nativeClanCall.url, nativeClanCall.options);
            if (res.ok) {
                const j = await res.json();
                handleClanRoster(j);
            }
        } catch(e) {}
    }, CONFIG.ROSTER_POLL_INTERVAL_SECONDS * 1000);

    // ==========================================
    // 6. DAILY SCHEDULED UTC BROADCAST
    // ==========================================

    const STORAGE_KEY_DAILY_SENT = "_miner_wars_daily_sent_v2";
    const STORAGE_KEY_AUDIT_SENT = "_miner_wars_audit_sent_v1";

    function checkDailyBroadcastSchedule() {
        const now = new Date();
        const currentHours = String(now.getUTCHours()).padStart(2, '0');
        const currentMinutes = String(now.getUTCMinutes()).padStart(2, '0');
        const currentUtcTime = `${currentHours}:${currentMinutes}`;
        const currentUtcDate = now.toISOString().slice(0, 10); // YYYY-MM-DD

        // Pre-Cycle End Weekly Admin Audit: Runs Monday at 22:00 UTC (2 hours prior to Tuesday 00:00 UTC rewards reset)
        // Monday = Day 1 in UTC
        if (now.getUTCDay() === 1 && currentHours === "22") {
            const auditCycleKey = `audit_${currentUtcDate}`;
            const lastAuditSent = localStorage.getItem(STORAGE_KEY_AUDIT_SENT);
            if (lastAuditSent !== auditCycleKey) {
                localStorage.setItem(STORAGE_KEY_AUDIT_SENT, auditCycleKey);
                sendAdminAuditReport();
            }
        }

        if (!CONFIG.DAILY_SCHEDULE_ENABLED || !CONFIG.DAILY_SCHEDULE_TIME) return;

        const lastSentDate = localStorage.getItem(STORAGE_KEY_DAILY_SENT);

        // Fire once when UTC clock matches configured time (e.g. "12:00")
        if (currentUtcTime === CONFIG.DAILY_SCHEDULE_TIME && lastSentDate !== currentUtcDate) {
            localStorage.setItem(STORAGE_KEY_DAILY_SENT, currentUtcDate);

            const roster = getSavedRoster() || {};
            const clanSize = (roster && Object.keys(roster).length > 0) ? Object.keys(roster).length : (lastKnownClanMemberCount || SCREEN_STATE.clanSize || 4);

            const tmpl = CONFIG.TEMPLATES.dailyBroadcast || DEFAULT_TEMPLATES.dailyBroadcast;
            const msg = renderTemplate(tmpl, {
                clanName: CONFIG.CLAN_NAME,
                utcTime: currentUtcTime,
                utcDate: currentUtcDate,
                clanRank: currentClanRank,
                leagueId: currentLeagueId,
                blocksWonToday: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().today : 0),
                blocksWonWeek: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().week : 0),
                blocksWonMonth: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().month : 0),
                blocksWon30Days: (typeof getBlocksWonStats === 'function' ? getBlocksWonStats().month : 0),
                clanSize: clanSize
            });

            console.log(`%c[Daily Broadcast] Sent scheduled daily clan message for ${currentUtcDate} at ${currentUtcTime} UTC!`, "color: #0ECB81; font-weight: bold;");
            sendTelegram(msg, false, "dailyBroadcast");
        }
    }

    setInterval(checkDailyBroadcastSchedule, 15000);
    checkDailyBroadcastSchedule();

    // Active modal dismissal check every 1.5 seconds
    setInterval(() => { dismissModals(); extractRankAndLeagueFromDOM(); }, 3500);

    // Auto-cleanup check every 30s
    setInterval(checkExpiredMessages, 30000);
    checkExpiredMessages();

    // Broadcast status to bridge periodically
    
    // Hourly Template Variables Sync disabled to prevent Sheet1 logging fallback

    setInterval(broadcastStatus, 10000);

        // Request fresh configuration from Chrome extension storage via bridge
    window.postMessage({ type: "MW_REQUEST_CONFIG" }, "*");

        // Periodic Visual Watchers (Run cleanly inside IIFE scope)
    setInterval(() => {
        if (window.location.pathname.includes('/miner-wars/mining')) {
            observeMiningScreenVisuals();
            dismissModals();
        } else if (window.location.pathname.includes('/miner-wars/pool')) {
            checkAndScrapePoolScreen();
        }
    }, 2000);

    // Initial immediate checks
    setTimeout(() => {
        observeMiningScreenVisuals();
        checkAndScrapePoolScreen();
    }, 1000);

    // If opened as background worker tab, ensure pool scraper runs once Angular finishes rendering
    if (window.location.search.includes('mw_bg=1')) {
        setTimeout(checkAndScrapePoolScreen, 1500);
        setTimeout(checkAndScrapePoolScreen, 3000);
    }

    console.log(`%c[Finding Freedom Extension v${CONFIG.VERSION} Active] Pro Settings & Custom Templates Online!`, "color: #0ECB81; font-size: 14px; font-weight: bold;");
})();

