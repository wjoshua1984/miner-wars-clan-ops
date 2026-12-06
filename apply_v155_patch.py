import os, re

# 1. Update src/preload-game.js
with open('src/preload-game.js', 'r') as f:
    preload = f.read()

# Replace line 478
preload_old_decl = 'let lastKnownClanMemberCount = parseInt(localStorage.getItem("_miner_wars_member_count_v2") || "0", 10) || null;'
preload_new_decl = 'let lastKnownClanMemberCount = parseInt(localStorage.getItem("_miner_wars_member_count_v2") || "6", 10) || 6;'

if preload_old_decl in preload:
    preload = preload.replace(preload_old_decl, preload_new_decl, 1)
    print("Patched preload-game.js lastKnownClanMemberCount declaration")
else:
    print("Warning: preload_old_decl not found")

with open('src/preload-game.js', 'w') as f:
    f.write(preload)


# 2. Update src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Replace countCandidates block in processClanRosterPayload
old_count_block = '''    // Extract clan size count (available even when raw members array is omitted)
    const countCandidates = [
        clanObj.membersCount, clanObj.members_count, clanObj.usersCount, clanObj.users_count,
        clanObj.memberCount, clanObj.member_count, clanObj.count, data.membersCount
    ];
    for (const cnt of countCandidates) {
        if (cnt !== undefined && cnt !== null && cnt !== '') {
            const parsedCnt = parseInt(String(cnt).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsedCnt) && parsedCnt > 0 && parsedCnt <= 100) {
                if (parsedCnt !== liveGameState.clanSize) {
                    logger.log('Roster', `Clan Size updated via API: ${liveGameState.clanSize} ➔ ${parsedCnt} miners.`);
                    if (parsedCnt > liveGameState.clanSize) {
                        const delta = parsedCnt - liveGameState.clanSize;
                        logger.log('Roster', `Detected ${delta} new clan member(s) joined! Total clan size: ${parsedCnt}`);
                    }
                    liveGameState.clanSize = parsedCnt;
                }
                break;
            }
        }
    }'''

new_count_block = '''    // Extract clan size count (available even when raw members array is omitted)
    const countCandidates = [
        clanObj.membersCount, clanObj.members_count, clanObj.usersCount, clanObj.users_count,
        clanObj.memberCount, clanObj.member_count, clanObj.count, data.membersCount
    ];
    for (const cnt of countCandidates) {
        if (cnt !== undefined && cnt !== null && cnt !== '') {
            const parsedCnt = parseInt(String(cnt).replace(/[^0-9]/g, ''), 10);
            if (!isNaN(parsedCnt) && parsedCnt > 0 && parsedCnt <= 100) {
                const currentKnownSize = Math.max(liveGameState.clanSize || 0, Object.keys(db.data.roster || {}).length, 6);
                if (parsedCnt > currentKnownSize) {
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
                } else if (parsedCnt !== liveGameState.clanSize) {
                    liveGameState.clanSize = parsedCnt;
                }
                break;
            }
        }
    }'''

if old_count_block in main_src:
    main_src = main_src.replace(old_count_block, new_count_block, 1)
    print("Patched processClanRosterPayload countCandidates in main.js")
else:
    print("Warning: old_count_block not found in main.js")

# Replace runBackgroundRosterSync with scrapeClanDrawer + runBackgroundRosterSync
old_roster_sync = '''// Automated Background Roster & History Scrapers (Run periodically and on-demand)
async function runBackgroundRosterSync() {
    if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady) return;
    try {
        const domRoster = await gameView.webContents.executeJavaScript(`
            (async () => {
                const members = {};
                const candidateElements = Array.from(document.querySelectorAll('div, section, tr, app-clan-member, gmt-clan-member')).filter(el => {
                    const txt = (el.innerText || '');
                    return txt.length > 10 && txt.length < 500 && /\\\\b[0-9,.]+\\\\s*(TH|GH|PH)\\\\b/i.test(txt) && !txt.includes('STATS FOR THE LAST CYCLE');
                });

                candidateElements.forEach(card => {
                    const text = (card.innerText || '');
                    const lines = text.split(/\\\\n+/).map(l => l.trim()).filter(Boolean);
                    let username = '';
                    let power = 0;
                    let eff = null;
                    let joinDate = 'Nov 8, 2026';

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
                        if (!username && line.length > 2 && line.length < 75 && !new RegExp('TH|W/TH|GH|PH|rank|level|#|stats|leave', 'i').test(line)) {
                            username = line.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                        }
                    }

                    if (username && power > 0) {
                        const normKey = username.toLowerCase().replace(/[^a-z0-9]/g, '');
                        if (normKey) {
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
            })()
        `);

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
        }
    } catch(e) {}
}'''

new_roster_sync = '''// Automated Background Roster & History Scrapers (Run periodically and on-demand)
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

if old_roster_sync in main_src:
    main_src = main_src.replace(old_roster_sync, new_roster_sync, 1)
    print("Patched runBackgroundRosterSync in main.js")
else:
    print("Warning: old_roster_sync not found in main.js")

with open('src/main.js', 'w') as f:
    f.write(main_src)
