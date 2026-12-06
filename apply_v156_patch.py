import os, re, json

# 1. Bump package.json to 1.5.6
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.6'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.6")

# 2. Patch src/preload-game.js
with open('src/preload-game.js', 'r') as f:
    preload = f.read()

# Replace KNOWN_MEMBERS restriction
old_known = '''            const KNOWN_MEMBERS = [
                { match: /caspr/i, name: "Caspr" },
                { match: /makaveli/i, name: "Makaveli" },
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

                if (!matchedMember) return;'''

new_known = '''            const KNOWN_MEMBERS = [
                { match: /caspr/i, name: "Caspr" },
                { match: /dcmining/i, name: "DCmining@WAGREBORN" },
                { match: /makaveli/i, name: "Makaveli" },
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
                    const lines = cardText.split(/\\n+/).map(l => l.trim()).filter(Boolean);
                    for (const l of lines) {
                        if (l.length > 2 && l.length < 50 && !/TH|GH|PH|W\\/TH|J\\/TH|rank|level|#|stats|leave|finding freedom|my clan|power share|cycle/i.test(l)) {
                            matchedMember = l.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                            break;
                        }
                    }
                }

                if (!matchedMember) return;'''

if old_known in preload:
    preload = preload.replace(old_known, new_known, 1)
    print("Patched KNOWN_MEMBERS in preload-game.js")
else:
    print("Warning: old_known not found in preload-game.js")

# Replace targetCount in checkAndScrapePoolScreen
old_target = "const targetCount = 4;"
new_target = "const targetCount = 15;"
if old_target in preload:
    preload = preload.replace(old_target, new_target, 1)
    print("Patched targetCount to 15 in preload-game.js")

with open('src/preload-game.js', 'w') as f:
    f.write(preload)


# 3. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Update logger boot string to v1.5.6
main_src = main_src.replace("Finding Freedom Companion v1.5.4 started online", "Finding Freedom Companion v1.5.6 started online")
main_src = main_src.replace("Finding Freedom Companion v1.5.5 started online", "Finding Freedom Companion v1.5.6 started online")

