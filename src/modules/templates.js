/**
 * Notification Templates, Destinations & Rendering Engine
 */

const DEFAULT_TEMPLATE_DESTINATIONS = {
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
};

const DEFAULT_TEMPLATES = {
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
};

function sanitizeTemplateString(str) {
    if (typeof str !== 'string') return str;
    return str
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\n')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
}

function mergeTemplatesAndDestinations(mergedConfig, parsedConfig = {}) {
    mergedConfig.templates = { ...DEFAULT_TEMPLATES, ...(parsedConfig?.templates || {}) };
    mergedConfig.templateDestinations = { ...DEFAULT_TEMPLATE_DESTINATIONS, ...(parsedConfig?.templateDestinations || {}) };

    try {
        if (mergedConfig.templates.blockEquity && (
            mergedConfig.templates.blockEquity.includes('5% owner fee on GMT only') ||
            mergedConfig.templates.blockEquity.includes('{roundEstNetSats}') ||
            mergedConfig.templates.blockEquity.includes('{memberEquityLines}\n<i>Estimated total rewards')
        )) {
            mergedConfig.templates.blockEquity = DEFAULT_TEMPLATES.blockEquity;
        }
    } catch (_) { /* intentionally ignored */ }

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
                mergedConfig.templates[k] = sanitizeTemplateString(v);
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

    return mergedConfig;
}

function renderTemplate(db, templateTextOrKey, extraContext = {}) {
    let tmpl = db.data.config.templates[templateTextOrKey] || templateTextOrKey || "";
    const now = new Date();
    const h = String(now.getUTCHours()).padStart(2, '0');
    const m = String(now.getUTCMinutes()).padStart(2, '0');
    const utcTime = `${h}:${m}`;
    const utcDate = now.toISOString().slice(0, 10);

    const refDate = extraContext.referenceDate || now;
    const daily = extraContext.dailyRecord || db.getDailyRecord(extraContext.utcDate || utcDate);
    const week = extraContext.weeklyRecord || db.getWeeklyRecord(refDate);

    const clanSize = String(db.getClanSize());
    const clanPower = db.getTotalClanPower();
    const clanRank = String(extraContext.clanRank || db.data.config.clanRank || 28);
    const clanName = db.data.config.clanName || "My Clan";

    const roundNum = extraContext.roundNumber || 975101;
    const nextRoundNum = extraContext.nextRoundNumber || (typeof roundNum === 'number' ? (roundNum + 1) : parseInt(String(roundNum).replace(/[^0-9]/g, ''), 10) + 1 || "Next");

    const context = {
        clanName: clanName,
        clanId: String(db.data.config.clanId || ""),
        telegramChatId: String(db.data.config.telegramChatId || "our Telegram"),
        openSeats: String(Math.max(0, 50 - parseInt(clanSize, 10))),
        clanRank: clanRank,
        clanSize: clanSize,
        clanPower: extraContext.clanPower || clanPower,
        utcTime: extraContext.utcTime || utcTime,
        utcDate: extraContext.utcDate || utcDate,
        blocksWonToday: String(daily.blocksWon || 0),
        blocksWonWeek: String(week.blocksWon || 0),
        blocksWonLastCycle: String(extraContext.blocksWonLastCycle ?? (db.getWeeklyRecord(new Date(refDate.getTime() - 7 * 86400000))?.blocksWon || 0)),
        topContributorsToday: db.getTopContributorsText('today', daily),
        topContributorsWeek: db.getTopContributorsText('week', week),
        lowestContributorsWeek: db.getLowestContributorsText(week),
        weekStartDate: week.startDate || utcDate,
        weekEndDate: extraContext.weekEndDate || db.getWeeklyCycleEndDate(refDate),
        leagueName: extraContext.leagueName || db.data.config.leagueName || "Dune XXVII",
        roundNumber: String(roundNum),
        nextRoundNumber: String(nextRoundNum),
        multiplier: String(extraContext.multiplier || 1),
        blockId: String(extraContext.blockId || "1890256"),
        winnerClanId: String(extraContext.winnerClanId || clanName),
        winnerMemberName: extraContext.winnerMemberName || (Object.values(db.data.roster || {})[0]?.name || "DCmining@WAGREBORN"),
        memberName: extraContext.memberName || (Object.values(db.data.roster || {})[0]?.name || "Caspr"),
        memberPower: extraContext.memberPower || (Object.values(db.data.roster || {})[0]?.power ? Object.values(db.data.roster)[0].power.toFixed(2) + " TH/s" : db.getTotalClanPower()),
        memberEfficiency: extraContext.memberEfficiency || "Optimized",
        memberId: extraContext.memberId || "miner",
        upgradeDetails: extraContext.upgradeDetails || "⚡ Hashrate upgraded!",
        miningUrl: "https://app.gomining.com/miner-wars/mining",
        expirationMinutes: String(db.data.config.expirationMinutes || 15),
        memberCount: clanSize,
        avgEfficiency: "27.85 W/TH",
        effectiveLeagueTH: "47,605",
        weeklyLeagueBtc: "0.1557",
        roundEstNetSats: "245",
        roundGrossSats: "7,783",
        mvpName: extraContext.winnerMemberName || (Object.values(db.data.roster || {})[0]?.name || "Caspr"),
        mvpWinsLabel: "1 personal win this week",
        memberEquityLines: "<blockquote expandable>📋 <b>Miner Equity Breakdown (1 miner)</b>\n<pre>#  Miner         Share  Est. Gross\n1  ExampleMiner 100.0%   7,783 sats</pre>\n<i>Estimated total rewards in the block before any GoMining fees or adjustments.</i></blockquote>",
        dailySatsPerTH: String(db.data.config.dailySatsPerTH || 46.83),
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
    tmpl = sanitizeTemplateString(tmpl);

    // Cleanup any remaining unhandled {placeholder} tags
    tmpl = tmpl.replace(/\{[a-zA-Z0-9_]+\}/g, '');

    return tmpl;
}

module.exports = {
    DEFAULT_TEMPLATE_DESTINATIONS,
    DEFAULT_TEMPLATES,
    sanitizeTemplateString,
    mergeTemplatesAndDestinations,
    renderTemplate
};
