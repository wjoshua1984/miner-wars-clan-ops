/**
 * Daily Recruitment Infographic Generator & Dispatcher
 */

function createRecruitmentEngine(deps = {}) {
    const {
        db,
        logger,
        liveGameState,
        BrowserWindow,
        fs,
        path,
        os,
        sendTelegramPhoto,
        sendTelegramMessage,
        getConfiguredClanName,
        getConfiguredClanId
    } = deps;

    async function dispatchDailyRecruitmentPost() {
        try {
            const isShared = String(db.data?.config?.telegramMode || 'custom').toLowerCase() === 'shared';
            const token = String(db.data?.config?.telegramBotToken || '').trim();
            if (!isShared && !token) {
                logger.log('Schedule', 'Skipping Daily Recruitment post — No Telegram Bot Token configured yet.', { severity: 'INFO' });
                return;
            }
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
            } catch (_) { /* intentionally ignored */ }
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
            const sealPath = path.join(deps.assetsDir || path.join(__dirname, '..', 'assets'), 'clan_seal.jpg');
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
            } catch (_) { /* intentionally ignored */ }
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
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
        });
        try {
            await win.loadFile(tmpHtmlPath);
            const dataUrl = await win.webContents.executeJavaScript('window.__renderInfographic()');
            const b64 = String(dataUrl || '').replace(/^data:image\/jpeg;base64,/, '');
            if (!b64) throw new Error('Canvas infographic returned empty data URL');
            return Buffer.from(b64, 'base64');
        } finally {
            if (!win.isDestroyed()) win.destroy();
            try { if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath); } catch (_) { /* intentionally ignored */ }
        }
    }

    return {
        dispatchDailyRecruitmentPost,
        buildRecruitmentInfographicHtml,
        renderRecruitmentInfographicBuffer
    };
}

module.exports = { createRecruitmentEngine };