# Add fetchRosterViaBackgroundPool and update runBackgroundRosterSync
old_scrape_drawer = '''// Automated Background Roster & History Scrapers (Run periodically and on-demand)
async function scrapeClanDrawer() {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady) return null;

    try {
        const domMembers = await gameView.webContents.executeJavaScript(`
            (async () => {
                const extractVisibleCards = () => {
                    const members = {};
                    const candidateElements = Array.from(document.querySelectorAll('div, section, tr, app-clan-member, gmt-clan-member, [class*="member-item" i], [class*="member-card" i], [class*="clan-user" i]')).filter(el => {
                        const txt = (el.innerText || '');
                        return txt.length > 10 && txt.length < 500 && /\\\\b[0-9,.]+\\\\s*(TH|GH|PH)\\\\b/i.test(txt) && !txt.includes('STATS FOR THE LAST CYCLE');
                    });

                    candidateElements.forEach(card => {
                        const text = (card.innerText || '');
                        const lines = text.split(/\\\\n+/).map(l => l.trim()).filter(Boolean);
                        let username = '';
                        let power = 0;
                        let eff = null;
                        let joinDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

                        for (const line of lines) {
                            const thMatch = line.match(/([0-9,.]+)\\\\s*(TH|GH|PH)/i);
                            if (thMatch && !power) {
                                let p = parseFloat(thMatch[1].replace(/,/g, ''));
                                if (thMatch[2].toUpperCase() === 'PH') p *= 1000;
                                if (thMatch[2].toUpperCase() === 'GH') p /= 1000;
                                if (p !== 359.64 && p !== 6012.22) power = p;
                            }
                            const effMatch = line.match(new RegExp('([0-9.]+)\\\\s*(W/TH|J/TH)', 'i'));
                            if (effMatch && !eff) eff = parseFloat(effMatch[1]);
                            const dateMatch = line.match(/\\\\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\\\s+\\\\d{1,2},\\\\s+\\\\d{4}\\\\b/i);
                            if (dateMatch) joinDate = dateMatch[0];
                            if (!username && line.length > 2 && line.length < 75 && !new RegExp('TH|W/TH|GH|PH|rank|level|#|stats|leave|my clan|members', 'i').test(line)) {
                                username = line.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                            }
                        }

                        if (username && power > 0) {
                            const normKey = username.toLowerCase().replace(/[^a-z0-9]/g, '');
                            if (normKey && !members[normKey]) {
                                members[normKey] = {
                                    name: username,
                                    power: power,
                                    efficiency: eff,
                                    joinDate: joinDate,
                                    status: "Active"
                                };
                            }
                        }
                    });
                    return members;
                };

                let found = extractVisibleCards();
                if (Object.keys(found).length >= 6) {
                    return found;
                }

                // If not currently visible, click MY CLAN trigger to open the clan drawer
                const candidateButtons = Array.from(document.querySelectorAll('button, [role="button"], a, div, span'));
                const clanBtn = candidateButtons.find(el => {
                    const t = (el.innerText || el.textContent || '').trim().toUpperCase();
                    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                    const cls = (el.className || '').toLowerCase();
                    return t === 'MY CLAN >' || t === 'MY CLAN' || t.startsWith('MY CLAN') || t === 'CLAN >' || t === 'CLAN' || aria.includes('my-clan') || cls.includes('clan-btn') || cls.includes('clanbtn');
                });

                if (clanBtn) {
                    try { clanBtn.click(); } catch(e) {}
                    try { clanBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}

                    // Wait 1200ms for clan drawer to render
                    await new Promise(r => setTimeout(r, 1200));

                    // Progressive scroll down to reveal all members
                    for (let s = 0; s < 3; s++) {
                        const newCards = extractVisibleCards();
                        Object.assign(found, newCards);
                        const scrollables = document.querySelectorAll('div, section, main, [class*="drawer" i], [class*="clan" i]');
                        scrollables.forEach(el => {
                            if (el.scrollHeight > el.clientHeight && el.clientHeight > 100) el.scrollTop += 450;
                        });
                        await new Promise(r => setTimeout(r, 250));
                    }
                    Object.assign(found, extractVisibleCards());

                    // Close clan drawer cleanly
                    const closeBtn = document.querySelector('button[class*="back" i], [class*="back-btn" i], [aria-label*="back" i], [aria-label*="close" i]');
                    if (closeBtn) closeBtn.click();
                    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
                }

                return found;
            })()
        `);
        return domMembers;
    } catch(e) {
        return null;
    }
}

async function runBackgroundRosterSync() {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady) return {};
    try {
        const domRoster = await scrapeClanDrawer();
        if (domRoster && Object.keys(domRoster).length > 0) {
            const newlyJoinedFromDom = [];
            for (const [k, m] of Object.entries(domRoster)) {
                const isNew = !db.data.roster[k] && !db.data.announcedMembers[k];
                if (isNew) {
                    newlyJoinedFromDom.push(m);
                }
                db.data.roster[k] = { ...m, joinDate: db.data.roster[k]?.joinDate || m.joinDate || "Active" };
            }
            liveGameState.clanSize = Object.keys(db.data.roster).length;
            let tot = 0;
            Object.values(db.data.roster).forEach(m => tot += (m.power || 0));
            liveGameState.clanPower = `${tot.toFixed(2)} TH/s`;
            db.save();

            // Announce any new members identified on screen
            for (const nm of newlyJoinedFromDom) {
                const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (!db.data.announcedMembers[normKey]) {
                    db.data.announcedMembers[normKey] = true;
                    db.save();
                    const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                    const msg = db.renderTemplate('memberJoin', {
                        memberName: nm.name,
                        memberPower: `${nm.power.toFixed(2)} TH/s`,
                        memberEfficiency: nm.efficiency ? `${nm.efficiency.toFixed(2)} W/TH` : 'Optimized',
                        clanSize: liveGameState.clanSize
                    });
                    sendTelegramMessage(msg, dest);
                    logger.log('Roster', `🎉 SUCCESS: Dispatched New Member Join Alert via DOM Watcher for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
                }
            }

            if (mainWindow && mainWindow.webContents) {
                mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
            }
            return domRoster;
        }
    } catch(e) {}
    return {};
}'''

