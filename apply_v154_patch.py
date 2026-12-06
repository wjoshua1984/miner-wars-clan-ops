import re

# ==========================================
# 1. UPDATE package.json
# ==========================================
with open('package.json', 'r', encoding='utf-8') as f:
    pkg = f.read()

pkg = pkg.replace('"version": "1.5.3"', '"version": "1.5.4"')
pkg = pkg.replace('Finding Freedom Desktop Companion v1.5.3 - Personal Block Win Sniffer (You Won / Your Miner Found Block), Per-Member Block Counter Delta Watcher, and Caspr MVP Attribution.',
                  'Finding Freedom Desktop Companion v1.5.4 - Dual-Engine Member Join Watcher (API + DOM), Clean Template Substitution, and Zero-Suppression Startup Roster Auditor.')
with open('package.json', 'w', encoding='utf-8') as f:
    f.write(pkg)
print("Updated package.json to v1.5.4")

# ==========================================
# 2. UPDATE src/logger.js
# ==========================================
with open('src/logger.js', 'r', encoding='utf-8') as f:
    logger = f.read()

logger = logger.replace('Operational Event & Activity Logger (v1.5.3)', 'Operational Event & Activity Logger (v1.5.4)')
logger = logger.replace('Finding Freedom Companion v1.5.3 started online', 'Finding Freedom Companion v1.5.4 started online')
with open('src/logger.js', 'w', encoding='utf-8') as f:
    f.write(logger)
print("Updated src/logger.js to v1.5.4")

# ==========================================
# 3. UPDATE src/main.js
# ==========================================
with open('src/main.js', 'r', encoding='utf-8') as f:
    main = f.read()

# 3A. Version log
main = main.replace('Finding Freedom Clan Companion v1.5.3 online and operational.', 'Finding Freedom Clan Companion v1.5.4 online and operational.')

# 3B. In sanitizeRosterOnBoot, DO NOT blindly mark all keys in db.data.roster as announced
sanitize_old = '''    const currentKeys = Object.keys(db.data.roster || {});
    if (currentKeys.length > 8) {
        logger.log('Roster', `Detected ${currentKeys.length} contaminated roster entries in local database. Purging foreign members back to clean Finding Freedom baseline...`);
        const cleanRoster = {};
        for (const [k, v] of Object.entries(verifiedKnown)) {
            cleanRoster[k] = (db.data.roster && db.data.roster[k]) ? db.data.roster[k] : v;
        }
        db.data.roster = cleanRoster;
        db.save();
        logger.log('Roster', `SUCCESS: Roster purged and restored to clean Finding Freedom baseline (${Object.keys(cleanRoster).length} members).`);
    } else {
        currentKeys.forEach(k => { db.data.announcedMembers[k] = true; });
        db.save();
    }'''

sanitize_new = '''    const currentKeys = Object.keys(db.data.roster || {});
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
    }'''

main = main.replace(sanitize_old, sanitize_new)

# 3C. In processClanRosterPayload, check memberCount delta even if rawMembers is omitted, and use db.renderTemplate for memberJoin
member_join_dispatch_old = '''        // Announce New Clan Members to Topic #216 ONLY if 1 or 2 members joined
        // If more than 2 appear at once, it's a bulk sync/cache rebuild, NEVER broadcast!
        if (newMembersDetected.length > 0 && newMembersDetected.length <= 2) {
            for (const nm of newMembersDetected) {
                const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (!db.data.announcedMembers[normKey]) {
                    db.data.announcedMembers[normKey] = true;
                    db.save();
                    const tmpl = db.data.config.templates.memberJoin;
                    const dest = db.data.config.templateDestinations?.memberJoin || "minerWarsUpdates";
                    const msg = tmpl
                        .replace(/\\{clanName\\}/g, db.data.config.clanName)
                        .replace(/\\{memberName\\}/g, nm.name)
                        .replace(/\\{memberPower\\}/g, `${nm.power.toFixed(2)} TH/s`)
                        .replace(/\\{memberEfficiency\\}/g, nm.efficiency ? `${nm.efficiency.toFixed(2)} W/TH` : 'Optimized')
                        .replace(/\\{clanSize\\}/g, String(liveGameState.clanSize));
                    sendTelegramMessage(msg, dest);
                    logger.log('Roster', `Dispatched New Member Join Alert for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
                }
            }
        } else if (newMembersDetected.length > 2) {
            for (const nm of newMembersDetected) {
                const normKey = nm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                db.data.announcedMembers[normKey] = true;
            }
            db.save();
            logger.log('Roster', `Synchronized ${newMembersDetected.length} roster members without Telegram broadcast.`);
        }'''

member_join_dispatch_new = '''        // Announce New Clan Members to Topic #216
        for (const nm of newMembersDetected) {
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
                logger.log('Roster', `🎉 SUCCESS: Dispatched New Member Join Alert for ${nm.name} (${nm.power.toFixed(2)} TH/s). Clan size: ${liveGameState.clanSize}`);
            }
        }'''

main = main.replace(member_join_dispatch_old, member_join_dispatch_new)

# 3D. In processClanRosterPayload, track clan size even if rawMembers is empty
clan_size_check_old = '''    const rawMembers = extractMembersFromClanData(data);
    if (!rawMembers || !rawMembers.length) return null;'''

clan_size_check_new = '''    // Extract clan size count (available even when raw members array is omitted)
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
    }

    const rawMembers = extractMembersFromClanData(data);
    if (!rawMembers || !rawMembers.length) return null;'''

main = main.replace(clan_size_check_old, clan_size_check_new)

# 3E. In runBackgroundRosterSync, detect and alert new members directly from DOM cards!
dom_sync_old = '''        if (domRoster && Object.keys(domRoster).length > 0) {
                logger.log('Roster', `Pool scrape complete: ${Object.keys(domRoster).length} member(s) verified active.`);
            for (const [k, m] of Object.entries(domRoster)) {
                db.data.roster[k] = { ...m, joinDate: db.data.roster[k]?.joinDate || m.joinDate || "Active" };
            }
            liveGameState.clanSize = Object.keys(db.data.roster).length;
            let tot = 0;
            Object.values(db.data.roster).forEach(m => tot += (m.power || 0));
            liveGameState.clanPower = `${tot.toFixed(2)} TH/s`;
            db.save();'''

dom_sync_new = '''        if (domRoster && Object.keys(domRoster).length > 0) {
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
            }'''

main = main.replace(dom_sync_old, dom_sync_new)

with open('src/main.js', 'w', encoding='utf-8') as f:
    f.write(main)
print("Updated src/main.js to v1.5.4")
