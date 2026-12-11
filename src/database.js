/**
 * Finding Freedom Desktop - Local Ledger & Database Engine
 * Zero-dependency embedded atomic storage supporting Daily (00:00-00:00 UTC)
 * and Weekly (Tuesday-Tuesday UTC) game cycles with audit history, persistent
 * multiplier deduplication across app restarts, and 15-minute auto-deletion queue.
 */

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { protectConfigSecretsForDisk, unprotectConfigSecretsFromDisk } = require('./security/secrets');

class ClanDatabase {
    constructor(userDataPath, options = {}) {
        this.baseDir = userDataPath || path.join(process.env.APPDATA || (process.platform === 'darwin' ? path.join(process.env.HOME, 'Library', 'Preferences') : path.join(process.env.HOME, '.config')), 'FindingFreedomCompanion');
        this.dbFile = path.join(this.baseDir, 'clan_ledger.json');
        this.lastGoodFile = path.join(this.baseDir, 'clan_ledger.last_good.json');
        this.patchDir = path.join(this.baseDir, 'patch_prompts');
        this.safeStorage = options.safeStorage || null;
        this.initFailed = false;
        this.data = this.getDefaultSchema();

        this.init();
    }

    unlockSecrets(safeStorageOverride = null) {
        if (safeStorageOverride) this.safeStorage = safeStorageOverride;
        if (this.data && this.data.config) {
            unprotectConfigSecretsFromDisk(this.data.config, this.safeStorage);
        }
        return this.data?.config;
    }

    hasPopulatedData(d) {
        if (!d || typeof d !== 'object') return false;
        const cfg = d.config || {};
        return !!(cfg.telegramBotToken || cfg.clanName || cfg.clanId || Object.keys(d.weeklyLedger || {}).length > 0 || (d.blockHistory || []).length > 0);
    }

    init() {
        try {
            if (!fs.existsSync(this.baseDir)) {
                fs.mkdirSync(this.baseDir, { recursive: true });
            }
            if (!fs.existsSync(this.patchDir)) {
                fs.mkdirSync(this.patchDir, { recursive: true });
            }

            if (fs.existsSync(this.dbFile)) {
                const raw = fs.readFileSync(this.dbFile, 'utf-8');
                const parsed = JSON.parse(raw);
                this.data = this.mergeWithDefaults(parsed);
                unprotectConfigSecretsFromDisk(this.data.config, this.safeStorage);
                if (this.hasPopulatedData(this.data)) {
                    try {
                        const diskSnap = { ...this.data, config: protectConfigSecretsForDisk(this.data.config, this.safeStorage) };
                        fs.writeFileSync(this.lastGoodFile, JSON.stringify(diskSnap, null, 2), 'utf-8');
                    } catch (_) {}
                } else if (fs.existsSync(this.lastGoodFile)) {
                    try {
                        const backupRaw = fs.readFileSync(this.lastGoodFile, 'utf-8');
                        const backupParsed = JSON.parse(backupRaw);
                        if (this.hasPopulatedData(backupParsed)) {
                            this.data = this.mergeWithDefaults(backupParsed);
                            unprotectConfigSecretsFromDisk(this.data.config, this.safeStorage);
                        }
                    } catch (_) {}
                }
            } else {
                this.save();
            }
        } catch (e) {
            console.error("[Database Init Error]", e);
            this.initFailed = true;
            try {
                if (fs.existsSync(this.dbFile)) {
                    fs.copyFileSync(this.dbFile, this.dbFile + '.backup-' + Date.now());
                }
                if (fs.existsSync(this.lastGoodFile)) {
                    const backupRaw = fs.readFileSync(this.lastGoodFile, 'utf-8');
                    const backupParsed = JSON.parse(backupRaw);
                    this.data = this.mergeWithDefaults(backupParsed);
                    unprotectConfigSecretsFromDisk(this.data.config, this.safeStorage);
                    this.initFailed = false;
                }
            } catch (_) {}
        }
    }