new_scrape_drawer = '''// Automated Background Pool & Roster Engine (v1.5.6 Bulletproof)
let isBackgroundPoolSyncing = false;

async function fetchRosterViaBackgroundPool() {
    if (isBackgroundPoolSyncing) return null;
    isBackgroundPoolSyncing = true;

    return new Promise((resolve) => {
        try {
            const sess = gameView ? gameView.webContents.session : (mainWindow ? mainWindow.webContents.session : null);
            const helper = new BrowserWindow({
                width: 1360,
                height: 960,
                show: false,
                webPreferences: {
                    session: sess,
                    preload: path.join(__dirname, 'preload-game.js'),
                    nodeIntegration: false,
                    contextIsolation: false
                }
            });

            let completed = false;
            const finish = (result) => {
                if (completed) return;
                completed = true;
                isBackgroundPoolSyncing = false;
                try { helper.destroy(); } catch(e) {}
                resolve(result);
            };

            const timer = setTimeout(() => finish(null), 15000);

            helper.webContents.on('did-finish-load', () => {
                setTimeout(async () => {
                    try {
                        const harvested = await helper.webContents.executeJavaScript(`
                            (async () => {
                                const members = {};
                                const extractFromPage = () => {
                                    const elements = Array.from(document.querySelectorAll('div, section, tr, app-clan-member, gmt-clan-member, [class*="member-card" i], [class*="member" i], [class*="clan-user" i]'));
                                    elements.forEach(el => {
                                        const txt = el.innerText || '';
                                        if (txt.length < 10 || txt.length > 500) return;
                                        if (txt.includes('STATS FOR THE LAST CYCLE') || txt.includes('Power share') || txt.includes('Score share')) return;

                                        const lines = txt.split(/\\\\n+/).map(l => l.trim()).filter(Boolean);
                                        let name = '';
                                        let power = 0;
                                        let eff = null;

                                        for (const l of lines) {
                                            const m = l.match(/([0-9,.]+)\\\\s*(TH|GH|PH)(\\\\/s)?\\\\b/i);
                                            if (m && !power) {
                                                let p = parseFloat(m[1].replace(/,/g, ''));
                                                if (m[2].toUpperCase() === 'PH') p *= 1000;
                                                if (m[2].toUpperCase() === 'GH') p /= 1000;
                                                if (p !== 359.64 && p !== 6012.22) power = p;
                                            }
                                            const em = l.match(/([0-9.]+)\\\\s*(W\\\\/TH|J\\\\/TH)/i);
                                            if (em && !eff) eff = parseFloat(em[1]);
                                            if (!name && l.length > 2 && l.length < 50 && !/TH|GH|PH|W\\\\/TH|J\\\\/TH|rank|level|#|stats|leave|finding freedom|my clan|power share|cycle/i.test(l)) {
                                                name = l.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                                            }
                                        }

                                        if (name && power > 0) {
                                            const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
                                            if (k && !members[k]) {
                                                members[k] = { name, power, efficiency: eff, status: "Active" };
                                            }
                                        }
                                    });
                                };

                                for (let step = 0; step < 5; step++) {
                                    extractFromPage();
                                    window.scrollBy({ top: 600, behavior: 'instant' });
                                    const scrollables = document.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport');
                                    scrollables.forEach(s => {
                                        if (s.scrollHeight > s.clientHeight) s.scrollTop += 600;
                                    });
                                    await new Promise(r => setTimeout(r, 400));
                                }
                                extractFromPage();
                                return members;
                            })()
                        `);
                        clearTimeout(timer);
                        finish(harvested);
                    } catch(err) {
                        clearTimeout(timer);
                        finish(null);
                    }
                }, 2500);
            });

            helper.loadURL('https://app.gomining.com/miner-wars/pool/47806?mw_bg=1');
        } catch(e) {
            isBackgroundPoolSyncing = false;
            resolve(null);
        }
    });
}

async function runBackgroundRosterSync() {
    try {
        const domRoster = await fetchRosterViaBackgroundPool();
        if (domRoster && Object.keys(domRoster).length > 0) {
            const newlyJoinedFromDom = [];
            for (const [k, m] of Object.entries(domRoster)) {
                const isNew = !db.data.roster[k] && !db.data.announcedMembers[k];
                if (isNew) {
                    newlyJoinedFromDom.push(m);
                }
                db.data.roster[k] = { ...m, joinDate: db.data.roster[k]?.joinDate || m.joinDate || "Active" };
            }
            liveGameState.clanSize = Object.keys(db.data.roster).length;
            let tot = 0;
            Object.values(db.data.roster).forEach(m => tot += (m.power || 0));
            liveGameState.clanPower = `${tot.toFixed(2)} TH/s`;
            db.save();

            // Announce any new members identified via background pool engine
            for (const nm of newlyJoinedFromDom) {
                const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (!db.data.announcedMembers[normKey]) {
                    db.data.announcedMembers[normKey] = true;
                    db.save();
                    const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                    const msg = db.renderTemplate('memberJoin', {
                        memberName: nm.name,
                        memberPower: `${nm.power.toFixed(2)} TH/s`,
                        memberEfficiency: nm.efficiency ? `${nm.efficiency.toFixed(2)} W/TH` : 'Optimized',
                        clanSize: liveGameState.clanSize
                    });
                    sendTelegramMessage(msg, dest);
                    logger.log('Roster', `🎉 SUCCESS: Dispatched Personalized New Member Join Alert for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
                }
            }

            if (mainWindow && mainWindow.webContents) {
                mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
            }
            return domRoster;
        }
    } catch(e) {}
    return {};
}'''

