/**
 * Clan Config Helpers, Destination Resolver & Telegram Message Delivery
 */

function createTelegramClient(deps = {}) {
    const {
        db,
        logger,
        https,
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr,
        pickNextAffiliateAd
    } = deps;

    let proMessageCounter = 0;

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

    function resolveDestination(destKey) {
        const cfg = db.data.config;
        const defaultChat = (cfg.telegramMode === "shared" && cfg.sharedBotPairedChatId)
            ? cfg.sharedBotPairedChatId
            : (cfg.telegramChatId || "");
        let targetRaw = cfg.channelMinerWars || defaultChat || "";

        if (destKey === "adminDiagnostics") {
            targetRaw = cfg.adminChatId || "";
        } else if (destKey === "generalChat") {
            targetRaw = cfg.channelGeneralChat || defaultChat || "";
        } else if (destKey === "warzone") {
            targetRaw = cfg.channelWarzone || defaultChat || "";
        } else if (destKey === "soloEarnings") {
            targetRaw = cfg.channelSoloEarnings || defaultChat || "";
        } else if (destKey === "minerWarsUpdates") {
            targetRaw = cfg.channelMinerWars || defaultChat || "";
        } else if (destKey === "raffle") {
            targetRaw = cfg.channelRaffle || cfg.channelMinerWars || defaultChat || "";
        } else if (typeof destKey === "string" && destKey.trim()) {
            const trimmed = destKey.trim();
            const customList = Array.isArray(cfg.customChannels) ? cfg.customChannels : [];
            const matchedChannel = customList.find(ch =>
                ch && (ch.id === trimmed || (ch.name && ch.name.trim().toLowerCase() === trimmed.toLowerCase()))
            );
            if (matchedChannel && matchedChannel.url) {
                targetRaw = matchedChannel.url;
            } else if (trimmed.includes("t.me") || trimmed.includes("/") || trimmed.startsWith("@") || trimmed.startsWith("-") || /^\d+$/.test(trimmed)) {
                targetRaw = trimmed;
            }
        }

        return parseTelegramDestination(targetRaw, defaultChat);
    }

    function getTelegramTransport(action, methodPath, payloadObj) {
        const cfg = db.data.config || {};
        if (String(cfg.telegramMode || "custom").toLowerCase() === "shared") {
            const relayBase = String(cfg.telegramRelayUrl || "https://clanops.wjoshua1984.workers.dev").replace(/\/+$/, "");
            let parsed = new URL(relayBase + "/telegram/relay");
            return {
                isShared: true,
                hostname: parsed.hostname,
                port: parsed.port ? Number(parsed.port) : 443,
                path: parsed.pathname + parsed.search,
                bodyStr: JSON.stringify({
                    action,
                    clanId: getConfiguredClanId(),
                    pairingCode: String(cfg.sharedBotPairingCode || ""),
                    payload: payloadObj
                })
            };
        }
        return {
            isShared: false,
            hostname: "api.telegram.org",
            port: 443,
            path: `/bot${cfg.telegramBotToken}/${methodPath}`,
            bodyStr: JSON.stringify(payloadObj)
        };
    }

    function sendTelegramMessage(htmlText, destinationKey = "minerWarsUpdates", attempt = 0, options = {}) {
        return new Promise((resolve) => {
            const isShared = String(db.data.config.telegramMode || "custom").toLowerCase() === "shared";
            const token = db.data.config.telegramBotToken;
            if (!isShared && !token) {
                logger.log('Telegram', `Skipping message to "${destinationKey}" — No Telegram Bot Token configured yet.`, { severity: 'INFO' });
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
                    const poweredBy = '⚡ <i>Powered by <a href="https://minerwarsops.com/?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=powered_by">Miner Wars Clan Ops</a></i>';
                    const calcTabs = [
                        { id: 'roi', emoji: '📈', label: 'Solo ROI &amp; 2028 Halving Calculator' },
                        { id: 'reinvest', emoji: '🔁', label: '+TH Reinvest Compounding Simulator' },
                        { id: 'market', emoji: '🏷️', label: 'GoMining Marketplace Deal Comparator' },
                        { id: 'vegmt', emoji: '🔒', label: 'veGOMINING &amp; 20% Discount Planner' },
                        { id: 'versus', emoji: '⚔️', label: 'Solo vs. Miner Wars Calculator' },
                        { id: 'equity', emoji: '🧮', label: 'Live Block Equity Calculator' }
                    ];
                    const chosenCalc = calcTabs[(proMessageCounter - 1) % calcTabs.length];
                    const calcLink = `${chosenCalc.emoji} <i><a href="https://minerwarsops.com/calculator.html?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=calc_${chosenCalc.id}&amp;tab=${chosenCalc.id}#tab-${chosenCalc.id}">${chosenCalc.label}</a></i>`;
                    if (clanRef && (proMessageCounter % 5 === 0)) {
                        const safeRef = clanRef.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
                        cleanText = `${cleanText}\n\n${poweredBy} • <a href="${safeRef}">Join ${getConfiguredClanName()}</a>\n\n${calcLink}`;
                    } else {
                        cleanText = `${cleanText}\n\n${poweredBy}\n\n${calcLink}`;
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

            const transport = getTelegramTransport('sendMessage', 'sendMessage', payload);
            const dataStr = transport.bodyStr;
            const req = https.request({
                hostname: transport.hostname,
                port: transport.port,
                family: 4,
                path: transport.path,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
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
                                const retryTransport = getTelegramTransport('sendMessage', 'sendMessage', plainPayload);
                                const pData = retryTransport.bodyStr;
                                const retryReq = https.request({
                                    hostname: retryTransport.hostname, port: retryTransport.port, family: 4, path: retryTransport.path, method: 'POST',
                                    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(pData) }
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
                                        } catch(e) { /* intentionally ignored */ }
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

    function editTelegramMessage(chatId, messageId, htmlText, replyMarkup = null, attempt = 0) {
        return new Promise((resolve) => {
            const isShared = String(db.data.config.telegramMode || "custom").toLowerCase() === "shared";
            const token = db.data.config.telegramBotToken;
            if ((!isShared && !token) || !chatId || !messageId) return resolve({ ok: false, error: 'Missing token/chatId/messageId' });
            let cleanText = String(htmlText || '')
                .replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\r/g, '\n')
                .replace(/\r\n/g, '\n').replace(/\r/g, '\n')
                .replace(/&(?!(?:amp|lt|gt|quot);)/g, '&amp;');
            cleanText = stripLoneSurrogates(cleanText);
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
            const editTransport = getTelegramTransport('editMessageText', 'editMessageText', editPayload);
            const dataStr = editTransport.bodyStr;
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
                hostname: editTransport.hostname,
                port: editTransport.port,
                family: 4,
                path: editTransport.path,
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(dataStr) }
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
                try { req.destroy(); } catch(e) { /* intentionally ignored */ }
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

    return {
        getConfiguredClanName,
        getConfiguredClanId,
        isConfiguredClan,
        resolveDestination,
        sendTelegramMessage,
        editTelegramMessage
    };
}

module.exports = { createTelegramClient };
