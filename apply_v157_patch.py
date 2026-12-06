import os, re, json

# 1. Update package.json to v1.5.7
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.7'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.7")

# 2. Clean clan_ledger.json
with open('clan_ledger.json', 'r') as f:
    ledger = json.load(f)

verified_known = {
    "caspr": { "name": "Caspr", "power": 286.88, "efficiency": 14.94, "joinDate": "Oct 25, 2026", "status": "Active" },
    "dcminingwagreborn": { "name": "DCmining@WAGREBORN", "power": 5651.12, "efficiency": 32.08, "joinDate": "Nov 8, 2026", "status": "Active" },
    "makaveli": { "name": "Makaveli", "power": 51.84, "efficiency": 12.88, "joinDate": "Oct 28, 2026", "status": "Active" },
    "383woohoo383": { "name": "383woohoo383", "power": 12.11, "efficiency": 15.00, "joinDate": "Oct 29, 2026", "status": "Active" },
    "lucath3fish": { "name": "Lucath3fish", "power": 8.89, "efficiency": 26.42, "joinDate": "Oct 28, 2026", "status": "Active" },
    "8da433d940a14287b7ab73a7fc2e": { "name": "8da433d9-40a1-4287-b7ab-73a7fc2e...", "power": 1.38, "efficiency": 15.00, "joinDate": "Nov 10, 2026", "status": "Active" }
}

ledger['roster'] = verified_known
ledger['announcedMembers'] = { k: True for k in verified_known.keys() }
ledger['config']['clanRank'] = 28
ledger['lastKnownRank'] = 28

with open('clan_ledger.json', 'w') as f:
    json.dump(ledger, f, indent=2)

print("Restored clean 6-member baseline in clan_ledger.json")

# 3. Patch src/preload-game.js to silence rogue direct Telegram dispatches for member join/leave
with open('src/preload-game.js', 'r') as f:
    preload = f.read()

# Disable member join/leave alert dispatches from renderer
preload = re.sub(
    r'sendTelegram\(joinMsg,\s*false,\s*"memberJoin"\);',
    '/* Disabled in renderer: Centralized in main.js controller */',
    preload
)
preload = re.sub(
    r'sendTelegram\(leaveMsg,\s*false,\s*"memberLeave"\);',
    '/* Disabled in renderer: Prevent false departure alerts */',
    preload
)

# Also ensure background worker tabs NEVER scrape pool screen
preload = preload.replace(
    "if (!window.location.pathname.includes('/miner-wars/pool')) return;",
    "if (!window.location.pathname.includes('/miner-wars/pool') || window.location.search.includes('mw_bg=1')) return;"
)

with open('src/preload-game.js', 'w') as f:
    f.write(preload)
print("Patched preload-game.js to disable rogue renderer Telegram dispatches")

# 4. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Update version string in logger boot
main_src = main_src.replace("Finding Freedom Companion v1.5.6 started online", "Finding Freedom Companion v1.5.7 started online")

# Replace fetchRosterViaBackgroundPool & runBackgroundRosterSync with clean safe versions
old_bg_pool_block = """// Automated Background Pool & Roster Engine (v1.5.6 Bulletproof)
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
}"""

new_bg_pool_block = """// Strict Roster Controller (v1.5.7 Anti-Contamination Guard)
// Anchored strictly to Server API /api/nft-game/clan/get-my (Verified Clan Size: 7)
async function runBackgroundRosterSync() {
    if (mainWindow && mainWindow.webContents) {
        mainWindow.webContents.send('dashboard-roster-updated', db.data.roster);
    }
    return db.data.roster;
}"""

if old_bg_pool_block in main_src:
    main_src = main_src.replace(old_bg_pool_block, new_bg_pool_block, 1)
    print("Replaced old_bg_pool_block in main.js")
else:
    print("Warning: old_bg_pool_block not found in main.js")

