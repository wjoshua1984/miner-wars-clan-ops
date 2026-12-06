import os, re, json

# 1. Bump package.json to v1.5.11
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.11'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.11")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Add strict Finding Freedom identity check at the top of processClanRosterPayload
old_proc_top = """function processClanRosterPayload(data) {
    if (!data) return null;

    // Server API Watcher: Track clan total blocks won delta & live clan rank
    const clanObj = data.clan || data.data?.clan || data.data || data;"""

new_proc_top = """function processClanRosterPayload(data) {
    if (!data) return null;

    // Server API Watcher: Track clan total blocks won delta & live clan rank
    const rootObj = data.data || data;
    const clanObj = rootObj.clan || rootObj;

    // Strict Clan Identity Verification BEFORE reading countCandidates (prevents league-wide 49-clan count pollution)
    const cId = clanObj.id || clanObj.clanId || rootObj.clanId || rootObj.id;
    const cName = clanObj.name || clanObj.clanName || rootObj.name || rootObj.clanName;
    const isIdMatch = (cId === 47806 || String(cId) === "47806");
    const isNameMatch = typeof cName === 'string' && /finding\\s*freedom/i.test(cName);
    if (!isIdMatch && !isNameMatch) {
        return null;
    }"""

if old_proc_top in main_src:
    main_src = main_src.replace(old_proc_top, new_proc_top, 1)
    print("Added strict Clan ID 47806 guard to top of processClanRosterPayload")
else:
    print("Warning: old_proc_top not found in main.js")

# B. Trigger scrapeMyClanDrawer automatically if server membersCount > local db.data.roster count
old_cnt_trigger = """                    // Immediately dispatch Telegram Join Alert to Topic #216 for each newly joined miner!"""
new_cnt_trigger = """                    // Schedule automatic MY CLAN drawer scrape to discover the new member names & hashrates
                    setTimeout(() => { scrapeMyClanDrawer(true).catch(() => {}); }, 1500);

                    // Immediately dispatch Telegram Join Alert to Topic #216 for each newly joined miner!"""

if old_cnt_trigger in main_src:
    main_src = main_src.replace(old_cnt_trigger, new_cnt_trigger, 1)
    print("Added automatic drawer scrape trigger on clan size increase")

# C. Replace runBackgroundRosterSync with full scrapeMyClanDrawer + runBackgroundRosterSync
old_roster_ctrl = """// Strict Roster Controller (v1.5.7 Anti-Contamination Guard)
// Anchored strictly to Server API /api/nft-game/clan/get-my (Verified Clan Size: 7)
async function runBackgroundRosterSync() {
    if (mainWindow && mainWindow.webContents) {
        mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
    }
    return db.data.roster;
}"""

