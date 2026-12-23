/**
 * Live Telegram Arena Dashboard & Tactical Edge Formatters / Tick Runners
 */

function createLiveDashboardEngine(deps = {}) {
    let lastLiveDashSignature = '';
    let lastLiveDashEditAt = 0;
    let liveDashBackoffUntil = 0;
    let lastLiveDashErrorLogAt = 0;
    let consecutiveLiveDashEditFailures = 0;

    let lastTacticalEdgeSig = '';
    let lastTacticalEdgeEditAt = 0;
    let tacticalEdgeBackoffUntil = 0;

    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    function buildLiveTelegramDashboardText(adChoice = deps.getLiveDashboardAffiliateAd()) {
        const snap = deps.buildArenaIntelligenceSnapshot();
        const m = snap.multiplier;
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
            `📊 <b>${deps.getConfiguredClanName()} — LIVE ARENA DASHBOARD</b>\n\n` +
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

    async function runLiveTelegramDashboardTick() {
        const { db, logger, liveGameState, resolveDestination, sendTelegramMessage, editTelegramMessage } = deps;
        if (db.getEffectiveLicenseTier() === 'free') return;
        try {
            const ld = db.data.liveTelegramDashboard;
            if (!ld || !ld.enabled || !ld.chatId || !ld.messageId) return;
            if (Date.now() < liveDashBackoffUntil) return;

            const today = db.getDailyRecord();
            const week = db.getWeeklyRecord();
            const dashAd = deps.getLiveDashboardAffiliateAd();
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
                consecutiveLiveDashEditFailures = 0;
                lastLiveDashSignature = dataSig;
                lastLiveDashEditAt = Date.now();
                ld.lastUpdatedAt = new Date().toISOString();
                db.save();
                return;
            }

            const errDesc = String(res?.description || res?.error || 'Unknown Telegram error');
            const retryAfter = res?.parameters?.retry_after;
            if (retryAfter) {
                const waitSec = Math.max(8, Number(retryAfter) + 2);
                liveDashBackoffUntil = Date.now() + waitSec * 1000;
                if (Date.now() - lastLiveDashErrorLogAt > 120000) {
                    lastLiveDashErrorLogAt = Date.now();
                    const sev = Number(retryAfter) >= 30 ? 'WARN' : 'INFO';
                    logger.log('Telegram', `Live Dashboard rate-limited by Telegram (429). Backing off ${waitSec}s (requested ${retryAfter}s).`, { severity: sev });
                }
                return;
            }

            if (/message to edit not found|message can't be edited|chat not found|MESSAGE_ID_INVALID/i.test(errDesc)) {
                const dest = ld.destKey || 'adminDiagnostics';
                logger.log('Telegram', `Live Dashboard msg #${ld.messageId} (${dest}) uneditable (${errDesc}). Auto-relaunching fresh live message...`, { severity: 'WARN' });
                const relaunchRes = await sendTelegramMessage(text, dest, 0, { replyMarkup });
                if (relaunchRes && relaunchRes.ok && relaunchRes.result?.message_id) {
                    consecutiveLiveDashEditFailures = 0;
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

            if (/message is not modified/i.test(errDesc)) {
                consecutiveLiveDashEditFailures = 0;
                lastLiveDashSignature = dataSig;
                lastLiveDashEditAt = Date.now();
                return;
            }

            consecutiveLiveDashEditFailures += 1;
            if (consecutiveLiveDashEditFailures >= 3 && Date.now() - lastLiveDashErrorLogAt > 120000) {
                lastLiveDashErrorLogAt = Date.now();
                logger.log('Telegram', `Live Dashboard edit failed (${ld.destKey || ld.chatId} msg #${ld.messageId}, ${consecutiveLiveDashEditFailures} consecutive): ${errDesc}`, { severity: 'WARN' });
            }
        } catch (err) {
            if (Date.now() - lastLiveDashErrorLogAt > 120000) {
                lastLiveDashErrorLogAt = Date.now();
                logger.log('Telegram', `Live Dashboard loop exception: ${err.message}`, { severity: 'ERROR' });
            }
        }
    }

    function buildLiveTelegramTacticalEdgeText() {
        const snap = deps.buildArenaIntelligenceSnapshot();
        const te = snap.tacticalEdge;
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
            `🧭 <b>${escHtml(deps.getConfiguredClanName())} — TACTICAL EDGE &amp; TIMING</b>\n\n` +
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

    async function runLiveTelegramTacticalEdgeTick() {
        const { db, editTelegramMessage } = deps;
        if (db.getEffectiveLicenseTier() === 'free') return;
        try {
            const teState = db.data.liveTelegramTacticalEdge;
            if (!teState || !teState.enabled || !teState.chatId || !teState.messageId) return;
            if (Date.now() < tacticalEdgeBackoffUntil) return;

            const snap = deps.buildArenaIntelligenceSnapshot();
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
        } catch (e) { /* intentionally ignored */ }
    }

    return {
        buildLiveTelegramDashboardText,
        runLiveTelegramDashboardTick,
        buildLiveTelegramTacticalEdgeText,
        runLiveTelegramTacticalEdgeTick
    };
}

module.exports = { createLiveDashboardEngine };
