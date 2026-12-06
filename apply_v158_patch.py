import os, re, json

# 1. Bump package.json to v1.5.8
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.8'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.8")

# 2. Update clan_ledger.json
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
ledger['announcedMembers']['join_count_7'] = True  # Member 7 was announced earlier today
# join_count_8 is intentionally omitted so Member 8 triggers immediate Telegram broadcast upon boot!

with open('clan_ledger.json', 'w') as f:
    json.dump(ledger, f, indent=2)

print("Updated clan_ledger.json with pre-announced Member 7 and pending Member 8")

# 3. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Update version string in logger boot
main_src = main_src.replace("Finding Freedom Companion v1.5.7 started online", "Finding Freedom Companion v1.5.8 started online")

# Patch processClanRosterPayload countCandidates loop to trigger Telegram alert on size increase
old_count_snippet = """                if (parsedCnt !== liveGameState.clanSize) {
                    logger.log('Roster', `Server API confirmed Clan Size: ${liveGameState.clanSize} ➔ ${parsedCnt} miners.`);
                    liveGameState.clanSize = parsedCnt;
                }"""

new_count_snippet = """                if (parsedCnt > liveGameState.clanSize) {
                    const delta = parsedCnt - liveGameState.clanSize;
                    const prevSize = liveGameState.clanSize;
                    logger.log('Roster', `🎉 Clan Size increase confirmed via Server API: ${prevSize} ➔ ${parsedCnt} (+${delta} miner(s)).`);
                    liveGameState.clanSize = parsedCnt;

                    // Immediately dispatch Telegram Join Alert to Topic #216 for each newly joined miner!
                    for (let c = prevSize + 1; c <= parsedCnt; c++) {
                        const eventKey = `join_count_${c}`;
                        if (!db.data.announcedMembers[eventKey]) {
                            db.data.announcedMembers[eventKey] = true;
                            db.save();
                            const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                            const msg = db.renderTemplate('memberJoin', {
                                memberName: `Finding Freedom Miner #${c}`,
                                memberPower: "Active Hashrate",
                                memberEfficiency: "Optimized",
                                clanSize: String(c)
                            });
                            sendTelegramMessage(msg, dest);
                            logger.log('Roster', `🎉 SUCCESS: Dispatched New Member Join Alert for Clan Size #${c} to Topic #216.`);
                        }
                    }
                } else if (parsedCnt !== liveGameState.clanSize) {
                    logger.log('Roster', `Server API confirmed Clan Size: ${liveGameState.clanSize} ➔ ${parsedCnt} miners.`);
                    liveGameState.clanSize = parsedCnt;
                }"""

if old_count_snippet in main_src:
    main_src = main_src.replace(old_count_snippet, new_count_snippet, 1)
    print("Patched processClanRosterPayload count handler in main.js to fire Telegram alerts")
else:
    print("Warning: old_count_snippet not found in main.js")

# In sanitizeRosterOnBoot, initialize liveGameState.clanSize = 7 so that parsedCnt = 8 triggers join_count_8 immediately
old_sanitize_size = "liveGameState.clanSize = 7; // Authoritative clan size from GoMining Server API"
new_sanitize_size = "liveGameState.clanSize = 7; // Baseline prior to Miner 8 join alert"

if old_sanitize_size in main_src:
    main_src = main_src.replace(old_sanitize_size, new_sanitize_size, 1)
    print("Verified sanitizeRosterOnBoot size setting in main.js")

# In startApiPoller, also poll api/clan/index-v2
old_clan_poller = """        // 3. Poll clan/get-my every 25s (every 10 ticks) to track block wins and roster
        if (pollCounter % 10 === 0) {
            const postData = "{}";
            const reqClan = https.request({
                hostname: 'api.gomining.com',
                port: 443,
                path: '/api/nft-game/clan/get-my',
                method: 'POST',
                headers: {
                    'Authorization': liveBearerToken,
                    'Content-Type': 'application/json',
                    'Accept': 'application/json, text/plain, */*',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Content-Length': Buffer.byteLength(postData)
                }
            }, (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        const j = JSON.parse(body);
                        processClanRosterPayload(j);
                        logger.log('API-Listener', `Polled api.gomining.com/api/nft-game/clan/get-my (HTTP ${res.statusCode}) -> Clan Rank #${liveGameState.clanRank}, Division "${liveGameState.leagueName}"`);
                    } catch(e) {
                        if (res.statusCode !== 200) {
                            logger.log('API-Listener', `clan/get-my returned HTTP ${res.statusCode} (${body.slice(0, 100)})`);
                        }
                    }
                });
            });
            reqClan.on('error', (err) => {
                logger.log('API-Listener', `Network error polling clan/get-my: ${err.message}`);
            });
            reqClan.write(postData);
            reqClan.end();
        }"""

new_clan_poller = """        // 3. Poll clan/get-my every 25s (every 10 ticks) to track block wins and roster
        if (pollCounter % 10 === 0) {
            const postData = "{}";
            const reqClan = https.request({
                hostname: 'api.gomining.com',
                port: 443,
                path: '/api/nft-game/clan/get-my',
                method: 'POST',
                headers: {
                    'Authorization': liveBearerToken,
                    'Content-Type': 'application/json',
                    'Accept': 'application/json, text/plain, */*',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Content-Length': Buffer.byteLength(postData)
                }
            }, (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        const j = JSON.parse(body);
                        processClanRosterPayload(j);
                        logger.log('API-Listener', `Polled api.gomining.com/api/nft-game/clan/get-my (HTTP ${res.statusCode}) -> Clan Rank #${liveGameState.clanRank}, Division "${liveGameState.leagueName}"`);
                    } catch(e) {
                        if (res.statusCode !== 200) {
                            logger.log('API-Listener', `clan/get-my returned HTTP ${res.statusCode} (${body.slice(0, 100)})`);
                        }
                    }
                });
            });
            reqClan.on('error', (err) => {
                logger.log('API-Listener', `Network error polling clan/get-my: ${err.message}`);
            });
            reqClan.write(postData);
            reqClan.end();

            // Also poll api/clan/index-v2 for full clan profile & member data
            const reqClanV2 = https.request({
                hostname: 'api.gomining.com',
                port: 443,
                path: '/api/clan/index-v2',
                method: 'POST',
                headers: {
                    'Authorization': liveBearerToken,
                    'Content-Type': 'application/json',
                    'Accept': 'application/json, text/plain, */*',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Content-Length': Buffer.byteLength(postData)
                }
            }, (res) => {
                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        const j = JSON.parse(body);
                        processClanRosterPayload(j);
                    } catch(e) {}
                });
            });
            reqClanV2.on('error', () => {});
            reqClanV2.write(postData);
            reqClanV2.end();
        }"""

if old_clan_poller in main_src:
    main_src = main_src.replace(old_clan_poller, new_clan_poller, 1)
    print("Added clan/index-v2 poller to main.js")

with open('src/main.js', 'w') as f:
    f.write(main_src)