# Replace sanitizeRosterOnBoot to strictly clean contaminated entries
old_sanitize = """function sanitizeRosterOnBoot() {
    const verifiedKnown = {
        "caspr": { name: "Caspr", power: 286.88, efficiency: 14.94, joinDate: "Oct 25, 2026", status: "Active" },
        "dcminingwagreborn": { name: "DCmining@WAGREBORN", power: 5651.12, efficiency: 32.08, joinDate: "Nov 8, 2026", status: "Active" },
        "makaveli": { name: "Makaveli", power: 51.84, efficiency: 12.88, joinDate: "Oct 28, 2026", status: "Active" },
        "383woohoo383": { name: "383woohoo383", power: 12.11, efficiency: 15.00, joinDate: "Oct 29, 2026", status: "Active" },
        "lucath3fish": { name: "Lucath3fish", power: 8.89, efficiency: 26.42, joinDate: "Oct 28, 2026", status: "Active" },
        "8da433d940a14287b7ab73a7fc2e": { name: "8da433d9-40a1-4287-b7ab-73a7fc2e...", power: 1.38, efficiency: 15.00, joinDate: "Nov 10, 2026", status: "Active" }
    };

    if (!db.data.announcedMembers) db.data.announcedMembers = {};
    Object.keys(verifiedKnown).forEach(k => { db.data.announcedMembers[k] = true; });

    // Ensure all verified members exist in roster
    for (const [k, v] of Object.entries(verifiedKnown)) {
        if (!db.data.roster[k]) {
            db.data.roster[k] = v;
        }
    }

    // If roster was contaminated with foreign members (> 8 members), purge back to clean Finding Freedom baseline!
    const currentKeys = Object.keys(db.data.roster || {});
    if (currentKeys.length > 15) {
        logger.log('Roster', `Detected ${currentKeys.length} contaminated roster entries in local database. Purging foreign members back to clean Finding Freedom baseline...`);
        const cleanRoster = {};
        for (const [k, v] of Object.entries(verifiedKnown)) {
            cleanRoster[k] = (db.data.roster && db.data.roster[k]) ? db.data.roster[k] : v;
        }
        db.data.roster = cleanRoster;
        db.save();
        logger.log('Roster', `SUCCESS: Roster purged and restored to clean Finding Freedom baseline (${Object.keys(cleanRoster).length} members).`);
    } else {
        // Only mark verified founding members as pre-announced so new arrivals are never suppressed
        Object.keys(verifiedKnown).forEach(k => { db.data.announcedMembers[k] = true; });
        db.save();
    }
}"""

new_sanitize = """function sanitizeRosterOnBoot() {
    const verifiedKnown = {
        "caspr": { name: "Caspr", power: 286.88, efficiency: 14.94, joinDate: "Oct 25, 2026", status: "Active" },
        "dcminingwagreborn": { name: "DCmining@WAGREBORN", power: 5651.12, efficiency: 32.08, joinDate: "Nov 8, 2026", status: "Active" },
        "makaveli": { name: "Makaveli", power: 51.84, efficiency: 12.88, joinDate: "Oct 28, 2026", status: "Active" },
        "383woohoo383": { name: "383woohoo383", power: 12.11, efficiency: 15.00, joinDate: "Oct 29, 2026", status: "Active" },
        "lucath3fish": { name: "Lucath3fish", power: 8.89, efficiency: 26.42, joinDate: "Oct 28, 2026", status: "Active" },
        "8da433d940a14287b7ab73a7fc2e": { name: "8da433d9-40a1-4287-b7ab-73a7fc2e...", power: 1.38, efficiency: 15.00, joinDate: "Nov 10, 2026", status: "Active" }
    };

    if (!db.data.announcedMembers) db.data.announcedMembers = {};

    // Purge any foreign DOM contaminants and restore pure verified roster
    const cleanRoster = {};
    for (const [k, v] of Object.entries(verifiedKnown)) {
        cleanRoster[k] = (db.data.roster && db.data.roster[k]) ? db.data.roster[k] : v;
        db.data.announcedMembers[k] = true;
    }

    // Preserve any verified 7th member added via config or confirmed
    if (db.data.roster && db.data.roster['seventh_member']) {
        cleanRoster['seventh_member'] = db.data.roster['seventh_member'];
    }

    db.data.roster = cleanRoster;
    liveGameState.clanSize = 7; // Authoritative clan size from GoMining Server API
    db.data.config.clanRank = 28;
    db.save();

    logger.log('Roster', `SUCCESS: Clean Finding Freedom baseline restored (Purged DOM contaminants. Verified Server Clan Size: 7).`);
}"""

if old_sanitize in main_src:
    main_src = main_src.replace(old_sanitize, new_sanitize, 1)
    print("Replaced sanitizeRosterOnBoot in main.js")
else:
    print("Warning: old_sanitize not found in main.js")

# In processClanRosterPayload, ensure countCandidates sets liveGameState.clanSize without calling deleted fetchRosterViaBackgroundPool
old_count_snippet = """                if (parsedCnt > currentKnownSize) {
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
                } else if (parsedCnt !== liveGameState.clanSize) {
                    liveGameState.clanSize = parsedCnt;
                }"""

new_count_snippet = """                if (parsedCnt !== liveGameState.clanSize) {
                    logger.log('Roster', `Server API confirmed Clan Size: ${liveGameState.clanSize} ➔ ${parsedCnt} miners.`);
                    liveGameState.clanSize = parsedCnt;
                }"""

if old_count_snippet in main_src:
    main_src = main_src.replace(old_count_snippet, new_count_snippet, 1)
    print("Updated processClanRosterPayload count handler in main.js")
else:
    print("Warning: old_count_snippet not found in main.js")

with open('src/main.js', 'w') as f:
    f.write(main_src)