    getDefaultSchema() {
        return {
            version: "1.2.8",
            config: {
                clanName: "",
                clanId: "",
                leagueId: 9,
                clanRank: 28,
                telegramBotToken: "",
                telegramChatId: "",
                channelMinerWars: "",
                channelGeneralChat: "",
                channelWarzone: "",
                channelSoloEarnings: "",
                channelRaffle: "",
                adminChatId: "",
                selectedMultipliers: [4, 8, 16, 32, 64, 128, 256],
                autoDeleteMultipliers: true,
                expirationMinutes: 15,
                notifyBlockWin: true,
                notifyRoundCompleted: true,
                notifyMemberJoin: true,
                notifyMemberLeave: true,
                notifyMemberUpgrade: true,
                autoDismissModals: true,
                dailyScheduleEnabled: true,
                dailyScheduleTime: "23:50",
                licenseKey: "",
                licenseTier: "free",
                licenseExpiresAt: null,
                licenseLastCheckedAt: 0,
                instanceId: "",
                clanReferralUrl: "",
                templateDestinations: {
                    multiplier: "minerWarsUpdates",
                    victory: "minerWarsUpdates",
                    roundCompleted: "minerWarsUpdates",
                    memberJoin: "minerWarsUpdates",
                    memberLeave: "minerWarsUpdates",
                    memberUpgrade: "minerWarsUpdates",
                    memberRename: "minerWarsUpdates",
                    dailyBroadcast: "minerWarsUpdates",
                    weeklyLeaderboard: "minerWarsUpdates",
                    lowestContributors: "adminDiagnostics",
                    blockEquity: "adminDiagnostics",
                    soloDailyEstimate: "soloEarnings",
                    soloWeeklyEstimate: "soloEarnings",
                    btcNetworkHeartbeat: "generalChat",
                    gmtTokenomicsHeartbeat: "generalChat",
                    recruitmentPost: "adminDiagnostics",
                    raffleOpening: "raffle",
                    raffleDailyProgress: "raffle",
                    raffleWeeklyProgress: "raffle",
                    raffleWinners: "raffle"
                },
                                templates: {
                    multiplier: `🚨 <b>MINER WARS MULTIPLIER ALERT: {multiplier}x!</b> 🚨

⚡ <b>Round:</b> <b>#{roundNumber}</b>
🔥 <b>Multiplier:</b> <b>{multiplier}x Points</b>
🛡️ <b>Clan:</b> {clanName}
🛡️ <b>Clan Power:</b> {clanPower}
🏆 <b>Blocks Today:</b> #{blocksWonToday} 🏆
🏆 <b>Blocks This Week:</b> #{blocksWonWeek} 🏆
🏆 <b>Current Rank:</b> <b>#{clanRank}</b>

👉 <a href="{miningUrl}"><b>Boost Now in GoMining</b></a> <i>to maximize clan block rewards!</i>

<b>Do Not Boost More Than You Wish To Lose!</b>

⏱️ <i>(This multiplier notification expires in {expirationMinutes} minutes)</i>`,
                    victory: `🏆 <b>VICTORY! CLAN WON THE BLOCK!</b> 🏆

⚡ <b>Round:</b> #{roundNumber} ({multiplier}x)
🛡️ <b>Winning Clan:</b> <b>{clanName}</b>
🛡️ <b>Clan Power:</b> <b>{clanPower}</b>
👑 <b>MVP Block Winner:</b> <b>{winnerMemberName} with {memberPower} in power!!</b>
🏆 <b>Blocks Today:</b> #{blocksWonToday} 🏆
🏆 <b>Blocks This Week:</b> #{blocksWonWeek} 🏆
💰 BTC &amp; GOMINING rewards in calculation for clan members!

Next Round #{nextRoundNumber} is now underway.

🚨🚨🚨🚨🚨 <i>Make sure your Gomining profile name and Telegram name match for recognition.</i>🚨🚨🚨🚨🚨`,
                    roundCompleted: `🏁 <b>Round #{roundNumber} Completed</b>

⛏️ <b>Block ID:</b> #{blockId}
🥇 <b>Block Winner Clan ID:</b> #{winnerClanId}
🛡️ <b>Our Clan:</b> {clanName} (Rank #{clanRank})

Next Round #{nextRoundNumber} has begun.`,
                    memberJoin: `👋 <b>NEW CLAN MEMBER JOINED!</b> 🎉

🛡️ <b>Clan:</b> {clanName}
👤 <b>Miner:</b> <b>{memberName}</b>
⚡ <b>Hashrate:</b> {memberPower}
🔋 <b>Efficiency:</b> {memberEfficiency}
👥 <b>Total Clan Size:</b> {clanSize} members

💬 <i>Welcome to {clanName}! Let's build that hashrate and hunt those blocks! ⛏️🚀</i>
💬 <i>If {memberName} hasn't joined Telegram don't be afraid to send a message in game! ⛏️🚀</i>`,
                    memberLeave: `🚪 <b>MEMBER LEFT CLAN</b>

🛡️ <b>Clan:</b> {clanName}
👤 <b>Miner:</b> <b>{memberName}</b> (ID: <code>#{memberId}</code>)
⚡ <b>Previous Power:</b> {memberPower}
👥 <b>Remaining Members:</b> {clanSize} members

<i>Clan roster updated. We're sorry to see them go..</i>`,
                    memberRename: `✏️ <b>CLAN MEMBER RENAMED!</b>

🛡️ <b>Clan:</b> {clanName}
👤 <b>Previous Name:</b> <code>{oldName}</code>
✨ <b>New Name:</b> <b>{newName}</b>
⚡ <b>Hashrate:</b> {memberPower}
👥 <b>Clan Size:</b> {clanSize} members`,
                    memberUpgrade: `🚀 <b>CLAN MEMBER UPGRADE!</b> 🚀

🛡️ <b>Clan:</b> {clanName}
👤 <b>Miner:</b> <b>{memberName}</b>
{upgradeDetails}

💪 <i>Clan power is growing! Huge props for the upgrade! ⛏️🔥</i>`,
                    dailyBroadcast: `🌅 <b>{clanName} — DAILY CLAN BRIEFING</b> 🛡️

⏰ <b>Time:</b> {utcTime} UTC ({utcDate})
🏆 <b>Current Rank:</b> #{clanRank}
👥 <b>Clan Members:</b> {clanSize} miners
🛡️ <b>Clan Power:</b> <b>{clanPower}</b>
🏆 <b>Blocks Today:</b> #{blocksWonToday} 🏆
🏆 <b>Blocks This Week:</b> #{blocksWonWeek} 🏆

🏆 TOP CONTRIBUTORS TODAY:
{topContributorsToday}

⚡ <i>Don't forget to hit the Service Button to maintain your discount and get extra points added on your behalf to the round you click it on!</i>

⚡ <i>Keep pushing hashrate, lock in your boosts, and let's conquer those blocks today!</i>
⛏️🔥 <b>{clanName} to the Moon! 🚀</b>`,
                    weeklyLeaderboard: `👑 <b>{clanName} — WEEKLY MVP LEADERBOARD</b> 🏆

📅 <b>Rewards Week:</b> {weekStartDate} – {weekEndDate} UTC
⛏️ <b>Total Clan Blocks Won:</b> {blocksWonWeek} blocks

🏆 <b>TOP CONTRIBUTORS THIS WEEK:</b>
{topContributorsWeek}

💬 <i>Huge congratulations to our top block hunters! Keep boosting, locking in multipliers, and powering the clan forward! 🚀🔥</i>`,
                    lowestContributors: `⚠️ <b>CLAN REWARDS CYCLE AUDIT — LOWEST CONTRIBUTORS</b> ⚠️

🛡️ <b>Clan:</b> {clanName} (Rank #{clanRank} | {leagueName})
📅 <b>Cycle Ending:</b> {weekEndDate} 00:00 UTC
⛏️ <b>Total Clan Blocks Won:</b> {blocksWonWeek} blocks
👥 <b>Total Clan Size:</b> {clanSize} members ({clanPower})

📉 <b>LOWEST 5 CONTRIBUTORS THIS CYCLE:</b>
{lowestContributorsWeek}

ℹ️ <i>Automated pre-cycle end administrative audit delivered to Admin Diagnostic channel.</i>`,
                    blockEquity: `📊 <b>Block #{roundNumber} ({multiplier}x) Equity</b>
⚡ <b>Fleet:</b> {memberCount} miners · {clanPower} · {avgEfficiency}
🌐 <b>Est. Pool:</b> ~{effectiveLeagueTH} TH ({weeklyLeagueBtc} BTC/wk)
💰 <b>Est. Block Reward:</b> <b>~{roundGrossSats} sats</b> (gross)
🏅 <b>MVP:</b> {mvpName} ({mvpWinsLabel})

{memberEquityLines}`,
                    soloDailyEstimate: `📊 <b>{clanName} — DAILY SOLO EARNINGS ESTIMATE</b> ⛏️

⏰ <b>Date:</b> {utcDate} ({utcTime} UTC)
🌐 <b>Assumptions:</b> {dailySatsPerTH} gross sats/TH | $0.05/kWh + $0.0089/TH/day
👥 <b>Active Fleet:</b> {memberCount} miners ({clanPower})

💰 <b>EST. DAILY NET SOLO RANGE BY MEMBER (0% – Farm-Tier Max Discount):</b>
{memberSoloLines}

🧮 <b>Total Fleet Solo Equivalent:</b> {totalSoloRange}
<i>Max discount per member = 20% GMT token + 3% Service button + TH-based VIP tier (0%–6%), assuming VIP status is dictated by farm TH level rather than accumulated GMT/veGOMINING. Gross yield is estimated from live Bitcoin network FPPS math and may vary ~1%–3% from actual GoMining pool payouts (Binance/Antpool/SpiderPool fees &amp; luck).</i>`,
                    soloWeeklyEstimate: `📊 <b>{clanName} — WEEKLY SOLO EARNINGS ESTIMATE</b> 🏆

📅 <b>Cycle:</b> {weekStartDate} – {weekEndDate} UTC
🌐 <b>Assumptions:</b> {dailySatsPerTH} gross sats/TH | $0.05/kWh + $0.0089/TH/day
👥 <b>Active Fleet:</b> {memberCount} miners ({clanPower})

💰 <b>EST. 7-DAY NET SOLO RANGE BY MEMBER (0% – Farm-Tier Max Discount):</b>
{memberSoloLines}

🧮 <b>Total Fleet 7-Day Solo Equivalent:</b> {totalSoloRange}
<i>Max discount per member = 20% GMT token + 3% Service button + TH-based VIP tier (0%–6%), assuming VIP status is dictated by farm TH level rather than accumulated GMT/veGOMINING. Gross yield is estimated from live Bitcoin network FPPS math and may vary ~1%–3% from actual GoMining pool payouts (Binance/Antpool/SpiderPool fees &amp; luck).</i>`,
                    btcNetworkHeartbeat: `💓 <b>BTC NETWORK HEARTBEAT</b>
📅 <b>Date:</b> {utcDate} ({utcTime} UTC)

₿ <b>BTC Price:</b> {btcPriceUsd}
⚙️ <b>Difficulty:</b> {difficultySummary}
⛏️ <b>Sats/TH Impact:</b> {satsImpactSummary}

⚡ <b>Network Hashrate:</b> {hashrateCurrent}
📊 <b>30d Range:</b> {hashrateRange}
⏱️ <b>Block Pace:</b> {blockPaceSummary}

💸 <b>Fee Earnings:</b> {feeEarningsSummary}
🚦 <b>Mempool:</b> {mempoolFeeSummary}

⏳ <b>Next Halving:</b> {halvingSummary}`,
                    gmtTokenomicsHeartbeat: `💎 <b>GOMINING TOKENOMICS HEARTBEAT</b>
📅 <b>Date:</b> {utcDate} ({utcTime} UTC)

💵 <b>Price:</b> {priceSummary}
📊 <b>24h Volume:</b> {volumeSummary}

🪙 <b>Total / Circ. Supply:</b> {supplySummary}
🔥 <b>Total Burned:</b> {burnedSummary}
📉 <b>Weekly Net Burn:</b> {weeklyBurnSummary}
⚡ <b>Daily Maint. Demand:</b> {maintDemandSummary}

🔒 <b>veGOMINING Locked:</b> {lockedSummary}
⏳ <b>Average Lock:</b> {avgLockSummary}

🔄 <b>Current Epoch:</b> {epochSummary}
🗓️ <b>Burn &amp; Mint Cycle:</b> {cycleSummary}
⚖️ <b>Mint Split:</b> {mintSplitSummary}

🎯 <b>Reward Mode Signal:</b> {rewardSignalSummary}
📈 <b>GMT/BTC Rate:</b> {rewardRateSummary}`,
                    recruitmentPost: `🛡️ <b>JOIN {clanName} — GOMINING MINER WARS ({leagueName})</b> ⛏️

Looking for an organized, active clan where your hashrate actually works for you? {clanName} has open seats for long-term miners.

📊 <b>TODAY'S LIVE SNAPSHOT</b>
• League &amp; Rank: {leagueName} — Rank #{clanRank}
• Active Fleet Power: {clanPower}
• Roster: {clanSize} / 50 members ({openSeats} seats open)
• Blocks Won Today: {blocksWonToday}
• Blocks Won This Cycle: {blocksWonWeek}

⚡ <b>WHY MINERS STAY</b>
• 24/7 Live Telegram Alerts — 4x–64x multipliers &amp; block-win updates
• Transparent Tracking — Daily briefings &amp; weekly MVP leaderboards

👉 Search <b>Clan ID: {clanId}</b> ("{clanName}") in GoMining Miner Wars to apply, and join {telegramChatId} on Telegram once accepted!`,
                    raffleOpening: `🎟️ <b>{clanName} — {raffleTitle} IS LIVE!</b> 🎟️

🏆 <b>Type:</b> {raffleType} ({cadence})
⚙️ <b>Rule:</b> {scoringRule}
🎁 <b>Prize:</b> {prizeSummary}
🥇 <b>Winners:</b> {winnerCount}
⏳ <b>Ends:</b> {endDate}

<i>Good luck to everyone in {clanName}—start stacking tickets now!</i>`,
                    raffleDailyProgress: `📊 <b>{clanName} — {raffleTitle} (Daily Update)</b>

🎁 <b>Prize:</b> {prizeSummary}
🎟️ <b>Total Tickets in Pool:</b> {totalTickets}
⏳ <b>Time Remaining:</b> {timeRemaining}

<b>Top Contenders:</b>
{leaderboardLines}`,
                    raffleWeeklyProgress: `📅 <b>{clanName} — {raffleTitle} (Weekly Progress)</b>

🎁 <b>Prize:</b> {prizeSummary}
🎟️ <b>Total Tickets in Pool:</b> {totalTickets}
⏳ <b>Time Remaining:</b> {timeRemaining}

<b>Current Standings:</b>
{leaderboardLines}`,
                    raffleWinners: `🎉 <b>{clanName} — {raffleTitle} WINNERS!</b> 🎉

🎁 <b>Prize:</b> {prizeSummary}
🎟️ <b>Total Pool Tickets:</b> {totalTickets}

{winnersLines}

📩 <i>Winners: Please DM a Clan Admin to claim and redeem your prize!</i>`
                }
            },
            roster: {
                "caspr": { name: "Caspr", power: 286.88, efficiency: 14.94, joinDate: "Oct 25, 2026", status: "Active" },
                "dcminingwagreborn": { name: "DCmining@WAGREBORN", power: 5651.12, efficiency: 32.08, joinDate: "Nov 8, 2026", status: "Active" },
                "383woohoo383": { name: "383woohoo383", power: 12.11, efficiency: 15.00, joinDate: "Oct 29, 2026", status: "Active" },
                "lucath3fish": { name: "Lucath3fish", power: 8.89, efficiency: 26.42, joinDate: "Oct 28, 2026", status: "Active" },
            },
            upgradeHistory: [],
            dailyLedger: {},
            weeklyLedger: {},
            multiplierHistory: [],
            blockHistory: [],
            learnedPoolsByMult: {},
            learnedDurationCutoffs: [180, 600, 1500],
            leagueResetAt: null,
            raffles: {
                active: [],
                scheduled: [],
                history: []
            },
            liveTelegramDashboard: {
                enabled: false,
                destKey: "adminDiagnostics",
                chatId: null,
                messageId: null,
                lastUpdatedAt: null
            },
            liveTelegramTacticalEdge: {
                enabled: false,
                destKey: "warzone",
                chatId: null,
                messageId: null,
                lastUpdatedAt: null
            },
            telegramMembers: {},
            sentMultiplierAlerts: {},
            alertedVictories: {},
            announcedMembers: { "caspr": true, "makaveli": true, "383woohoo383": true, "lucath3fish": true, "dcminingwagreborn": true },
            autoDeleteQueue: [],
            lastKnownClanBlocksWon: null,
            lastKnownRound: 975227,
            lastKnownRank: 28,
            diagnostics: {
                totalModalsDismissed: 0,
                totalAlertsSent: 0,
                totalRefreshes: 0,
                totalMessagesDeleted: 0,
                errorLogs: []
            }
        };
    }