new_roster_ctrl = """// Strict In-Arena MY CLAN Drawer Roster Scraper (v1.5.11)
let isScrapingClanDrawer = false;

async function scrapeMyClanDrawer(forceOpen = false) {
    if (isScrapingClanDrawer) return db.data.roster;
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady || gameView.webContents.isLoading()) {
        return db.data.roster;
    }
    if (modalFirstSeenTime > 0) {
        // Do not open MY CLAN drawer while a Round Finished modal is waiting
        return db.data.roster;
    }

    isScrapingClanDrawer = true;
    try {
        const scraped = await gameView.webContents.executeJavaScript(String.raw`
            (async () => {
                try {
                    const url = window.location.pathname || '';
                    if (!url.includes('/miner-wars/mining')) {
                        return { skipped: true, reason: 'Not on arena mining screen' };
                    }

                    // Do not interfere if a round-finished modal is already open
                    const bodyUpper = (document.body?.innerText || '').toUpperCase();
                    if (bodyUpper.includes('ROUND FINISHED')) {
                        return { skipped: true, reason: 'Round finished modal open' };
                    }

                    const findDrawerScope = () => {
                        const panes = Array.from(document.querySelectorAll('.cdk-overlay-pane, [role="dialog"], [class*="drawer" i], [class*="modal" i]')).filter(el => {
                            const r = el.getBoundingClientRect();
                            const t = (el.innerText || '').toUpperCase();
                            return r.width > 200 && r.height > 200 && (t.includes('FINDING FREEDOM') || t.includes('MEMBERS') || t.includes('TH/S') || t.includes('TH'));
                        });
                        return panes.length > 0 ? panes[panes.length - 1] : null;
                    };

                    let scope = findDrawerScope();
                    let openedByUs = false;

                    if (!scope) {
                        const btns = Array.from(document.querySelectorAll('button, [role="button"], a, div, span'));
                        const myClanBtn = btns.find(el => {
                            if (el.children.length > 3) return false;
                            const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
                            return t === 'MY CLAN >' || t === 'MY CLAN' || t === 'MY CLAN>' || /^MY CLAN\s*>?$/i.test(t);
                        });
                        if (!myClanBtn) {
                            return { skipped: true, reason: 'MY CLAN button not found' };
                        }
                        try { myClanBtn.click(); } catch(e) {}
                        try { myClanBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}
                        openedByUs = true;

                        await new Promise(r => setTimeout(r, 1500));
                        scope = findDrawerScope();
                    }

                    if (!scope) {
                        if (openedByUs) {
                            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                        }
                        return { skipped: true, reason: 'My Clan drawer did not render' };
                    }

                    const members = {};
                    const harvestScope = () => {
                        const cards = Array.from(scope.querySelectorAll('div, section, tr, li, app-clan-member, gmt-clan-member, [class*="member" i], [class*="user" i]')).filter(el => {
                            const txt = (el.innerText || '').trim();
                            if (txt.length < 8 || txt.length > 320) return false;
                            if (!/\b[0-9,.]+\s*(TH|GH|PH)\b/i.test(txt)) return false;
                            const up = txt.toUpperCase();
                            if (up.includes('STATS FOR THE LAST') || up.includes('POWER SHARE') || up.includes('SCORE SHARE') || up.includes('FINDING FREEDOM') || up.includes('TOTAL POWER')) return false;
                            return el.children.length <= 12;
                        });

                        // Prefer innermost cards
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

                    if (openedByUs) {
                        const closeBtn = scope.querySelector('button[class*="back" i], button[class*="close" i], [aria-label*="close" i], [aria-label*="back" i]');
                        if (closeBtn) { try { closeBtn.click(); } catch(e) {} }
                        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                    }

                    Object.keys(members).forEach(k => delete members[k]._len);
                    return { ok: true, members };
                } catch(e) {
                    return { error: e.message };
                }
            })()
        `);

        if (scraped && scraped.ok && scraped.members) {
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

async function runBackgroundRosterSync() {
    if (Object.keys(db.data.roster || {}).length < (liveGameState.clanSize || 0)) {
        await scrapeMyClanDrawer(false);
    }
    if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
    }
    return db.data.roster;
}"""

if old_roster_ctrl in main_src:
    main_src = main_src.replace(old_roster_ctrl, new_roster_ctrl, 1)
    print("Implemented scrapeMyClanDrawer and updated runBackgroundRosterSync")
else:
    print("Warning: old_roster_ctrl not found in main.js")

# D. Update sync-roster-now IPC handler to run both API fetch and MY CLAN drawer scrape
old_sync_ipc = """    ipcMain.handle('sync-roster-now', async () => {
        try {
            logger.log('Roster', 'Syncing clan roster via GoMining official API...');
            const res = await fetchClanRoster();
            if (res && res.roster) {
                logger.log('Roster', `SUCCESS: Roster synchronized seamlessly (${Object.keys(res.roster).length} active members).`);
                if (mainWindow && mainWindow.webContents) {
                    mainWindow.webContents.send('dashboard-roster-updated', res.roster);
                }
                return { ok: true, roster: res.roster };
            }
            return { ok: true, roster: db.data.roster };
        } catch(e) {
            logger.log('Roster', `Roster sync notice: ${e.message}`);
            return { ok: true, roster: db.data.roster };
        }
    });"""

new_sync_ipc = """    ipcMain.handle('sync-roster-now', async () => {
        try {
            logger.log('Roster', 'Syncing clan roster via GoMining API & MY CLAN drawer...');
            await fetchClanRoster();
            const updated = await scrapeMyClanDrawer(true);
            if (mainWindow && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
                mainWindow.webContents.send('dashboard-roster-updated', updated);
            }
            return { ok: true, roster: updated };
        } catch(e) {
            logger.log('Roster', `Roster sync notice: ${e.message}`);
            return { ok: true, roster: db.data.roster };
        }
    });"""

if old_sync_ipc in main_src:
    main_src = main_src.replace(old_sync_ipc, new_sync_ipc, 1)
    print("Updated sync-roster-now IPC handler")
else:
    print("Warning: old_sync_ipc not found in main.js")

with open('src/main.js', 'w') as f:
    f.write(main_src)
