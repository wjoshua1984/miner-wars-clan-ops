import os, re, json

# 1. Bump package.json to v1.5.12
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.12'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.12")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Prevent Visual DOM Inspection from flip-flopping roundNumber back to < 1,500,000 when API already gave >= 1,500,000
old_round_update = """            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging
            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber) {"""

new_round_update = """            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging
            // Guard: Do not let DOM block-height (< 1.5M) overwrite API roundNumber (>= 1.5M)
            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber && !(liveGameState.roundNumber >= 1500000 && res.roundNumber < 1500000)) {"""

if old_round_update in main_src:
    main_src = main_src.replace(old_round_update, new_round_update, 1)
    print("Added roundNumber flip-flop guard in startTelemetryPoller")

# B. Replace scrapeMyClanDrawer with robust drawer + navigation-aware scraper + explicit logging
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
        const scraped = await gameView.webContents.executeJavaScript(String.raw`
            (async () => {
                try {
                    const startHref = window.location.href;
                    const urlPath = window.location.pathname || '';
                    if (!urlPath.includes('/miner-wars')) {
                        return { skipped: true, reason: 'Not on Miner Wars page (' + urlPath + ')' };
                    }

                    const bodyUpper = (document.body?.innerText || '').toUpperCase();
                    if (bodyUpper.includes('ROUND FINISHED')) {
                        return { skipped: true, reason: 'Round finished modal open' };
                    }

                    const findDrawerScope = () => {
                        const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane, [role="dialog"], [class*="drawer" i], [class*="modal" i]')).filter(el => {
                            const r = el.getBoundingClientRect();
                            const t = (el.innerText || '').toUpperCase();
                            return r.width > 180 && r.height > 180 && (t.includes('FINDING FREEDOM') || t.includes('MEMBERS') || t.includes('TH/S') || t.includes('TH'));
                        });
                        return panes.length > 0 ? panes[panes.length - 1] : null;
                    };

                    let scope = findDrawerScope();
                    let openedByUs = false;
                    let navigated = false;

                    if (!scope) {
                        const btns = Array.from(document.querySelectorAll('button, [role="button"], a, div, span'));
                        const myClanBtn = btns.find(el => {
                            if (el.children.length > 4) return false;
                            const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
                            return t === 'MY CLAN >' || t === 'MY CLAN' || t === 'MY CLAN>' || /^MY\s*CLAN(\s*>)?$/i.test(t);
                        });
                        if (!myClanBtn) {
                            return { skipped: true, reason: 'MY CLAN button not found on ' + urlPath };
                        }
                        try { myClanBtn.click(); } catch(e) {}
                        try { myClanBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}
                        openedByUs = true;

                        await new Promise(r => setTimeout(r, 2000));
                        if (window.location.href !== startHref) {
                            navigated = true;
                            await new Promise(r => setTimeout(r, 1000));
                        }
                        scope = findDrawerScope();
                        if (!scope && navigated) {
                            scope = document.querySelector('main, app-clan, app-pool, [class*="pool" i], [class*="clan" i]') || document.body;
                        }
                    }

                    if (!scope) {
                        if (openedByUs) {
                            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                        }
                        return { skipped: true, reason: 'My Clan drawer/page did not render after click' };
                    }

                    const members = {};
                    const harvestScope = () => {
                        const cards = Array.from(scope.querySelectorAll('div, section, tr, li, app-clan-member, gmt-clan-member, [class*="member" i], [class*="user" i]')).filter(el => {
                            const txt = (el.innerText || '').trim();
                            if (txt.length < 8 || txt.length > 350) return false;
                            if (!/\b[0-9,.]+\s*(TH|GH|PH)\b/i.test(txt)) return false;
                            const up = txt.toUpperCase();
                            if (up.includes('STATS FOR THE LAST') || up.includes('POWER SHARE') || up.includes('SCORE SHARE') || up.includes('FINDING FREEDOM') || up.includes('TOTAL POWER')) return false;
                            return el.children.length <= 12;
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

                    for (let step = 0; step < 5; step++) {
                        harvestScope();
                        const scrollables = Array.from(scope.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport')).concat([scope]);
                        scrollables.forEach(s => {
                            if (s.scrollHeight > s.clientHeight && s.clientHeight > 80) {
                                s.scrollTop += 400;
                            }
                        });
                        await new Promise(r => setTimeout(r, 300));
                    }
                    harvestScope();

                    if (navigated) {
                        window.history.back();
                    } else if (openedByUs) {
                        const closeBtn = scope.querySelector('button[class*="back" i], button[class*="close" i], [aria-label*="close" i], [aria-label*="back" i]');
                        if (closeBtn) { try { closeBtn.click(); } catch(e) {} }
                        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                    }

                    Object.keys(members).forEach(k => delete members[k]._len);
                    return { ok: true, members, navigated };
                } catch(e) {
                    return { error: e.message };
                }
            })()
        `);

        if (scraped && scraped.skipped) {
            logger.log('Roster', `MY CLAN scan skipped: ${scraped.reason}`);
        } else if (scraped && scraped.error) {
            logger.log('Roster', `MY CLAN scan error: ${scraped.error}`);
        } else if (scraped && scraped.ok && scraped.members) {
            const count = Object.keys(scraped.members).length;
            if (count >= 6 && count <= 35) {
                const newlyJoined = [];
                let totalTH = 0;
                for (const [k, m] of Object.entries(scraped.members)) {
                    if (!db.data.roster[k] && !db.data.announcedMembers[k]) {
                        newlyJoined.push(m);
                    }
                    db.data.roster[k] = {
                        ...m,
                        joinDate: db.data.roster[k]?.joinDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    };
                }
                Object.values(db.data.roster).forEach(m => totalTH += (m.power || 0));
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

                if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                    mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
                }
                broadcastStateToDashboard();
                logger.log('Roster', `SUCCESS: MY CLAN drawer verified ${Object.keys(db.data.roster).length} active members (${liveGameState.clanPower}).`);
            } else {
                logger.log('Roster', `MY CLAN drawer scan returned ${count} card(s); keeping verified roster (${Object.keys(db.data.roster).length} members).`);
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
    print("Updated scrapeMyClanDrawer with navigation support and explicit skip/error logging")

with open('src/main.js', 'w') as f:
    f.write(main_src)