    mergeWithDefaults(parsed) {
        const defaults = this.getDefaultSchema();
        const mergedConfig = { ...defaults.config, ...(parsed.config || {}) };
        mergedConfig.templates = { ...defaults.config.templates, ...(parsed.config?.templates || {}) };
        mergedConfig.templateDestinations = { ...defaults.config.templateDestinations, ...(parsed.config?.templateDestinations || {}) };

        try {
            if (mergedConfig.templates.blockEquity && (
                mergedConfig.templates.blockEquity.includes('5% owner fee on GMT only') ||
                mergedConfig.templates.blockEquity.includes('{roundEstNetSats}') ||
                mergedConfig.templates.blockEquity.includes('{memberEquityLines}\n<i>Estimated total rewards')
            )) {
                mergedConfig.templates.blockEquity = defaults.config.templates.blockEquity;
            }
        } catch (_) {}
                // Graduate Solo Daily/Weekly estimates out of Phase 2 Beta
        if (mergedConfig.templates) {
            for (const sk of ['soloDailyEstimate', 'soloWeeklyEstimate']) {
                if (typeof mergedConfig.templates[sk] === 'string') {
                    mergedConfig.templates[sk] = mergedConfig.templates[sk]
                        .replace(/\[Phase 2 Beta\]\s*/g, '')
                        .replace(/\s*Delivered to Admin Diagnostics only while Phase 2 is in beta\./g, '');
                }
            }
        }
        // Auto-sanitize all templates: strip literal \r\n and \n escape sequences to real newlines
        if (mergedConfig.templates) {
            for (const [k, v] of Object.entries(mergedConfig.templates)) {
                if (typeof v === 'string') {
                    mergedConfig.templates[k] = v
                        .replace(/\\r\\n/g, '\n')
                        .replace(/\\n/g, '\n')
                        .replace(/\\r/g, '\n')
                        .replace(/\r\n/g, '\n')
                        .replace(/\r/g, '\n')
                        .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
                }
            }
        }
        // Auto-migrate victory template to include ({multiplier}x) right after #{roundNumber}
        if (mergedConfig.templates && mergedConfig.templates.victory && !mergedConfig.templates.victory.includes('{multiplier}')) {
            mergedConfig.templates.victory = mergedConfig.templates.victory.replace(
                /#\{roundNumber\}/g,
                '#{roundNumber} ({multiplier}x)'
            );
        }
        // Auto-migrate legacy 60-minute templates and default to 15
        if (mergedConfig.templates && mergedConfig.templates.multiplier) {
            mergedConfig.templates.multiplier = mergedConfig.templates.multiplier
                .replace(/expires in 60 minutes/gi, 'expires in {expirationMinutes} minutes')
                .replace(/expires in \d+ minutes/gi, 'expires in {expirationMinutes} minutes');
        }
        if (!mergedConfig.expirationMinutes || mergedConfig.expirationMinutes === 60) {
            mergedConfig.expirationMinutes = 15;
        }
        if (!mergedConfig.dailyScheduleTime || mergedConfig.dailyScheduleTime === "12:00" || mergedConfig.dailyScheduleTime === "00:00") {
            mergedConfig.dailyScheduleTime = "23:50";
        }

        // Purge legacy learning samples that lack a valid round duration (durationSec > 0)
        const cleanLearnedPools = {};
        if (parsed.learnedPoolsByMult && typeof parsed.learnedPoolsByMult === 'object') {
            for (const [mKey, bucket] of Object.entries(parsed.learnedPoolsByMult)) {
                if (!bucket || typeof bucket !== 'object') continue;
                const validSamples = Array.isArray(bucket.samples)
                    ? bucket.samples.filter(s => s && Number(s.durationSec) > 0)
                    : [];
                const validWinners = Array.isArray(bucket.winnerSamples)
                    ? bucket.winnerSamples.filter(w => w && Number(w.durationSec) > 0)
                    : [];
                const validPace = Array.isArray(bucket.paceSamples)
                    ? bucket.paceSamples.filter(p => p && (p.peakPacePerMin > 0 || p.avgPacePerMin > 0))
                    : [];
                if (validSamples.length === 0 && validWinners.length === 0 && validPace.length === 0) continue;
                const sorted = validSamples.map(s => s.poolPps || 0).filter(v => v > 0).sort((a, b) => a - b);
                const p75Idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.75));
                cleanLearnedPools[mKey] = {
                    samples: validSamples,
                    avgPoolPps: sorted.length > 0 ? Math.round(sorted[p75Idx]) : 0,
                    wins: validSamples.filter(s => s.won).length,
                    losses: validSamples.filter(s => !s.won).length,
                    winnerSamples: validWinners,
                    paceSamples: validPace
                };
            }
        }

        return {
            ...defaults,
            ...parsed,
            config: mergedConfig,
            upgradeHistory: Array.isArray(parsed.upgradeHistory)
                ? parsed.upgradeHistory.filter(u => u && u.timestamp !== '2026-11-08T07:50:00Z')
                : [],
            roster: (parsed.roster && Object.keys(parsed.roster).length > 0)
                ? parsed.roster
                : defaults.roster,
            blockHistory: Array.isArray(parsed.blockHistory) ? parsed.blockHistory : defaults.blockHistory,
            liveTelegramDashboard: { ...defaults.liveTelegramDashboard, ...(parsed.liveTelegramDashboard || {}) },
            liveTelegramTacticalEdge: { ...defaults.liveTelegramTacticalEdge, ...(parsed.liveTelegramTacticalEdge || {}) },
            telegramMembers: (parsed.telegramMembers && typeof parsed.telegramMembers === 'object') ? parsed.telegramMembers : {},
            learnedPoolsByMult: cleanLearnedPools,
            leagueResetAt: parsed.leagueResetAt || null,
            learnedDurationCutoffs: (Array.isArray(parsed.learnedDurationCutoffs) && parsed.learnedDurationCutoffs.length >= 3)
                ? parsed.learnedDurationCutoffs
                : defaults.learnedDurationCutoffs,
            announcedMembers: { ...defaults.announcedMembers, ...(parsed.announcedMembers || {}) },
            alertedVictories: { ...defaults.alertedVictories, ...(parsed.alertedVictories || {}) },
            sentMultiplierAlerts: { ...defaults.sentMultiplierAlerts, ...(parsed.sentMultiplierAlerts || {}) },
            autoDeleteQueue: Array.isArray(parsed.autoDeleteQueue) ? parsed.autoDeleteQueue : defaults.autoDeleteQueue,
            lastKnownClanBlocksWon: parsed.lastKnownClanBlocksWon !== undefined ? parsed.lastKnownClanBlocksWon : null,
            diagnostics: { ...defaults.diagnostics, ...(parsed.diagnostics || {}) },
            raffles: {
                active: Array.isArray(parsed.raffles?.active) ? parsed.raffles.active : [],
                scheduled: Array.isArray(parsed.raffles?.scheduled) ? parsed.raffles.scheduled : [],
                history: Array.isArray(parsed.raffles?.history) ? parsed.raffles.history : []
            }
        };
    }

    getEffectiveLicenseTier() {
        const cfg = this.data?.config || {};
        if (String(cfg.clanId || '').trim() === '47806') return 'pro';
        const t = String(cfg.licenseTier || 'free').toLowerCase();
        if (['pro', 'hybrid', 'promo'].includes(t)) {
            if (!cfg.licenseExpiresAt || new Date(cfg.licenseExpiresAt).getTime() > Date.now()) {
                return t;
            }
        }
        return 'free';
    }

    ensureInstanceId() {
        if (!this.data.config) this.data.config = {};
        if (!this.data.config.instanceId) {
            this.data.config.instanceId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
        }
        return this.data.config.instanceId;
    }

    saveNow() {
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
        try {
            const targetFile = this.initFailed ? (this.dbFile + '.recovery.json') : this.dbFile;
            const tempFile = targetFile + '.tmp';
            const diskPayload = { ...this.data, config: protectConfigSecretsForDisk(this.data.config, this.safeStorage) };
            fs.writeFileSync(tempFile, JSON.stringify(diskPayload), 'utf-8');
            fs.renameSync(tempFile, targetFile);
        } catch (e) {
            console.error("[Database Save Error]", e);
        }
    }

    save() {
        if (this._saveTimer) return;
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this.saveNow();
        }, 500);
    }

    // Persistent Multiplier Deduplication & Auto-Deletion Queue
    hasAlertedVictory(key) {
        if (!key) return false;
        return !!(this.data.alertedVictories && this.data.alertedVictories[String(key)]);
    }

    recordAlertedVictory(key) {
        if (!key) return;
        this.data.alertedVictories = this.data.alertedVictories || {};
        this.data.alertedVictories[String(key)] = Date.now();
        this.save();
    }

    hasAlertedMultiplier(roundNum, multiplier) {
        if (!roundNum || !multiplier) return false;
        const key = `${roundNum}_${multiplier}`;
        return !!this.data.sentMultiplierAlerts[key];
    }

    recordSentMultiplierAlert(roundNum, multiplier, messageId, chatId, threadId, lifespanMs = 15 * 60 * 1000) {
        const key = `${roundNum}_${multiplier}`;
        const now = Date.now();
        const expiresAt = now + lifespanMs;

        this.data.sentMultiplierAlerts[key] = {
            roundNumber: roundNum,
            multiplier: multiplier,
            messageId: messageId,
            chatId: chatId,
            threadId: threadId,
            sentAt: now,
            expiresAt: expiresAt
        };

        if (messageId && chatId) {
            const existingIdx = this.data.autoDeleteQueue.findIndex(q => q.messageId === messageId);
            const entry = {
                messageId: messageId,
                chatId: chatId,
                threadId: threadId,
                roundNumber: roundNum,
                multiplier: multiplier,
                sentAt: now,
                expiresAt: expiresAt
            };
            if (existingIdx >= 0) {
                this.data.autoDeleteQueue[existingIdx] = entry;
            } else {
                this.data.autoDeleteQueue.push(entry);
            }
        }

        this.save();
    }

    removeQueuedAlert(messageId) {
        if (!messageId) return;
        this.data.autoDeleteQueue = this.data.autoDeleteQueue.filter(q => q.messageId !== messageId);
        this.data.diagnostics.totalMessagesDeleted = (this.data.diagnostics.totalMessagesDeleted || 0) + 1;
        this.save();
    }

    clearMultiplierAlert(roundNum, multiplier) {
        const key = `${roundNum}_${multiplier}`;
        if (this.data.sentMultiplierAlerts[key]) {
            this.data.sentMultiplierAlerts[key].deleted = true;
            this.data.sentMultiplierAlerts[key].deletedAt = Date.now();
            this.save();
        }
    }

    // Daily & Weekly Time-Window Helpers
    getDailyRecord(dateStr) {
        const key = dateStr || new Date().toISOString().slice(0, 10);
        if (!this.data.dailyLedger[key]) {
            this.data.dailyLedger[key] = {
                date: key,
                roundsPlayed: 0,
                multipliers: { "4x": 0, "8x": 0, "16x": 0, "32x": 0, "64x": 0, "128x": 0, "256x": 0 },
                blocksWon: 0,
                boostsUsed: 0,
                contributors: {},
                briefingSent: false
            };
            this.save();
        }
        return this.data.dailyLedger[key];
    }

    getWeeklyCycleKey(d = new Date()) {
        const date = new Date(d);
        const day = date.getUTCDay();
        const diff = (day >= 2 ? day - 2 : day + 5);
        date.setUTCDate(date.getUTCDate() - diff);
        return `cycle_${date.toISOString().slice(0, 10)}`;
    }

    getWeeklyRecord(d = new Date()) {
        const key = this.getWeeklyCycleKey(d);
        if (!this.data.weeklyLedger[key]) {
            this.data.weeklyLedger[key] = {
                cycleKey: key,
                startDate: key.replace('cycle_', ''),
                blocksWon: 0,
                rankProgression: [28],
                topContributors: {},
                lowestContributors: {},
                preCycleAuditSent: false,
                leaderboardSent: false
            };
            this.save();
        }
        return this.data.weeklyLedger[key];
    }


    getClanSize() {
        return Object.keys(this.data.roster || {}).length || 6;
    }

    getTotalClanPower() {
        let total = 0;
        for (const m of Object.values(this.data.roster || {})) {
            total += (m.power || 0);
        }
        if (total === 0) total = 6012.22;
        return `${total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TH/s`;
    }

    getWeeklyCycleEndDate(d = new Date()) {
        const date = new Date(d);
        const day = date.getUTCDay();
        const daysUntilTuesday = (2 - day + 7) % 7 || 7;
        date.setUTCDate(date.getUTCDate() + daysUntilTuesday);
        return date.toISOString().slice(0, 10);
    }

    getTopContributorsText(windowType = 'today', targetRecord = null) {
        const today = (windowType === 'today' && targetRecord) ? targetRecord : this.getDailyRecord();
        const week = (windowType === 'week' && targetRecord) ? targetRecord : this.getWeeklyRecord();
        const counts = windowType === 'today' ? (today.contributors || {}) : (week.topContributors || {});

        const sorted = Object.entries(counts)
            .map(([name, blocks]) => ({ name, blocks }))
            .sort((a, b) => b.blocks - a.blocks);

        if (sorted.length === 0) {
            const blocksWon = windowType === 'today' ? (today.blocksWon || 0) : (week.blocksWon || 0);
            if (blocksWon > 0) {
                return `🥇 <b>${this.data.config.clanName || 'Clan'} Squad</b> — <b>${blocksWon} block${blocksWon === 1 ? '' : 's'}</b>`;
            }
            return windowType === 'today' 
                ? `<i>No clan blocks won yet today — hunting in ${this.data.config.leagueName || "Dune XXVII"}! 🎯</i>`
                : "<i>No clan blocks won yet this cycle — let's strike gold! ⛏️</i>";
        }

        const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
        return sorted.slice(0, 5).map((p, idx) => {
            const icon = medals[idx] || "🔹";
            return `${icon} <b>${p.name}</b> — <b>${p.blocks} block${p.blocks === 1 ? '' : 's'}</b>`;
        }).join('\n');
    }

    getLowestContributorsText(targetWeek = null) {
        const week = targetWeek || this.getWeeklyRecord();
        const counts = week.topContributors || {};
        const roster = this.data.roster || {};

        const memberList = Object.values(roster).map(m => ({
            name: m.name,
            power: m.power || 0,
            blocks: counts[m.name] || 0
        })).sort((a, b) => a.blocks - b.blocks || a.power - b.power);

        if (memberList.length === 0) {
            return "<i>All roster members active this cycle.</i>";
        }

        return memberList.slice(0, 5).map((m, idx) => {
            return `${idx + 1}. <b>${m.name}</b> (${m.power.toFixed(2)} TH/s) — <b>${m.blocks} blocks won</b>`;
        }).join('\n');
    }

    renderTemplate(templateTextOrKey, extraContext = {}) {
        let tmpl = this.data.config.templates[templateTextOrKey] || templateTextOrKey || "";
        const now = new Date();
        const h = String(now.getUTCHours()).padStart(2, '0');
        const m = String(now.getUTCMinutes()).padStart(2, '0');
        const utcTime = `${h}:${m}`;
        const utcDate = now.toISOString().slice(0, 10);

        const refDate = extraContext.referenceDate || now;
        const daily = extraContext.dailyRecord || this.getDailyRecord(extraContext.utcDate || utcDate);
        const week = extraContext.weeklyRecord || this.getWeeklyRecord(refDate);

        const clanSize = String(this.getClanSize());
        const clanPower = this.getTotalClanPower();
        const clanRank = String(extraContext.clanRank || this.data.config.clanRank || 28);
        const clanName = this.data.config.clanName || "My Clan";

        const roundNum = extraContext.roundNumber || 975101;
        const nextRoundNum = extraContext.nextRoundNumber || (typeof roundNum === 'number' ? (roundNum + 1) : parseInt(String(roundNum).replace(/[^0-9]/g, ''), 10) + 1 || "Next");

        const context = {
            clanName: clanName,
            clanId: String(this.data.config.clanId || ""),
            telegramChatId: String(this.data.config.telegramChatId || "our Telegram"),
            openSeats: String(Math.max(0, 50 - parseInt(clanSize, 10))),
            clanRank: clanRank,
            clanSize: clanSize,
            clanPower: extraContext.clanPower || clanPower,
            utcTime: extraContext.utcTime || utcTime,
            utcDate: extraContext.utcDate || utcDate,
            blocksWonToday: String(daily.blocksWon || 0),
            blocksWonWeek: String(week.blocksWon || 0),
            blocksWonLastCycle: String(extraContext.blocksWonLastCycle ?? (this.getWeeklyRecord(new Date(refDate.getTime() - 7 * 86400000))?.blocksWon || 0)),
            topContributorsToday: this.getTopContributorsText('today', daily),
            topContributorsWeek: this.getTopContributorsText('week', week),
            lowestContributorsWeek: this.getLowestContributorsText(week),
            weekStartDate: week.startDate || utcDate,
            weekEndDate: extraContext.weekEndDate || this.getWeeklyCycleEndDate(refDate),
            leagueName: extraContext.leagueName || this.data.config.leagueName || "Dune XXVII",
            roundNumber: String(roundNum),
            nextRoundNumber: String(nextRoundNum),
            multiplier: String(extraContext.multiplier || 1),
            blockId: String(extraContext.blockId || "1890256"),
            winnerClanId: String(extraContext.winnerClanId || clanName),
            winnerMemberName: extraContext.winnerMemberName || (Object.values(this.data.roster || {})[0]?.name || "DCmining@WAGREBORN"),
            memberName: extraContext.memberName || (Object.values(this.data.roster || {})[0]?.name || "Caspr"),
            memberPower: extraContext.memberPower || (Object.values(this.data.roster || {})[0]?.power ? Object.values(this.data.roster)[0].power.toFixed(2) + " TH/s" : this.getTotalClanPower()),
            memberEfficiency: extraContext.memberEfficiency || "Optimized",
            memberId: extraContext.memberId || "miner",
            upgradeDetails: extraContext.upgradeDetails || "⚡ Hashrate upgraded!",
            miningUrl: "https://app.gomining.com/miner-wars/mining",
            expirationMinutes: String(this.data.config.expirationMinutes || 15),
            memberCount: clanSize,
            avgEfficiency: "27.85 W/TH",
            effectiveLeagueTH: "47,605",
            weeklyLeagueBtc: "0.1557",
            roundEstNetSats: "245",
            roundGrossSats: "7,783",
            mvpName: extraContext.winnerMemberName || (Object.values(this.data.roster || {})[0]?.name || "Caspr"),
            mvpWinsLabel: "1 personal win this week",
            memberEquityLines: "<blockquote expandable>📋 <b>Miner Equity Breakdown (1 miner)</b>\n<pre>#  Miner         Share  Est. Gross\n1  ExampleMiner 100.0%   7,783 sats</pre>\n<i>Estimated total rewards in the block before any GoMining fees or adjustments.</i></blockquote>",
            dailySatsPerTH: String(this.data.config.dailySatsPerTH || 46.83),
            memberSoloLines: "1. <b>ExampleMiner</b> (100 TH | 15 W/TH | Bronze II 23.3%): <b>~0.00001500 – 0.00002500 BTC/day (1,500 – 2,500 sats)</b>",
            totalSoloRange: "~0.00150000 – 0.00250000 BTC/day (150,000 – 250,000 sats)",
            ...extraContext
        };

        // Replace all {variable} tokens
        for (const [k, v] of Object.entries(context)) {
            tmpl = tmpl.replace(new RegExp('\\{' + k + '\\}', 'g'), String(v));
        }

        // Handle expiration minutes phrasing variations
        tmpl = tmpl.replace(/expires in \d+ minutes/gi, `expires in ${context.expirationMinutes} minutes`);

        // Normalize all literal escape sequences and line breaks
        tmpl = tmpl
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');

        // Cleanup any remaining unhandled {placeholder} tags
        tmpl = tmpl.replace(/\{[a-zA-Z0-9_]+\}/g, '');

        return tmpl;
    }

    recordCompletedBlock(blockData) {
        if (!blockData || !blockData.round) return;
        // Strict filter: never record unverified fallback or placeholder entries
        if (!blockData.winnerClan || blockData.winnerClan === 'Unknown Clan') return;

        this.data.blockHistory = this.data.blockHistory || [];
        const existing = this.data.blockHistory.find(b => b.round === blockData.round);
        if (existing) {
            let updated = false;
            if (blockData.winnerClan && existing.winnerClan !== blockData.winnerClan) {
                existing.winnerClan = blockData.winnerClan;
                updated = true;
            }
            if (blockData.winnerMvp && blockData.winnerMvp !== 'MVP Miner' && existing.winnerMvp !== blockData.winnerMvp) {
                existing.winnerMvp = blockData.winnerMvp;
                updated = true;
            }
            if (blockData.rewards && existing.rewards !== blockData.rewards) {
                existing.rewards = blockData.rewards;
                updated = true;
            }
            const isPlaceholderDur = (d) => !d || d === '00:05:00' || d === '00:08:15' || d === '—';
            if (blockData.duration && !isPlaceholderDur(blockData.duration) && existing.duration !== blockData.duration) {
                existing.duration = blockData.duration;
                updated = true;
            }
            if (blockData.winningPower && existing.winningPower !== blockData.winningPower) {
                existing.winningPower = blockData.winningPower;
                updated = true;
            }
            if (blockData.telegramAlert && typeof blockData.telegramAlert === 'object') {
                existing.telegramAlert = { ...(existing.telegramAlert || {}), ...blockData.telegramAlert };
                updated = true;
            }
            if (updated) this.save();
            return;
        }

        const record = {
            round: blockData.round,
            multiplier: parseInt(blockData.multiplier, 10) || 1,
            winnerClan: blockData.winnerClan,
            winnerMvp: blockData.winnerMvp || "Top Contributor",
            winningPower: blockData.winningPower || "Verified in Arena",
            winnerOddsPct: parseFloat(blockData.winnerOddsPct || 0) || 0,
            duration: blockData.duration || "—",
            rewards: blockData.rewards || (blockData.multiplier > 1 ? `${blockData.multiplier}x BTC & GMT Rewards` : "1x BTC & GMT Rewards"),
            isOurClan: !!blockData.isOurClan,
            ...(blockData.telegramAlert && typeof blockData.telegramAlert === 'object' ? { telegramAlert: blockData.telegramAlert } : {}),
            timestamp: new Date().toISOString()
        };

        if (!blockData.skipLedgerIncrement && record.isOurClan && record.winnerMvp && record.winnerMvp !== 'Top Contributor' && record.winnerMvp !== 'MVP Miner') {
            const today = this.getDailyRecord();
            const week = this.getWeeklyRecord();
            const multWeight = Math.max(1, parseInt(record.multiplier, 10) || 1);
            today.blocksWon += multWeight;
            week.blocksWon += multWeight;
            today.contributors = today.contributors || {};
            week.topContributors = week.topContributors || {};
            today.contributors[record.winnerMvp] = (today.contributors[record.winnerMvp] || 0) + multWeight;
            week.topContributors[record.winnerMvp] = (week.topContributors[record.winnerMvp] || 0) + multWeight;
        }

        this.data.blockHistory.unshift(record);
        const fourteenDaysAgo = Date.now() - (14 * 24 * 60 * 60 * 1000);
        if (this.data.blockHistory.length > 2500) {
            this.data.blockHistory = this.data.blockHistory
                .filter(b => !b.timestamp || new Date(b.timestamp).getTime() >= fourteenDaysAgo)
                .slice(0, 2500);
        }
        const parsedWinPps = /pps/i.test(String(blockData.winningPower || '')) ? parseFloat(String(blockData.winningPower).replace(/[^0-9.]/g, '')) : 0;
        const parsedWinOdds = parseFloat(blockData.winnerOddsPct || 0);
        if (parsedWinPps > 0 || parsedWinOdds > 0) {
            this.recordWinnerOutcome(record.round, record.multiplier, parsedWinPps, parsedWinOdds);
        }

        this.data.multiplierHistory = this.data.multiplierHistory || [];
        this.data.multiplierHistory.unshift({
            round: record.round,
            multiplier: record.multiplier,
            winnerClan: record.winnerClan,
            timestamp: record.timestamp
        });
        if (this.data.multiplierHistory.length > 200) {
            this.data.multiplierHistory.pop();
        }

        this.save();
    }




    recordTelegramMember(user, linkedMiner = null) {
        if (!user || !user.id || user.is_bot) return null;
        this.data.telegramMembers = this.data.telegramMembers || {};
        const key = String(user.id);
        const existing = this.data.telegramMembers[key] || {};
        const nextUsername = user.username || existing.username || '';
        const nextFirst = user.first_name || existing.firstName || '';
        const nextLast = user.last_name || existing.lastName || '';
        const nextLinked = linkedMiner !== null ? String(linkedMiner).trim() : (existing.linkedMiner || '');
        const changed = !this.data.telegramMembers[key]
            || existing.username !== nextUsername
            || existing.firstName !== nextFirst
            || existing.lastName !== nextLast
            || (linkedMiner !== null && existing.linkedMiner !== nextLinked);

        this.data.telegramMembers[key] = {
            id: key,
            username: nextUsername,
            firstName: nextFirst,
            lastName: nextLast,
            linkedMiner: nextLinked,
            lastSeenAt: new Date().toISOString()
        };
        if (changed) this.save();
        return this.data.telegramMembers[key];
    }


    formatTelegramMention(minerName, bold = true) {
        const raw = String(minerName || '').trim();
        if (!raw) return '';
        const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const safeName = esc(raw);
        const tgList = Object.values(this.data?.telegramMembers || {});
        const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const mNorm = norm(raw);
        const matchTg = tgList.find(t => {
            if (t.linkedMiner && t.linkedMiner.toLowerCase() === raw.toLowerCase()) return true;
            if (!mNorm) return false;
            if (t.username && norm(t.username) === mNorm) return true;
            if (t.firstName && norm(t.firstName) === mNorm) return true;
            return false;
        });
        const display = bold ? `<b>${safeName}</b>` : safeName;
        if (matchTg && matchTg.username) {
            return `${display} (@${esc(matchTg.username)})`;
        }
        if (matchTg && matchTg.id) {
            return `<a href="tg://user?id=${esc(matchTg.id)}">${display}</a>`;
        }
        return display;
    }

    getRosterTelegramOutliers() {
        const roster = Object.values(this.data?.roster || {}).sort((a, b) => (parseFloat(b.power) || 0) - (parseFloat(a.power) || 0));
        const tgList = Object.values(this.data?.telegramMembers || {});
        const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

        const matchedTgIds = new Set();
        const matched = [];
        const missingFromTelegram = [];

        for (const m of roster) {
            const mNorm = norm(m.name);
            const matchTg = tgList.find(t => {
                if (t.linkedMiner && t.linkedMiner.toLowerCase() === String(m.name || '').toLowerCase()) return true;
                if (!mNorm) return false;
                if (t.username && norm(t.username) === mNorm) return true;
                if (t.firstName && norm(t.firstName) === mNorm) return true;
                const full = `${t.firstName || ''} ${t.lastName || ''}`.trim();
                if (full && norm(full) === mNorm) return true;
                return false;
            });
            if (matchTg) {
                matchedTgIds.add(matchTg.id);
                matched.push({ miner: m.name, power: m.power, tg: matchTg });
            } else {
                missingFromTelegram.push({ miner: m.name, power: m.power });
            }
        }

        const notInRoster = tgList.filter(t => !matchedTgIds.has(t.id));
        return {
            matched,
            missingFromTelegram,
            notInRoster,
            totalRoster: roster.length,
            totalSeenTg: tgList.length
        };
    }

    getBaseLeagueTier(name) {
        return String(name || '')
            .trim()
            .toUpperCase()
            .replace(/\s+(?:[IVXLCDM]+|\d+)$/, '')
            .trim();
    }

    resetForNamedLeagueChange(newLeagueName, source = 'API') {
        const prevLeague = this.data?.config?.leagueName || '';
        const oldBase = this.getBaseLeagueTier(prevLeague);
        const newBase = this.getBaseLeagueTier(newLeagueName);
        if (!oldBase || !newBase || oldBase === newBase) {
            return { reset: false, oldBase, newBase };
        }
        const prevBuckets = Object.keys(this.data?.learnedPoolsByMult || {}).length;
        const prevMults = Array.isArray(this.data?.multiplierHistory) ? this.data.multiplierHistory.length : 0;

        this.data.learnedPoolsByMult = {};
        this.data.learnedDurationCutoffs = [180, 600, 1500];
        this.data.multiplierHistory = [];
        this.data.lastKnownLeagueTotalTH = null;
        this.data.leagueResetAt = new Date().toISOString();
        this.save();

        return {
            reset: true,
            oldBase,
            newBase,
            prevLeague,
            newLeague: String(newLeagueName || '').trim(),
            source,
            prevBuckets,
            prevMults
        };
    }

    getUtcHourHeatmap() {
        const byMult = this.data?.learnedPoolsByMult || {};
        // Anchor to current weekly cycle (Tue 00:00 UTC) or more recent named-league reset
        const cycleStartIso = typeof this.getCurrentWeeklyCycleStartIso === 'function' ? this.getCurrentWeeklyCycleStartIso() : null;
        const cycleStartMs = cycleStartIso ? new Date(cycleStartIso).getTime() : (Date.now() - 7 * 24 * 60 * 60 * 1000);
        const leagueResetMs = this.data?.leagueResetAt ? new Date(this.data.leagueResetAt).getTime() : 0;
        const cutoffMs = Math.max(isNaN(cycleStartMs) ? 0 : cycleStartMs, isNaN(leagueResetMs) ? 0 : leagueResetMs);

        const medianOf = (arr) => {
            if (!arr || arr.length === 0) return 0;
            const s = [...arr].sort((a, b) => a - b);
            const mid = Math.floor(s.length / 2);
            return s.length % 2 !== 0 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
        };
        const quantileOf = (arr, q) => {
            if (!arr || arr.length === 0) return 0;
            const s = [...arr].sort((a, b) => a - b);
            const idx = Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * q)));
            return s[idx];
        };
        const fmtPps = (v) => {
            if (!v || v <= 0) return '0';
            if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
            if (v >= 1000) return `${Math.round(v / 1000)}K`;
            return `${Math.round(v)}`;
        };

        // 1. Collect cycle-scoped samples per multiplier
        const samplesByMult = {};
        for (const [mKey, bucket] of Object.entries(byMult)) {
            if (!bucket || !Array.isArray(bucket.samples)) continue;
            const list = [];
            for (const s of bucket.samples) {
                if (!s || !s.poolPps || s.poolPps <= 0 || !s.at) continue;
                const ts = new Date(s.at).getTime();
                if (isNaN(ts) || ts < cutoffMs) continue;
                list.push({ poolPps: s.poolPps, hour: new Date(ts).getUTCHours(), won: !!s.won });
            }
            if (list.length > 0) samplesByMult[String(mKey)] = list;
        }

        const ones = samplesByMult['1'] || [];
        const currentHour = new Date().getUTCHours();

        // Need >= 10 1x samples in the current cycle to establish a reliable 1x baseline
        if (ones.length < 10) {
            return {
                hours: Array.from({ length: 24 }, (_, h) => ({ hour: h, avgPoolPps: 0, count: 0, tier: 'empty' })),
                currentHour,
                bestLabel: 'Collecting...',
                peakLabel: 'Collecting...',
                quietLabel: 'Learning 1x base',
                midLabel: 'Scaling',
                whaleLabel: 'Scaling',
                totalSamples: ones.length
            };
        }

        const base1x = medianOf(ones.map(s => s.poolPps));

        // 2. Compute per-multiplier scaling factor vs. 1x (require >= 5 samples per mult)
        const scaleByMult = { '1': 1.0 };
        for (const [mKey, list] of Object.entries(samplesByMult)) {
            if (mKey === '1' || list.length < 5) continue;
            const mMed = medianOf(list.map(s => s.poolPps));
            if (mMed > 0 && base1x > 0) {
                scaleByMult[mKey] = Math.max(1.0, mMed / base1x);
            }
        }

        // 3. Normalize qualifying rounds into 1x-equivalent activity and bucket by UTC hour
        const hourBuckets = Array.from({ length: 24 }, (_, h) => ({ hour: h, vals: [], wins: 0 }));
        const allNormVals = [];
        for (const [mKey, list] of Object.entries(samplesByMult)) {
            const scale = scaleByMult[mKey];
            if (!scale) continue; // skip uncalibrated high-mults (<5 samples)
            for (const s of list) {
                const normPps = s.poolPps / scale;
                hourBuckets[s.hour].vals.push(normPps);
                if (s.won) hourBuckets[s.hour].wins += 1;
                allNormVals.push(normPps);
            }
        }

        // 4. Dynamic percentile thresholds across actual populated hourly medians (so Quiet/Mid/Whale always separate real hours)
        const rawHours = hourBuckets.map(b => {
            if (b.vals.length < 3) return { hour: b.hour, avgPoolPps: 0, count: b.vals.length, tier: 'empty' };
            return { hour: b.hour, avgPoolPps: Math.round(medianOf(b.vals)), count: b.vals.length, tier: 'mid' };
        });
        const populatedVals = rawHours.filter(h => h.count >= 3 && h.avgPoolPps > 0).map(h => h.avgPoolPps);
        let quietMax, whaleMin;
        if (populatedVals.length >= 6) {
            quietMax = Math.round(quantileOf(populatedVals, 0.33));
            whaleMin = Math.round(quantileOf(populatedVals, 0.75));
        } else {
            quietMax = Math.round(quantileOf(allNormVals, 0.30));
            whaleMin = Math.round(quantileOf(allNormVals, 0.75));
        }
        // Guarantee non-collapsed separation if all hours are nearly identical
        if (whaleMin <= quietMax) {
            quietMax = Math.round(base1x * 0.96);
            whaleMin = Math.round(base1x * 1.08);
        }

        const hours = rawHours.map(h => {
            if (h.tier === 'empty') return h;
            const tier = h.avgPoolPps <= quietMax ? 'quiet' : (h.avgPoolPps <= whaleMin ? 'mid' : 'whale');
            return { ...h, tier };
        });

        const populated = hours.filter(h => h.tier !== 'empty');
        let bestHour = null;
        let peakHour = null;
        if (populated.length > 0) {
            bestHour = populated.reduce((a, b) => (b.avgPoolPps < a.avgPoolPps ? b : a));
            peakHour = populated.reduce((a, b) => (b.avgPoolPps > a.avgPoolPps ? b : a));
        }
        const fmtH = (h) => `${String(h).padStart(2, '0')}:00`;
        return {
            hours,
            currentHour,
            base1x: Math.round(base1x),
            quietMax,
            whaleMin,
            quietLabel: `<${fmtPps(quietMax)}`,
            midLabel: `${fmtPps(quietMax)}–${fmtPps(whaleMin)}`,
            whaleLabel: `>${fmtPps(whaleMin)}`,
            bestLabel: bestHour ? `${fmtH(bestHour.hour)} UTC` : 'Collecting...',
            peakLabel: peakHour ? `${fmtH(peakHour.hour)} UTC` : 'Collecting...',
            totalSamples: allNormVals.length
        };
    }

    getBoostedVsConserveRoi() {
        const byMult = this.data?.learnedPoolsByMult || {};
        const groups = [
            { label: '1x', keys: ['1'] },
            { label: '2x', keys: ['2'] },
            { label: '4x', keys: ['4'] },
            { label: '8x+', keys: ['8', '16', '32', '64', '128', '256'] }
        ];
        const rows = groups.map(g => {
            let bWins = 0, bTotal = 0, cWins = 0, cTotal = 0;
            for (const k of g.keys) {
                const bucket = byMult[k];
                if (!bucket || !Array.isArray(bucket.samples)) continue;
                for (const s of bucket.samples) {
                    if (!s) continue;
                    if (s.wasBoosted) {
                        bTotal += 1;
                        if (s.won) bWins += 1;
                    } else {
                        cTotal += 1;
                        if (s.won) cWins += 1;
                    }
                }
            }
            const bPct = bTotal > 0 ? ((bWins / bTotal) * 100).toFixed(1) : null;
            const cPct = cTotal > 0 ? ((cWins / cTotal) * 100).toFixed(1) : null;
            let verdict = 'Collecting';
            if (bTotal >= 2 && cTotal >= 2) {
                verdict = Number(bPct) > Number(cPct) + 2 ? '+EV Boost' : 'Conserve';
            } else if (g.label === '1x') {
                verdict = 'Conserve';
            } else if (g.label === '8x+') {
                verdict = 'Full Strike';
            }
            return {
                multLabel: g.label,
                boosted: { wins: bWins, total: bTotal, pct: bPct },
                conserve: { wins: cWins, total: cTotal, pct: cPct },
                verdict
            };
        });
        return { rows };
    }

    getEmpiricalLeagueTotalTH() {
        const bh = Array.isArray(this.data?.blockHistory) ? this.data.blockHistory : [];
        const sevenDaysAgoMs = Date.now() - (7 * 24 * 60 * 60 * 1000);
        const leagueResetMs = this.data?.leagueResetAt ? new Date(this.data.leagueResetAt).getTime() : 0;
        const empCutoffMs = Math.max(sevenDaysAgoMs, isNaN(leagueResetMs) ? 0 : leagueResetMs);
        const clanMaxTH = new Map();
        const impliedSamples = [];

        for (const b of bh) {
            if (!b) continue;
            const ts = b.timestamp ? new Date(b.timestamp).getTime() : 0;
            if (ts && ts < empCutoffMs) continue;

            const pStr = String(b.winningPower || '');
            let th = 0;
            if (/th/i.test(pStr) || /^[\d,]+(?:\.\d+)?$/.test(pStr.trim())) {
                th = parseFloat(pStr.replace(/[^0-9.]/g, '')) || 0;
            }
            const cName = String(b.winnerClan || '').trim().toUpperCase();
            if (th > 0 && cName && cName !== 'UNKNOWN CLAN' && cName !== 'COMPETING CLAN' && cName !== 'LEAGUE WINNER') {
                clanMaxTH.set(cName, Math.max(clanMaxTH.get(cName) || 0, th));
            }
            const odds = parseFloat(b.winnerOddsPct || 0) || 0;
            if (th > 0 && odds >= 0.25 && odds <= 50) {
                const implied = th / (odds / 100);
                if (implied >= th * 2 && implied <= 5000000) {
                    impliedSamples.push({ mult: parseInt(b.multiplier, 10) || 1, implied });
                }
            }
        }

        let summedWinningClansTH = 0;
        for (const v of clanMaxTH.values()) summedWinningClansTH += v;

        // Prefer 1x/2x implied league TH samples (less distorted by heavy high-multiplier spell wars)
        const lowMult = impliedSamples.filter(s => s.mult <= 2).map(s => s.implied);
        const poolArr = (lowMult.length >= 2 ? lowMult : impliedSamples.map(s => s.implied)).sort((a, b) => a - b);
        const medianImpliedTH = poolArr.length > 0 ? poolArr[Math.floor((poolArr.length - 1) * 0.5)] : 0;

        if (summedWinningClansTH <= 0 && medianImpliedTH <= 0) return null;
        return {
            estimatedTH: Math.round(Math.max(summedWinningClansTH, medianImpliedTH)),
            summedWinningClansTH: Math.round(summedWinningClansTH),
            medianImpliedTH: Math.round(medianImpliedTH),
            uniqueClans: clanMaxTH.size,
            sampleCount: poolArr.length
        };
    }

    getActiveDurationCutoffs() {
        const raw = this.data?.learnedDurationCutoffs;
        if (Array.isArray(raw) && raw.length >= 3 && raw.length <= 4) {
            return raw.map(n => Math.max(60, parseInt(n, 10) || 60)).sort((a, b) => a - b);
        }
        return [180, 600, 1500];
    }

    getDurationBucket(seconds = 0) {
        const s = Math.max(0, parseInt(seconds, 10) || 0);
        if (s <= 0) return null;
        const cutoffs = this.getActiveDurationCutoffs();
        for (let i = 0; i < cutoffs.length; i++) {
            if (s < cutoffs[i]) return `b${i}`;
        }
        return `b${cutoffs.length}`;
    }

    getDurationBucketLabel(bucketKey) {
        if (!bucketKey || !/^b\d+$/.test(String(bucketKey))) return '';
        const idx = parseInt(String(bucketKey).slice(1), 10);
        const cutoffs = this.getActiveDurationCutoffs();
        const fmtMin = (sec) => `${Math.max(1, Math.round(sec / 60))}m`;
        if (idx === 0) return `0–${fmtMin(cutoffs[0])}`;
        if (idx >= cutoffs.length) return `${fmtMin(cutoffs[cutoffs.length - 1])}+`;
        return `${Math.max(1, Math.round(cutoffs[idx - 1] / 60))}–${fmtMin(cutoffs[idx])}`;
    }

    recalibrateDurationBuckets() {
        const byMult = this.data?.learnedPoolsByMult || {};
        const durs = [];
        for (const bucket of Object.values(byMult)) {
            if (!bucket) continue;
            for (const s of (bucket.samples || [])) {
                if (s && s.durationSec > 0) durs.push(s.durationSec);
            }
            for (const w of (bucket.winnerSamples || [])) {
                if (w && w.durationSec > 0) durs.push(w.durationSec);
            }
        }
        if (durs.length < 16) return null;
        durs.sort((a, b) => a - b);
        const numBuckets = durs.length >= 25 ? 5 : 4;
        const nextCutoffs = [];
        for (let i = 1; i < numBuckets; i++) {
            const qIdx = Math.min(durs.length - 1, Math.floor((durs.length - 1) * (i / numBuckets)));
            let minSec = Math.max(60, Math.round(durs[qIdx] / 60) * 60);
            if (nextCutoffs.length > 0 && minSec <= nextCutoffs[nextCutoffs.length - 1]) {
                minSec = nextCutoffs[nextCutoffs.length - 1] + 60;
            }
            nextCutoffs.push(minSec);
        }
        const prev = this.getActiveDurationCutoffs();
        if (JSON.stringify(prev) !== JSON.stringify(nextCutoffs)) {
            const prevLabels = prev.map((_, i) => this.getDurationBucketLabel(`b${i}`)).concat([this.getDurationBucketLabel(`b${prev.length}`)]);
            this.data.learnedDurationCutoffs = nextCutoffs;
            const newLabels = nextCutoffs.map((_, i) => this.getDurationBucketLabel(`b${i}`)).concat([this.getDurationBucketLabel(`b${nextCutoffs.length}`)]);
            this.save();
            return { prevLabels, newLabels, sampleCount: durs.length };
        }
        return null;
    }


    getAdaptiveMultiplierSampleCap(multiplier = 1) {
        const mKey = String(Math.max(1, parseInt(multiplier, 10) || 1));
        const sevenDaysAgoMs = Date.now() - (7 * 24 * 60 * 60 * 1000);
        let count7d = 0;

        // Primary signal: observed rounds for this multiplier in the last 7 days from blockHistory
        const bh = Array.isArray(this.data?.blockHistory) ? this.data.blockHistory : [];
        for (const b of bh) {
            if (!b) continue;
            const bm = String(Math.max(1, parseInt(b.multiplier, 10) || 1));
            if (bm !== mKey) continue;
            const ts = b.timestamp ? new Date(b.timestamp).getTime() : 0;
            if (!ts || ts >= sevenDaysAgoMs) count7d += 1;
        }

        // Secondary signal: samples already recorded in learnedPoolsByMult over the last 7 days
        const bucket = this.data?.learnedPoolsByMult?.[mKey];
        let sample7d = 0;
        if (bucket && Array.isArray(bucket.samples)) {
            for (const s of bucket.samples) {
                const ts = s && s.at ? new Date(s.at).getTime() : 0;
                if (!ts || ts >= sevenDaysAgoMs) sample7d += 1;
            }
        }

        const observedWeekly = Math.max(count7d, sample7d);
        // Scale to ~1.2x weekly volume (full Tuesday-Tuesday cycle + buffer), clamped [125, 750]
        // Rare multipliers (e.g., 8x/16x/32x+) hold at the 125-round floor; common ones (1x/2x) scale up automatically.
        return Math.max(125, Math.min(750, Math.round(observedWeekly * 1.2)));
    }

    pruneByDurationAndCap(arr, maxCap) {
        if (!Array.isArray(arr) || arr.length <= maxCap) return arr || [];
        // Keep a minimum floor of 25 samples per duration bucket so rare long rounds are never evicted by fast 1x rounds
        const minPerBucket = 25;
        const counts = {};
        for (const item of arr) {
            const bk = (item && item.timeBucket) ? item.timeBucket : 'unknown';
            counts[bk] = (counts[bk] || 0) + 1;
        }
        const total = arr.length;
        const targets = {};
        for (const [bk, cnt] of Object.entries(counts)) {
            targets[bk] = Math.max(minPerBucket, Math.round((cnt / total) * maxCap));
        }
        const working = [...arr];
        while (working.length > maxCap) {
            // Find the bucket most over its proportional target and evict its oldest entry (from the tail)
            let worstBk = null;
            let worstExcess = -Infinity;
            for (const [bk, cnt] of Object.entries(counts)) {
                const excess = cnt - (targets[bk] || minPerBucket);
                if (cnt > 1 && excess > worstExcess) {
                    worstExcess = excess;
                    worstBk = bk;
                }
            }
            if (!worstBk) {
                working.pop();
                continue;
            }
            let removed = false;
            for (let i = working.length - 1; i >= 0; i--) {
                const bk = (working[i] && working[i].timeBucket) ? working[i].timeBucket : 'unknown';
                if (bk === worstBk) {
                    working.splice(i, 1);
                    counts[worstBk] -= 1;
                    removed = true;
                    break;
                }
            }
            if (!removed) working.pop();
        }
        return working;
    }

    recordLearnedRoundPool(roundNum, multiplier, peakPoolPps, ourPps = 0, won = false, durationSec = 0, wasBoosted = false) {
        const dur = Math.max(0, parseInt(durationSec, 10) || 0);
        if (!peakPoolPps || peakPoolPps < 100000 || dur <= 0) return;
        const mKey = String(parseInt(multiplier, 10) || 1);
        this.data.learnedPoolsByMult = this.data.learnedPoolsByMult || {};
        if (!this.data.learnedPoolsByMult[mKey]) {
            this.data.learnedPoolsByMult[mKey] = { samples: [], avgPoolPps: 0, wins: 0, losses: 0, winnerSamples: [] };
        }
        const bucket = this.data.learnedPoolsByMult[mKey];
        if (roundNum && bucket.samples.some(s => s.round === roundNum)) return;
        bucket.samples.unshift({
            round: roundNum || 0,
            poolPps: Math.round(peakPoolPps),
            ourPps: Math.round(ourPps || 0),
            durationSec: dur,
            timeBucket: this.getDurationBucket(dur),
            won: !!won,
            wasBoosted: !!wasBoosted,
            at: new Date().toISOString()
        });
        const adaptiveCap = this.getAdaptiveMultiplierSampleCap(mKey);
        bucket.samples = this.pruneByDurationAndCap(bucket.samples, adaptiveCap);
        if (won) bucket.wins = (bucket.wins || 0) + 1;
        else bucket.losses = (bucket.losses || 0) + 1;
        const sorted = bucket.samples.map(s => s.poolPps || 0).filter(v => v > 0).sort((a, b) => a - b);
        const p75Idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.75));
        bucket.avgPoolPps = sorted.length > 0 ? Math.round(sorted[p75Idx]) : 0;
        this.recalibrateDurationBuckets();
        this.save();
    }

    recordWinnerOutcome(roundNum, multiplier, winnerPps = 0, winnerOddsPct = 0, durationSec = 0) {
        const dur = Math.max(0, parseInt(durationSec, 10) || 0);
        if ((!winnerPps && !winnerOddsPct) || dur <= 0) return;
        const mKey = String(parseInt(multiplier, 10) || 1);
        this.data.learnedPoolsByMult = this.data.learnedPoolsByMult || {};
        if (!this.data.learnedPoolsByMult[mKey]) {
            this.data.learnedPoolsByMult[mKey] = { samples: [], avgPoolPps: 0, wins: 0, losses: 0, winnerSamples: [] };
        }
        const bucket = this.data.learnedPoolsByMult[mKey];
        bucket.winnerSamples = bucket.winnerSamples || [];
        if (roundNum && bucket.winnerSamples.some(w => w.round === roundNum)) return;
        bucket.winnerSamples.unshift({
            round: roundNum || 0,
            winnerPps: Math.round(winnerPps || 0),
            winnerOddsPct: winnerOddsPct ? parseFloat(Number(winnerOddsPct).toFixed(2)) : 0,
            durationSec: dur,
            timeBucket: this.getDurationBucket(dur),
            at: new Date().toISOString()
        });
        const adaptiveCap = this.getAdaptiveMultiplierSampleCap(mKey);
        bucket.winnerSamples = this.pruneByDurationAndCap(bucket.winnerSamples, adaptiveCap);
        this.recalibrateDurationBuckets();
        this.save();
    }

    recordLearnedRoundPace(roundNum, multiplier, peakPacePerMin = 0, avgPacePerMin = 0) {
        const peak = Math.max(0, Math.round(Number(peakPacePerMin) || 0));
        const avg = Math.max(0, Math.round(Number(avgPacePerMin) || 0));
        if (peak <= 0 && avg <= 0) return;
        const mKey = String(parseInt(multiplier, 10) || 1);
        this.data.learnedPoolsByMult = this.data.learnedPoolsByMult || {};
        if (!this.data.learnedPoolsByMult[mKey]) {
            this.data.learnedPoolsByMult[mKey] = { samples: [], avgPoolPps: 0, wins: 0, losses: 0, winnerSamples: [], paceSamples: [] };
        }
        const bucket = this.data.learnedPoolsByMult[mKey];
        bucket.paceSamples = bucket.paceSamples || [];
        if (roundNum && bucket.paceSamples.some(p => p.round === roundNum)) return;
        bucket.paceSamples.unshift({
            round: roundNum || 0,
            peakPacePerMin: peak,
            avgPacePerMin: avg,
            at: new Date().toISOString()
        });
        const adaptiveCap = this.getAdaptiveMultiplierSampleCap(mKey);
        if (bucket.paceSamples.length > adaptiveCap) {
            bucket.paceSamples = bucket.paceSamples.slice(0, adaptiveCap);
        }
        this.save();
        return { ok: true, count: bucket.paceSamples.length, cap: adaptiveCap, peak, avg };
    }

    getLearnedPaceThresholds(multiplier = 1) {
        const m = Math.max(1, parseInt(multiplier, 10) || 1);
        const mKey = String(m);
        const bucket = this.data?.learnedPoolsByMult?.[mKey];
        const samples = (bucket && Array.isArray(bucket.paceSamples)) ? bucket.paceSamples.filter(p => p && p.peakPacePerMin > 0) : [];

        // Cold-start thresholds scaled by multiplier & single-1M-boost floor
        const coldPush = Math.max(2000000, m * 500000);
        const coldWhale = Math.max(6000000, m * 2000000);

        if (samples.length < 10) {
            return {
                pushThresh: coldPush,
                whaleThresh: coldWhale,
                isLearned: false,
                sampleCount: samples.length
            };
        }

        const peaks = samples.map(s => s.peakPacePerMin).sort((a, b) => a - b);
        const q = (arr, pct) => arr[Math.min(arr.length - 1, Math.floor((arr.length - 1) * pct))];
        const p55 = q(peaks, 0.55);
        const p85 = q(peaks, 0.85);

        const pushThresh = Math.max(2000000, p55);
        const whaleThresh = Math.max(pushThresh * 2, 5000000, p85);
        return {
            pushThresh,
            whaleThresh,
            isLearned: true,
            sampleCount: samples.length
        };
    }

    getLearnedPoolStats(multiplier = 1, elapsedSec = 0) {
        const m = parseInt(multiplier, 10) || 1;
        const mKey = String(m);
        const byMult = this.data.learnedPoolsByMult || {};
        const bucket = byMult[mKey];
        const targetTimeBucket = this.getDurationBucket(elapsedSec);

        const allWSamples = (bucket && Array.isArray(bucket.winnerSamples)) ? bucket.winnerSamples.filter(w => w && Number(w.durationSec) > 0) : [];
        const timeWSamples = targetTimeBucket
            ? allWSamples.filter(w => (this.getDurationBucket(w.durationSec) || w.timeBucket) === targetTimeBucket)
            : [];
        const useTimeWinner = timeWSamples.length >= 3;
        const wSamples = useTimeWinner ? timeWSamples : allWSamples;

        const oddsArr = wSamples.map(w => w.winnerOddsPct).filter(v => v > 0 && v <= 100).sort((a, b) => a - b);
        const ppsArr = wSamples.map(w => w.winnerPps).filter(v => v > 0).sort((a, b) => a - b);
        const q = (arr, pct) => arr.length ? arr[Math.min(arr.length - 1, Math.floor((arr.length - 1) * pct))] : 0;
        const avgOdds = oddsArr.length ? parseFloat((oddsArr.reduce((a, b) => a + b, 0) / oddsArr.length).toFixed(1)) : 0;
        const winnerStats = {
            winnerSampleCount: wSamples.length,
            p25WinnerOddsPct: q(oddsArr, 0.25),
            medianWinnerOddsPct: q(oddsArr, 0.50),
            avgWinnerOddsPct: avgOdds,
            p75WinnerOddsPct: q(oddsArr, 0.75),
            medianWinnerPps: q(ppsArr, 0.50)
        };

        const allSamples = (bucket && Array.isArray(bucket.samples)) ? bucket.samples.filter(s => s && Number(s.durationSec) > 0) : [];
        const timeSamples = targetTimeBucket
            ? allSamples.filter(s => (this.getDurationBucket(s.durationSec) || s.timeBucket) === targetTimeBucket)
            : [];
        const useTimePool = timeSamples.length >= 3;
        const activeSamples = useTimePool ? timeSamples : allSamples;

        if (activeSamples.length > 0) {
            const sortedPool = activeSamples.map(s => s.poolPps || 0).filter(v => v > 0).sort((a, b) => a - b);
            const p75Idx = Math.min(sortedPool.length - 1, Math.floor((sortedPool.length - 1) * 0.75));
            const calcPoolPps = sortedPool.length > 0 ? Math.round(sortedPool[p75Idx]) : (bucket.avgPoolPps || 0);
            if (calcPoolPps > 0) {
                return {
                    poolPps: calcPoolPps,
                    samples: activeSamples.length,
                    wins: bucket.wins || 0,
                    losses: bucket.losses || 0,
                    isEmpirical: true,
                    isTimeStratified: useTimePool,
                    timeBucket: (useTimePool || useTimeWinner) ? targetTimeBucket : null,
                    timeBucketLabel: (useTimePool || useTimeWinner) ? this.getDurationBucketLabel(targetTimeBucket) : '',
                    ...winnerStats
                };
            }
        }
        const base1x = (byMult['1'] && byMult['1'].avgPoolPps > 0) ? byMult['1'].avgPoolPps : 18750000;
        const coldScale = m <= 1 ? 1 : (m === 2 ? 1.35 : (m === 4 ? 2.2 : (m === 8 ? 4.0 : (m === 16 ? 7.5 : Math.min(18, m * 0.5)))));
        return {
            poolPps: Math.round(base1x * coldScale),
            samples: 0,
            wins: 0,
            losses: 0,
            isEmpirical: false,
            isTimeStratified: false,
            timeBucket: useTimeWinner ? targetTimeBucket : null,
            timeBucketLabel: useTimeWinner ? this.getDurationBucketLabel(targetTimeBucket) : '',
            ...winnerStats
        };
    }

    getCurrentWeeklyCycleStartIso() {
        const now = new Date();
        const day = now.getUTCDay();
        const diffToTue = (day - 2 + 7) % 7;
        const tue = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - diffToTue, 0, 0, 0, 0));
        return tue.toISOString();
    }

    getWeeklyCycleRivalStats(excludeClanName = '') {
        const history = Array.isArray(this.data?.blockHistory) ? this.data.blockHistory : [];
        const rawCycleStartMs = new Date(this.getCurrentWeeklyCycleStartIso()).getTime();
        const leagueResetMs = this.data?.leagueResetAt ? new Date(this.data.leagueResetAt).getTime() : 0;
        const cycleStartMs = Math.max(rawCycleStartMs, isNaN(leagueResetMs) ? 0 : leagueResetMs);
        const twoHoursAgoMs = Date.now() - (2 * 60 * 60 * 1000);
        const normExclude = String(excludeClanName || '').trim().toLowerCase();

        const weeklyCounts = new Map();
        const hot2hCounts = new Map();
        let totalWeeklyRivalBlocks = 0;
        let total2hBlocks = 0;

        for (const b of history) {
            if (!b || b.isOurClan) continue;
            const wc = String(b.winnerClan || '').trim();
            if (!wc || wc === 'Unknown Clan' || wc === 'League Winner') continue;
            if (normExclude && wc.toLowerCase() === normExclude) continue;
            const ts = b.timestamp ? new Date(b.timestamp).getTime() : 0;
            if (ts > 0 && ts < cycleStartMs) continue;

            weeklyCounts.set(wc, (weeklyCounts.get(wc) || 0) + 1);
            totalWeeklyRivalBlocks += 1;

            if (ts >= twoHoursAgoMs) {
                hot2hCounts.set(wc, (hot2hCounts.get(wc) || 0) + 1);
                total2hBlocks += 1;
            }
        }

        const toSorted = (map) => Array.from(map.entries())
            .map(([name, wins]) => ({ name, wins }))
            .sort((a, b) => b.wins - a.wins);

        return {
            cycleStartIso: new Date(cycleStartMs).toISOString(),
            totalWeeklyRivalBlocks,
            total2hBlocks,
            weeklyLeaders: toSorted(weeklyCounts),
            hot2h: toSorted(hot2hCounts)
        };
    }

    getWinRateCalibration() {
        const byMult = this.data?.learnedPoolsByMult || {};
        const buckets = {
            low: { label: '0–2% odds', wins: 0, total: 0, winRatePct: '0.0' },
            sweet: { label: '2–5% odds', wins: 0, total: 0, winRatePct: '0.0' },
            strong: { label: '5–10% odds', wins: 0, total: 0, winRatePct: '0.0' },
            high: { label: '10%+ odds', wins: 0, total: 0, winRatePct: '0.0' }
        };
        let totalSamples = 0;
        for (const mBucket of Object.values(byMult)) {
            if (!mBucket || !Array.isArray(mBucket.samples)) continue;
            for (const s of mBucket.samples) {
                if (!s || !s.ourPps || !s.poolPps || s.poolPps <= 0) continue;
                const pct = (s.ourPps / s.poolPps) * 100;
                const key = pct < 2 ? 'low' : (pct < 5 ? 'sweet' : (pct < 10 ? 'strong' : 'high'));
                buckets[key].total += 1;
                if (s.won) buckets[key].wins += 1;
                totalSamples += 1;
            }
        }
        for (const b of Object.values(buckets)) {
            b.winRatePct = b.total > 0 ? ((b.wins / b.total) * 100).toFixed(1) : '0.0';
        }
        return { totalSamples, buckets };
    }

    getRoundDurationStats() {
        const byMult = this.data?.learnedPoolsByMult || {};
        const durs = [];
        for (const mBucket of Object.values(byMult)) {
            if (!mBucket) continue;
            for (const s of (mBucket.samples || [])) {
                if (s && s.durationSec > 0) durs.push(s.durationSec);
            }
        }
        if (durs.length === 0) {
            for (const mBucket of Object.values(byMult)) {
                if (!mBucket) continue;
                for (const w of (mBucket.winnerSamples || [])) {
                    if (w && w.durationSec > 0) durs.push(w.durationSec);
                }
            }
        }
        if (durs.length === 0) return { count: 0, medianSec: 0, p75Sec: 0, medianStr: '—', p75Str: '—' };
        durs.sort((a, b) => a - b);
        const q = (pct) => durs[Math.min(durs.length - 1, Math.floor((durs.length - 1) * pct))];
        const fmt = (sec) => {
            const m = Math.floor(sec / 60);
            const s = Math.floor(sec % 60);
            return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        };
        const medianSec = q(0.5);
        const p75Sec = q(0.75);
        return { count: durs.length, medianSec, p75Sec, medianStr: fmt(medianSec), p75Str: fmt(p75Sec) };
    }

    getLearnedLeaguePool(multiplier = 1) {
        return this.getLearnedPoolStats(multiplier).poolPps;
    }

    recordClanBoosts(roundNum, count = 1) {
        const today = this.getDailyRecord();
        const week = this.getWeeklyRecord();
        const n = Math.max(1, parseInt(count, 10) || 1);
        today.boostsUsed = (today.boostsUsed || 0) + n;
        week.boostsUsed = (week.boostsUsed || 0) + n;
        if (roundNum && this.data.currentRoundBoostsRound !== roundNum) {
            this.data.currentRoundBoostsRound = roundNum;
            this.data.currentRoundBoosts = 0;
        }
        this.data.currentRoundBoosts = (this.data.currentRoundBoosts || 0) + n;
        this.save();
    }

    recordRoundActivity(roundNum, multiplier, winnerClanId) {
        const today = this.getDailyRecord();
        const week = this.getWeeklyRecord();

        today.roundsPlayed++;
        if (multiplier >= 4) {
            const mKey = `${multiplier}x`;
            today.multipliers[mKey] = (today.multipliers[mKey] || 0) + 1;
            this.data.multiplierHistory.unshift({
                round: roundNum,
                multiplier: multiplier,
                timestamp: new Date().toISOString()
            });
            if (this.data.multiplierHistory.length > 200) {
                this.data.multiplierHistory.pop();
            }
        }

        if (winnerClanId === this.data.config.clanId) {
            const actWeight = Math.max(1, parseInt(multiplier, 10) || 1);
            today.blocksWon += actWeight;
            week.blocksWon += actWeight;
        }

        this.save();
    }

    recordMemberUpgrade(member, oldPower, newPower, oldEff, newEff) {
        const diff = parseFloat((newPower - oldPower).toFixed(2));
        this.data.upgradeHistory.unshift({
            timestamp: new Date().toISOString(),
            member: member,
            oldPower: oldPower,
            newPower: newPower,
            diff: diff,
            oldEff: oldEff,
            newEff: newEff,
            notified: true
        });

        const normKey = member.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (this.data.roster[normKey]) {
            this.data.roster[normKey].power = newPower;
            if (newEff) this.data.roster[normKey].efficiency = newEff;
        }

        this.save();
    }


    // ==========================================
    // TWO-TIER CLAN RAFFLE SYSTEM
    // ==========================================
    getRaffles() {
        this.data.raffles = this.data.raffles || { active: [], scheduled: [], history: [] };
        this.data.raffles.active = this.data.raffles.active || [];
        this.data.raffles.scheduled = this.data.raffles.scheduled || [];
        this.data.raffles.history = this.data.raffles.history || [];
        return this.data.raffles;
    }

    formatRafflePrize(opts) {
        if (opts.prizeType === 'miner') {
            const th = String(opts.prizeMinerTH || '1').trim();
            const eff = String(opts.prizeMinerEff || '20').trim();
            return `⛏️ ${th} TH Miner (${eff} W/TH)`;
        }
        const gmt = String(opts.prizeGmtAmount || '100').trim();
        return `🪙 ${gmt} GMT`;
    }

    computeRaffleEndIso(cadence, baseDate = new Date()) {
        const ref = new Date(baseDate);
        if (cadence === 'monthly') {
            const end = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 1, 0, 0, 0));
            return end.toISOString();
        }
        const day = ref.getUTCDay();
        let daysUntilTue = (2 - day + 7) % 7;
        if (daysUntilTue === 0) daysUntilTue = 7;
        const end = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate() + daysUntilTue, 0, 0, 0));
        return end.toISOString();
    }

    createRaffle(opts = {}) {
        const raffles = this.getRaffles();
        const startMs = opts.startsAt ? new Date(opts.startsAt).getTime() : 0;
        const isScheduled = !!(startMs && !isNaN(startMs) && startMs > (Date.now() + 30000));

        if (!isScheduled && raffles.active.length >= 2) {
            return { ok: false, error: 'Maximum of 2 concurrent raffles are already active. Conclude or cancel one first.' };
        }
        const cadence = opts.cadence === 'monthly' ? 'monthly' : 'weekly';
        const type = opts.type === 'upgrades' ? 'upgrades' : 'mvp';
        const mvpScoring = opts.mvpScoring === 'weighted' ? 'weighted' : 'flat';
        const thPerTicket = Math.max(1, parseInt(opts.thPerTicket, 10) || 1);
        const winnerCount = Math.min(3, Math.max(1, parseInt(opts.winnerCount, 10) || 1));
        const prizeType = opts.prizeType === 'miner' ? 'miner' : 'gmt';
        const prizeSummary = this.formatRafflePrize(opts);
        const startedAt = isScheduled ? new Date(startMs).toISOString() : new Date().toISOString();
        const endsAt = opts.endsAt || this.computeRaffleEndIso(cadence, new Date(startedAt));
        const defaultTitle = `${cadence === 'monthly' ? 'Monthly' : 'Weekly'} ${type === 'upgrades' ? 'TH Upgrade' : 'MVP'} Raffle`;

        const raffle = {
            id: `raf_${Date.now()}`,
            title: (opts.title && String(opts.title).trim()) || defaultTitle,
            type,
            cadence,
            mvpScoring,
            thPerTicket,
            winnerCount,
            prizeType,
            prizeMinerTH: String(opts.prizeMinerTH || '').trim(),
            prizeMinerEff: String(opts.prizeMinerEff || '').trim(),
            prizeGmtAmount: String(opts.prizeGmtAmount || '').trim(),
            prizeSummary,
            destination: opts.destination || 'raffle',
            startedAt,
            endsAt,
            status: isScheduled ? 'scheduled' : 'active',
            entries: {},
            winners: [],
            lastDailySentDate: null,
            lastWeeklySentDate: null
        };
        if (isScheduled) {
            raffles.scheduled.push(raffle);
            raffles.scheduled.sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
        } else {
            raffles.active.push(raffle);
        }
        this.save();
        return { ok: true, raffle };
    }

    activateDueScheduledRaffles() {
        const raffles = this.getRaffles();
        const now = Date.now();
        const activated = [];
        for (let i = 0; i < raffles.scheduled.length; ) {
            if (raffles.active.length >= 2) break;
            const raf = raffles.scheduled[i];
            if (new Date(raf.startsAt).getTime() <= now) {
                raffles.scheduled.splice(i, 1);
                raf.status = 'active';
                raf.activatedAt = new Date().toISOString();
                raffles.active.push(raf);
                activated.push(raf);
            } else {
                i++;
            }
        }
        if (activated.length > 0) this.save();
        return activated;
    }

    recordRaffleVictory(mvpName, multiplier = 1) {
        if (!mvpName) return;
        const cleanName = String(mvpName).trim();
        if (!cleanName || /squad|unknown|mvp miner/i.test(cleanName)) return;
        const normKey = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!normKey) return;

        const raffles = this.getRaffles();
        let changed = false;
        const mult = Math.max(1, parseInt(multiplier, 10) || 1);

        for (const r of raffles.active) {
            if (r.status !== 'active' || r.type !== 'mvp') continue;
            r.entries = r.entries || {};
            if (!r.entries[normKey]) {
                r.entries[normKey] = { name: cleanName, tickets: 0, rawWins: 0, rawUpgradedTH: 0, carryoverTH: 0, updatedAt: new Date().toISOString() };
            }
            const entry = r.entries[normKey];
            entry.name = cleanName;
            entry.rawWins += 1;
            entry.tickets += (r.mvpScoring === 'weighted' ? mult : 1);
            entry.updatedAt = new Date().toISOString();
            changed = true;
        }
        if (changed) this.save();
    }

    isFallbackMvpName(name) {
        const clean = String(name || '').trim();
        if (!clean) return true;
        return /^(?:mvp miner|top contributor|unknown|unknown member)$/i.test(clean) || /\bsquad$/i.test(clean);
    }

    adjustRaffleVictory(oldMvpName, newMvpName, multiplier = 1) {
        const mult = Math.max(1, parseInt(multiplier, 10) || 1);
        const raffles = this.getRaffles();
        let changed = false;

        if (oldMvpName && !this.isFallbackMvpName(oldMvpName)) {
            const oldKey = String(oldMvpName).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
            if (oldKey) {
                for (const r of raffles.active) {
                    if (r.status !== 'active' || r.type !== 'mvp' || !r.entries || !r.entries[oldKey]) continue;
                    const entry = r.entries[oldKey];
                    const ticketDelta = (r.mvpScoring === 'weighted' ? mult : 1);
                    entry.rawWins = Math.max(0, (entry.rawWins || 0) - 1);
                    entry.tickets = Math.max(0, (entry.tickets || 0) - ticketDelta);
                    entry.updatedAt = new Date().toISOString();
                    if (entry.rawWins === 0 && entry.tickets === 0) {
                        delete r.entries[oldKey];
                    }
                    changed = true;
                }
            }
        }
        if (changed) this.save();
        if (newMvpName && !this.isFallbackMvpName(newMvpName)) {
            this.recordRaffleVictory(newMvpName, mult);
        }
    }

    reassignBlockWinner(roundNum, newMvpName, newPowerStr = null) {
        const targetRound = parseInt(String(roundNum || '').replace(/[^0-9]/g, ''), 10);
        const cleanNew = String(newMvpName || '').trim();
        if (!targetRound || !cleanNew) {
            return { ok: false, error: 'Valid round number and winner name are required.' };
        }
        this.data.blockHistory = this.data.blockHistory || [];
        const entry = this.data.blockHistory.find(b => b && Number(b.round) === targetRound);
        if (!entry) {
            return { ok: false, error: `Round #${targetRound} was not found in Block History.` };
        }
        if (!entry.isOurClan) {
            return { ok: false, error: `Round #${targetRound} is recorded under ${entry.winnerClan || 'another clan'}, not your clan.` };
        }

        const oldMvp = entry.winnerMvp || '';
        const multWeight = Math.max(1, parseInt(entry.multiplier, 10) || 1);
        if (oldMvp === cleanNew) {
            if (newPowerStr && entry.winningPower !== newPowerStr) {
                entry.winningPower = newPowerStr;
                this.save();
            }
            return { ok: true, changed: false, entry, oldMvp };
        }

        const entryDate = entry.timestamp ? String(entry.timestamp).slice(0, 10) : null;
        const today = (entryDate && this.data.dailyHistory && this.data.dailyHistory[entryDate])
            ? this.getDailyRecord(entryDate)
            : this.getDailyRecord();
        const week = this.getWeeklyRecord();

        today.contributors = today.contributors || {};
        if (oldMvp && today.contributors[oldMvp]) {
            today.contributors[oldMvp] = Math.max(0, today.contributors[oldMvp] - multWeight);
            if (today.contributors[oldMvp] === 0) delete today.contributors[oldMvp];
        }
        today.contributors[cleanNew] = (today.contributors[cleanNew] || 0) + multWeight;

        week.topContributors = week.topContributors || {};
        if (oldMvp && week.topContributors[oldMvp]) {
            week.topContributors[oldMvp] = Math.max(0, week.topContributors[oldMvp] - multWeight);
            if (week.topContributors[oldMvp] === 0) delete week.topContributors[oldMvp];
        }
        week.topContributors[cleanNew] = (week.topContributors[cleanNew] || 0) + multWeight;

        this.adjustRaffleVictory(oldMvp, cleanNew, multWeight);

        entry.winnerMvp = cleanNew;
        if (newPowerStr) entry.winningPower = newPowerStr;
        if (entry.telegramAlert) entry.telegramAlert.isFallbackSquad = this.isFallbackMvpName(cleanNew);
        this.save();

        return { ok: true, changed: true, entry, oldMvp, multWeight };
    }

    recordRaffleUpgrade(memberName, diffTH) {
        const diff = parseFloat(diffTH);
        if (!memberName || isNaN(diff) || diff <= 0) return;
        const cleanName = String(memberName).trim();
        const normKey = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!normKey) return;

        const raffles = this.getRaffles();
        let changed = false;

        for (const r of raffles.active) {
            if (r.status !== 'active' || r.type !== 'upgrades') continue;
            r.entries = r.entries || {};
            if (!r.entries[normKey]) {
                r.entries[normKey] = { name: cleanName, tickets: 0, rawWins: 0, rawUpgradedTH: 0, carryoverTH: 0, updatedAt: new Date().toISOString() };
            }
            const entry = r.entries[normKey];
            entry.name = cleanName;
            entry.rawUpgradedTH = parseFloat((entry.rawUpgradedTH + diff).toFixed(4));
            const thPerTicket = Math.max(1, parseInt(r.thPerTicket, 10) || 1);
            const totalCarry = parseFloat((entry.carryoverTH + diff).toFixed(4));
            const wholeTickets = Math.floor((totalCarry + 1e-9) / thPerTicket);
            if (wholeTickets > 0) {
                entry.tickets += wholeTickets;
            }
            entry.carryoverTH = parseFloat((totalCarry - (wholeTickets * thPerTicket)).toFixed(4));
            entry.updatedAt = new Date().toISOString();
            changed = true;
        }
        if (changed) this.save();
    }

    getRaffleLeaderboard(raffle) {
        const entries = Object.values(raffle?.entries || {});
        return entries.sort((a, b) => (b.tickets - a.tickets) || (b.rawUpgradedTH - a.rawUpgradedTH) || (b.rawWins - a.rawWins));
    }

    drawRaffleWinners(raffleId) {
        const raffles = this.getRaffles();
        const idx = raffles.active.findIndex(r => r.id === raffleId);
        if (idx === -1) return { ok: false, error: 'Active raffle not found' };

        const raffle = raffles.active[idx];
        const eligible = Object.entries(raffle.entries || {})
            .filter(([, e]) => e && e.tickets > 0)
            .map(([key, e]) => ({ key, ...e }));

        const winners = [];
        const pool = [...eligible];
        const targetCount = Math.min(raffle.winnerCount || 1, pool.length);

        for (let place = 1; place <= targetCount; place++) {
            const totalWeight = pool.reduce((sum, item) => sum + item.tickets, 0);
            if (totalWeight <= 0) break;
            let roll = Math.random() * totalWeight;
            let pickedIdx = 0;
            for (let i = 0; i < pool.length; i++) {
                roll -= pool[i].tickets;
                if (roll <= 0) {
                    pickedIdx = i;
                    break;
                }
            }
            const chosen = pool.splice(pickedIdx, 1)[0];
            winners.push({
                place,
                name: chosen.name,
                tickets: chosen.tickets
            });
        }

        raffle.status = 'completed';
        raffle.completedAt = new Date().toISOString();
        raffle.winners = winners;
        raffles.active.splice(idx, 1);
        raffles.history.unshift(raffle);
        if (raffles.history.length > 20) raffles.history.pop();
        this.save();
        return { ok: true, raffle, winners };
    }

    cancelRaffle(raffleId) {
        const raffles = this.getRaffles();
        const actIdx = raffles.active.findIndex(r => r.id === raffleId);
        if (actIdx !== -1) {
            raffles.active.splice(actIdx, 1);
            this.save();
            return { ok: true };
        }
        const schedIdx = raffles.scheduled.findIndex(r => r.id === raffleId);
        if (schedIdx !== -1) {
            raffles.scheduled.splice(schedIdx, 1);
            this.save();
            return { ok: true };
        }
        return { ok: false, error: 'Raffle not found' };
    }

    logDiagnosticError(title, errDetail, context = "Runtime", domSnapshot = null) {
        const errObj = {
            id: `err_${Date.now()}`,
            timestamp: new Date().toISOString(),
            title: title,
            detail: String(errDetail || ''),
            context: context,
            domSnapshot: domSnapshot ? String(domSnapshot).slice(0, 4000) : null
        };

        this.data.diagnostics.errorLogs.unshift(errObj);
        if (this.data.diagnostics.errorLogs.length > 50) {
            this.data.diagnostics.errorLogs.pop();
        }

        this.save();
        return errObj;
    }
}

module.exports = ClanDatabase;
