/**
 * Interactive Telegram Bot Command Listener & Dispatcher
 */

function createTelegramCommandsEngine(deps = {}) {
    const {
        db,
        logger,
        https,
        liveGameState,
        resolveDestination,
        getConfiguredClanName,
        buildLiveTelegramDashboardText,
        buildLiveTelegramTacticalEdgeText,
        fetchBtcNetworkHeartbeatData,
        fetchGmtTokenomicsHeartbeatData,
        formatRaffleTimeRemaining,
        formatTelegramMention,
        applyVictoryWinnerCorrection,
        deleteTelegramMessage
    } = deps;

    // Interactive Telegram Bot Command Listener (/arena, /edge, /wins, /myshare, /clan, /rivals, /btc, /help)
    let tgCmdOffset = 0;
    let tgCmdTimer = null;
    let tgCmdActive = false;
    let lastBtcCmdCache = { data: null, at: 0 };
    let lastGmtCmdCache = { data: null, at: 0 };

    function tgApiPost(method, payload = {}) {
        return new Promise((resolve) => {
            const cfg = db.data?.config || {};
            const isShared = String(cfg.telegramMode || 'custom').toLowerCase() === 'shared';
            const botToken = cfg.telegramBotToken;
            let hostname = 'api.telegram.org';
            let port = 443;
            let reqPath = `/bot${botToken}/${method}`;
            let postData = JSON.stringify(payload);

            if (isShared) {
                if (method !== 'sendMessage' && method !== 'editMessageText' && method !== 'deleteMessage') {
                    return resolve({ ok: false, error: 'Unsupported relay method' });
                }
                const relayBase = String(cfg.telegramRelayUrl || 'https://clanops.wjoshua1984.workers.dev').replace(/\/+$/, '');
                const u = new URL(relayBase + '/telegram/relay');
                hostname = u.hostname;
                port = u.port ? Number(u.port) : 443;
                reqPath = u.pathname + u.search;
                postData = JSON.stringify({
                    action: method,
                    clanId: String(cfg.clanId || '').trim(),
                    pairingCode: String(cfg.sharedBotPairingCode || '').trim(),
                    payload
                });
            } else if (!botToken) {
                return resolve({ ok: false, error: 'Missing bot token' });
            }

            const req = https.request({
                hostname,
                port,
                family: 4,
                path: reqPath,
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
            req.setTimeout(22000, () => { try { req.destroy(); } catch (_) { /* intentionally ignored */ } resolve({ ok: false, error: 'Timeout' }); });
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
        } catch (e) { /* intentionally ignored */ }
    }

    function isAuthorizedTelegramChat(chat) {
        if (!chat) return false;
        const chatIdStr = String(chat.id || '').trim();
        const chatUserStr = chat.username ? `@${String(chat.username).toLowerCase()}` : '';
        const cfg = db.data?.config || {};
        const destKeys = ['adminDiagnostics', 'warzone', 'minerWarsUpdates', 'generalChat', 'soloEarnings'];
        const allowed = new Set();
        if (cfg.telegramChatId) allowed.add(String(cfg.telegramChatId).trim().toLowerCase());
        if (String(cfg.telegramMode || 'custom').toLowerCase() === 'shared' && cfg.sharedBotPairedChatId) {
            allowed.add(String(cfg.sharedBotPairedChatId).trim().toLowerCase());
        }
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
        if (!isAuthorizedTelegramChat(msg.chat)) {
            logger.log('Telegram', `Ignored command "${raw.split(/\s+/)[0]}" from unauthorized chat ${msg.chat?.id}.`);
            return;
        }
        logger.log('Telegram', `Processing command "${raw.split(/\s+/)[0]}" from chat ${msg.chat?.id}.`);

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
                } catch (e) { /* intentionally ignored */ }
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
                } catch (e) { /* intentionally ignored */ }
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
            const calcBase = 'https://minerwarsops.com/calculator.html?utm_source=telegram&utm_medium=social&utm_campaign=calc_command';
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
        if (!sent || !sent.ok) {
            logger.log('Telegram', `WARN: Command reply failed for ${cmd}: ${sent?.error || sent?.description || 'Unknown error'}`, { severity: 'WARN' });
        }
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
        const telegramMode = String(db.data?.config?.telegramMode || 'custom').toLowerCase();
        const botToken = db.data?.config?.telegramBotToken;
        let nextDelay = 2000;
        try {
            if (telegramMode === 'shared') {
                const cfg = db.data?.config || {};
                const cid = String(cfg.clanId || '').trim();
                const pcode = String(cfg.sharedBotPairingCode || '').trim();
                if (!cid || !pcode) {
                    if (!pollTelegramCommandsOnce._loggedSkip) {
                        pollTelegramCommandsOnce._loggedSkip = true;
                        logger.log('Telegram', `Shared command poller waiting (clanId="${cid}", hasPairingCode=${Boolean(pcode)}).`);
                    }
                    nextDelay = 10000;
                } else {
                    if (!pollTelegramCommandsOnce._loggedActive) {
                        pollTelegramCommandsOnce._loggedActive = true;
                        logger.log('Telegram', `🤖 Shared command poller active (clanId=${cid}, pairedChat="${cfg.sharedBotPairedChatId || ''}").`);
                    }
                    const relayBase = String(cfg.telegramRelayUrl || 'https://clanops.wjoshua1984.workers.dev').replace(/\/+$/, '');
                    const adminCid = String(cfg.adminChatId || '').trim();
                    const u = new URL(`${relayBase}/telegram/poll-commands`);
                    const pollBody = JSON.stringify({ clanId: cid, pairingCode: pcode, adminChatId: adminCid });
                    const res = await new Promise((resolve) => {
                        const req = https.request({
                            hostname: u.hostname,
                            port: u.port ? Number(u.port) : 443,
                            family: 4,
                            path: u.pathname,
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Content-Length': Buffer.byteLength(pollBody)
                            }
                        }, (r) => {
                            let body = '';
                            r.on('data', c => body += c);
                            r.on('end', () => { try { resolve(JSON.parse(body)); } catch (err) { resolve({ ok: false, error: 'JSON parse: ' + err.message }); } });
                        });
                        req.on('error', (err) => resolve({ ok: false, error: err.message }));
                        req.setTimeout(15000, () => { try { req.destroy(); } catch (_) { /* intentionally ignored */ } resolve({ ok: false, error: 'Poll timeout' }); });
                        req.write(pollBody);
                        req.end();
                    });
                    if (res && !res.ok && res.error) {
                        pollTelegramCommandsOnce._consecutiveErrors = (pollTelegramCommandsOnce._consecutiveErrors || 0) + 1;
                        const nErr = pollTelegramCommandsOnce._consecutiveErrors;
                        if (nErr >= 3) {
                            logger.log('Telegram', `WARN: Shared command poll error (${nErr} consecutive): ${res.error}`, { severity: 'WARN' });
                        }
                        nextDelay = Math.min(15000, 3000 * nErr);
                    } else if (res && res.ok) {
                        pollTelegramCommandsOnce._consecutiveErrors = 0;
                    }
                    if (res && res.ok && Array.isArray(res.updates) && res.updates.length > 0) {
                        logger.log('Telegram', `📥 Polled ${res.updates.length} queued command(s) from shared bot.`);
                        for (const upd of res.updates) {
                            const msg = upd?.message;
                            if (msg && (!msg.date || (msg.date * 1000) >= (Date.now() - 1800000))) {
                                if (msg.from && !msg.from.is_bot && isAuthorizedTelegramChat(msg.chat)) {
                                    db.recordTelegramMember(msg.from);
                                }
                                await handleTelegramCommand(msg);
                            }
                        }
                    }
                    if (!(pollTelegramCommandsOnce._consecutiveErrors > 0)) {
                        nextDelay = 3000;
                    }
                }
            } else if (!botToken) {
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
            logger.log('Telegram', `WARN: Command poller exception: ${e.message}`, { severity: 'WARN' });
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

    return {
        tgApiPost,
        registerTelegramBotCommands,
        isAuthorizedTelegramChat,
        handleTelegramCommand,
        pollTelegramCommandsOnce,
        startTelegramCommandListener
    };
}

module.exports = { createTelegramCommandsEngine };