if old_scrape_drawer in main_src:
    main_src = main_src.replace(old_scrape_drawer, new_scrape_drawer, 1)
    print("Patched fetchRosterViaBackgroundPool in main.js")
else:
    print("Warning: old_scrape_drawer not found in main.js")

# Update countCandidates in processClanRosterPayload to wait for background pool discovery
old_api_count = '''                if (parsedCnt > currentKnownSize) {
                    const delta = parsedCnt - currentKnownSize;
                    logger.log('Roster', `Clan Size increase detected via Server API: ${currentKnownSize} ➔ ${parsedCnt} (+${delta} miner(s)). Triggering immediate roster drawer discovery...`);
                    liveGameState.clanSize = parsedCnt;

                    // Immediately trigger visual drawer scrape to discover the new member's name and hashrate!
                    runBackgroundRosterSync().then(() => {
                        // If drawer scrape announced them with specific names, unannounced will be resolved.
                        // If no individual name was scraped within 4s, fire guaranteed fallback alert to Topic #216!
                        const eventKey = `join_count_${parsedCnt}`;
                        const announcedCount = Object.keys(db.data.announcedMembers || {}).filter(k => !k.startsWith('join_count_')).length;
                        if (parsedCnt > announcedCount && !db.data.announcedMembers[eventKey]) {
                            db.data.announcedMembers[eventKey] = true;
                            db.save();
                            const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                            const msg = db.renderTemplate('memberJoin', {
                                memberName: "New Clan Member",
                                memberPower: "Active Miner",
                                memberEfficiency: "Optimized",
                                clanSize: parsedCnt
                            });
                            sendTelegramMessage(msg, dest);
                            logger.log('Roster', `🎉 SUCCESS: Dispatched Guaranteed New Member Join Alert for Clan Size ${parsedCnt} to Topic #216.`);
                        }
                    }).catch(() => {});
                }'''

new_api_count = '''                if (parsedCnt > currentKnownSize) {
                    const delta = parsedCnt - currentKnownSize;
                    logger.log('Roster', `Clan Size increase detected via Server API: ${currentKnownSize} ➔ ${parsedCnt} (+${delta} miner(s)). Launching background pool discovery...`);
                    liveGameState.clanSize = parsedCnt;

                    // Immediately trigger background pool helper window to extract player's actual name and hashrate!
                    fetchRosterViaBackgroundPool().then((poolRoster) => {
                        if (poolRoster && Object.keys(poolRoster).length > 0) {
                            runBackgroundRosterSync();
                        } else {
                            // Fallback after 12s if background pool view could not load
                            const eventKey = `join_count_${parsedCnt}`;
                            const announcedCount = Object.keys(db.data.announcedMembers || {}).filter(k => !k.startsWith('join_count_')).length;
                            if (parsedCnt > announcedCount && !db.data.announcedMembers[eventKey]) {
                                db.data.announcedMembers[eventKey] = true;
                                db.save();
                                const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                                const msg = db.renderTemplate('memberJoin', {
                                    memberName: "New Clan Member",
                                    memberPower: "Active Miner",
                                    memberEfficiency: "Optimized",
                                    clanSize: parsedCnt
                                });
                                sendTelegramMessage(msg, dest);
                                logger.log('Roster', `Dispatched Fallback Join Alert for Clan Size ${parsedCnt} to Topic #216.`);
                            }
                        }
                    }).catch(() => {});
                }'''

if old_api_count in main_src:
    main_src = main_src.replace(old_api_count, new_api_count, 1)
    print("Patched processClanRosterPayload in main.js")
else:
    print("Warning: old_api_count not found in main.js")

# Also add sync-roster-now IPC handler if not present
if "ipcMain.handle('sync-roster-now'" not in main_src:
    main_src = main_src.replace("ipcMain.handle('get-roster', () => db.data.roster);", """ipcMain.handle('get-roster', () => db.data.roster);
    ipcMain.handle('sync-roster-now', async () => {
        logger.log('Roster', 'User triggered manual Roster Sync from Dashboard. Launching background pool discovery...');
        const result = await runBackgroundRosterSync();
        return { ok: true, roster: db.data.roster };
    });""")
    print("Added sync-roster-now IPC handler")

with open('src/main.js', 'w') as f:
    f.write(main_src)
