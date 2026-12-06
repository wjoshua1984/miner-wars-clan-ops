import json

# 1. Bump package.json to v1.5.15
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.15'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.15")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

m_start = main_src.find("async function scrapeMyClanDrawer(forceOpen = false) {")
m_end = main_src.find("async function runBackgroundRosterSync() {")

if m_start != -1 and m_end != -1:
    new_scrape_fn = r'''async function scrapeMyClanDrawer(forceOpen = false) {
    if (isScrapingClanDrawer) return db.data.roster;
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady || gameView.webContents.isLoading()) {
        logger.log('Roster', 'MY CLAN scan skipped: Game view not ready or still loading.');
        return db.data.roster;
    }
    if (modalFirstSeenTime > 0) {
        logger.log('Roster', 'MY CLAN scan skipped: Waiting for active Round Finished modal.');
        return db.data.roster;
    }

    isScrapingClanDrawer = true;
    try {
        // Step 1: Click MY CLAN trigger (fast, non-blocking across navigation)
        const navState = await gameView.webContents.executeJavaScript(String.raw`
            (() => {
                const startHref = window.location.href;
                const urlPath = window.location.pathname || '';
                if (!urlPath.includes('/miner-wars')) {
                    return { skipped: true, reason: 'Not on Miner Wars page (' + urlPath + ')' };
                }
                const bodyUpper = (document.body?.innerText || '').toUpperCase();
                if (bodyUpper.includes('ROUND FINISHED')) {
                    return { skipped: true, reason: 'Round finished modal open' };
                }
                if (urlPath.includes('/miner-wars/pool') || urlPath.includes('/miner-wars/clan')) {
                    return { ok: true, alreadyOnClanPage: true, startHref };
                }
                const allEls = Array.from(document.querySelectorAll('button, [role="button"], a, span, p, div, h1, h2, h3, h4'));
                const candidates = allEls.filter(el => {
                    const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
                    return t.length >= 6 && t.length <= 60 && /\bMY\s*CLAN\b/i.test(t);
                });
                candidates.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
                const rawTarget = candidates[0] || null;
                const myClanBtn = rawTarget ? (rawTarget.closest('button, a, [role="button"], [tabindex]') || rawTarget) : null;
                if (!myClanBtn) {
                    return { skipped: true, reason: 'MY CLAN button not found on ' + urlPath };
                }
                try { myClanBtn.click(); } catch(e) {}
                try { myClanBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}
                return { ok: true, clicked: true, startHref };
            })()
        `);

        if (navState && navState.skipped) {
            logger.log('Roster', `MY CLAN scan skipped: ${navState.reason}`);
            return db.data.roster;
        }

        // Step 2: Wait in Node for drawer or route navigation to settle
        await new Promise(r => setTimeout(r, 2500));

        // Step 3: Scroll and extract member cards from the active overlay or full page (document.body)
        const scraped = await gameView.webContents.executeJavaScript(String.raw`
            (async () => {
                try {
                    const startHref = ${JSON.stringify(navState?.startHref || '')};
                    const navigated = !!(startHref && window.location.href !== startHref);

                    const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane, [role="dialog"]')).filter(el => {
                        const r = el.getBoundingClientRect();
                        const t = (el.innerText || '').toUpperCase();
                        return r.width > 220 && r.height > 220 && (t.includes('TH') || t.includes('MEMBERS') || t.includes('FINDING FREEDOM'));
                    });
                    const scope = panes.length > 0 ? panes[panes.length - 1] : document.body;

                    const members = {};
                    const harvestScope = () => {
                        const cards = Array.from(scope.querySelectorAll('div, section, tr, li, app-clan-member, gmt-clan-member, [class*="member" i], [class*="user" i]')).filter(el => {
                            const txt = (el.innerText || '').trim();
                            if (txt.length < 8 || txt.length > 350) return false;
                            if (!/\b[0-9,.]+\s*(TH|GH|PH)\b/i.test(txt)) return false;
                            const up = txt.toUpperCase();
                            if (up.includes('STATS FOR THE LAST') || up.includes('POWER SHARE') || up.includes('SCORE SHARE') || up.includes('FINDING FREEDOM') || up.includes('TOTAL POWER') || up.includes('CLAN RANK')) return false;
                            return el.children.length <= 14;
                        });

                        cards.forEach(card => {
                            const txt = (card.innerText || '').trim();
                            const lines = txt.split(/\n+/).map(l => l.trim()).filter(Boolean);
                            let name = '';
                            let power = 0;
                            let eff = null;

                            for (const l of lines) {
                                const pm = l.match(/([0-9,.]+)\s*(TH|GH|PH)(\/s)?\b/i);
                                if (pm && !power) {
                                    let p = parseFloat(pm[1].replace(/,/g, ''));
                                    if (pm[2].toUpperCase() === 'PH') p *= 1000;
                                    if (pm[2].toUpperCase() === 'GH') p /= 1000;
                                    if (p > 0 && p < 50000) power = p;
                                }
                                const em = l.match(/([0-9.]+)\s*(W\/TH|J\/TH)/i);
                                if (em && !eff) eff = parseFloat(em[1]);
                                if (!name && l.length >= 2 && l.length <= 45 && !/^(TH|GH|PH|W\/TH|J\/TH|rank|level|#|stats|leave|my clan|members|active|owner|leader|boost|power|efficiency|\d+[,.]?\d*\s*(TH|GH|PH|W\/TH|%))/i.test(l) && !/^\d+$/.test(l)) {
                                    name = l.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                                }
                            }

                            if (name && power > 0) {
                                const normKey = name.toLowerCase().replace(/[^a-z0-9]/g, '');
                                if (normKey && (!members[normKey] || txt.length < (members[normKey]._len || 9999))) {
                                    members[normKey] = {
                                        name: name,
                                        power: power,
                                        efficiency: eff,
                                        status: "Active",
                                        _len: txt.length
                                    };
                                }
                            }
                        });
                    };

                    for (let step = 0; step < 6; step++) {
                        harvestScope();
                        window.scrollBy(0, 450);
                        const scrollables = Array.from(scope.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport')).concat([scope]);
                        scrollables.forEach(s => {
                            if (s.scrollHeight > s.clientHeight && s.clientHeight > 80) {
                                s.scrollTop += 450;
                            }
                        });
                        await new Promise(r => setTimeout(r, 300));
                    }
                    harvestScope();

                    Object.keys(members).forEach(k => delete members[k]._len);
                    return { ok: true, members, navigated, url: window.location.pathname, usedOverlay: panes.length > 0 };
                } catch(e) {
                    return { error: e.message };
                }
            })()
        `);

        // Step 4: Cleanly return to Arena screen if we navigated or opened an overlay
        if (scraped && scraped.navigated && !navState?.alreadyOnClanPage) {
            try {
                if (gameView.webContents.canGoBack()) {
                    gameView.webContents.goBack();
                } else {
                    await gameView.webContents.executeJavaScript("window.history.back()").catch(() => {});
                }
            } catch(e) {}
        } else if (scraped && scraped.usedOverlay) {
            await gameView.webContents.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }))").catch(() => {});
        }

        if (scraped && scraped.error) {
            logger.log('Roster', `MY CLAN scan error: ${scraped.error}`);
        } else if (scraped && scraped.ok && scraped.members) {
            const namesList = Object.values(scraped.members).map(m => `${m.name} (${m.power} TH)`).join(', ');
            const count = Object.keys(scraped.members).length;
            logger.log('Roster', `MY CLAN scan on ${scraped.url} extracted ${count} member(s): [${namesList.slice(0, 300)}]`);

            const prevCount = Object.keys(db.data.roster || {}).length;
            if (count >= 6 && count <= 35) {
                const newlyJoined = [];
                const departed = [];
                const reconciledRoster = {};
                let totalTH = 0;

                for (const [k, m] of Object.entries(scraped.members)) {
                    const existing = db.data.roster[k];
                    if (!existing && !db.data.announcedMembers[k]) {
                        newlyJoined.push(m);
                    }
                    reconciledRoster[k] = {
                        ...m,
                        joinDate: existing?.joinDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    };
                    totalTH += (m.power || 0);
                }

                if (count >= Math.max(6, Math.floor(prevCount * 0.7))) {
                    for (const [k, oldM] of Object.entries(db.data.roster || {})) {
                        if (!reconciledRoster[k]) {
                            departed.push(oldM);
                        }
                    }
                    db.data.roster = reconciledRoster;
                } else {
                    Object.assign(db.data.roster, reconciledRoster);
                    totalTH = 0;
                    Object.values(db.data.roster).forEach(m => totalTH += (m.power || 0));
                }

                liveGameState.clanSize = Object.keys(db.data.roster).length;
                liveGameState.clanPower = `${totalTH.toFixed(2)} TH/s`;
                db.save();

                for (const nm of newlyJoined) {
                    const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                    if (!db.data.announcedMembers[normKey]) {
                        db.data.announcedMembers[normKey] = true;
                        db.save();
                        const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                        const msg = db.renderTemplate('memberJoin', {
                            memberName: nm.name,
                            memberPower: `${nm.power.toFixed(2)} TH/s`,
                            memberEfficiency: nm.efficiency ? `${nm.efficiency.toFixed(2)} W/TH` : 'Optimized',
                            clanSize: String(liveGameState.clanSize)
                        });
                        sendTelegramMessage(msg, dest);
                        logger.log('Roster', `🎉 SUCCESS: Dispatched Personalized Join Alert for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
                    }
                }

                if (departed.length > 0 && departed.length <= 2) {
                    for (const dm of departed) {
                        const dest = db.data.config.templateDestinations?.memberLeave || "minerWarsUpdates";
                        const msg = db.renderTemplate('memberLeave', {
                            memberName: dm.name,
                            memberId: dm.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
                            memberPower: `${(dm.power || 0).toFixed(2)} TH/s`,
                            clanSize: String(liveGameState.clanSize)
                        });
                        sendTelegramMessage(msg, dest);
                        logger.log('Roster', `Dispatched Member Departure Alert for ${dm.name}. Clan size: ${liveGameState.clanSize}`);
                    }
                }

                if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                    mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
                }
                broadcastStateToDashboard();
                logger.log('Roster', `SUCCESS: MY CLAN drawer reconciled ${Object.keys(db.data.roster).length} active members (${liveGameState.clanPower}).`);
            }
        }
    } catch(e) {
        logger.log('Roster', `MY CLAN drawer scan notice: ${e.message}`);
    } finally {
        isScrapingClanDrawer = false;
    }
    return db.data.roster;
}

'''
    main_src = main_src[:m_start] + new_scrape_fn + main_src[m_end:]
    print("Patched scrapeMyClanDrawer with two-step navigation-safe scraping")

with open('src/main.js', 'w') as f:
    f.write(main_src)
