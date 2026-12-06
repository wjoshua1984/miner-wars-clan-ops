import json

# 1. Bump package.json to v1.5.21
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.21'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.21")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Stop sanitizeRosterOnBoot from re-injecting departed founding members on every boot
old_sanitize = """    // Purge any foreign DOM contaminants and restore pure verified roster
    const cleanRoster = {};
    for (const [k, v] of Object.entries(verifiedKnown)) {
        cleanRoster[k] = (db.data.roster && db.data.roster[k]) ? db.data.roster[k] : v;
        db.data.announcedMembers[k] = true;
    }

    // Preserve all previously scraped valid members (up to 35) across reboots
    if (db.data.roster && Object.keys(db.data.roster).length <= 35) {
        for (const [k, v] of Object.entries(db.data.roster)) {
            if (!cleanRoster[k] && v && v.name) {
                cleanRoster[k] = v;
            }
        }
    }

    db.data.roster = cleanRoster;
    liveGameState.clanSize = 7; // Baseline prior to Miner 8 join alert
    db.data.config.clanRank = 28;
    db.save();

    logger.log('Roster', `SUCCESS: Clean Finding Freedom baseline restored (Purged DOM contaminants. Verified Server Clan Size: 7).`);"""

new_sanitize = """    // Only seed verifiedKnown if roster is completely empty; otherwise preserve live reconciled roster (so departed members stay removed)
    const existingKeys = Object.keys(db.data.roster || {});
    if (existingKeys.length === 0 || existingKeys.length > 35) {
        const cleanRoster = {};
        for (const [k, v] of Object.entries(verifiedKnown)) {
            cleanRoster[k] = (db.data.roster && db.data.roster[k]) ? db.data.roster[k] : v;
            db.data.announcedMembers[k] = true;
        }
        db.data.roster = cleanRoster;
        db.save();
        logger.log('Roster', `SUCCESS: Clean Finding Freedom baseline initialized (${Object.keys(cleanRoster).length} members).`);
    } else {
        liveGameState.clanSize = Math.max(liveGameState.clanSize || 0, existingKeys.length);
        logger.log('Roster', `Preserved live clan roster on boot (${existingKeys.length} members).`);
    }"""

if old_sanitize in main_src:
    main_src = main_src.replace(old_sanitize, new_sanitize, 1)
    print("Updated sanitizeRosterOnBoot to not re-inject departed members")
else:
    print("Warning: old_sanitize not found")

# B. Wire memberUpgrade detection & Telegram alert into scrapeMyClanDrawer
old_reconcile_loop = """                const newlyJoined = [];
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
                }"""

new_reconcile_loop = """                const newlyJoined = [];
                const departed = [];
                const upgradesDetected = [];
                const reconciledRoster = {};
                let totalTH = 0;

                for (const [k, m] of Object.entries(scraped.members)) {
                    const existing = db.data.roster[k];
                    if (!existing && !db.data.announcedMembers[k]) {
                        newlyJoined.push(m);
                    } else if (existing && existing.power > 0 && m.power > existing.power + 0.05) {
                        upgradesDetected.push({
                            member: m.name,
                            oldPower: existing.power,
                            newPower: m.power,
                            diff: parseFloat((m.power - existing.power).toFixed(2)),
                            oldEff: existing.efficiency,
                            newEff: m.efficiency
                        });
                    }
                    reconciledRoster[k] = {
                        ...m,
                        joinDate: existing?.joinDate || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    };
                    totalTH += (m.power || 0);
                }"""

if old_reconcile_loop in main_src:
    main_src = main_src.replace(old_reconcile_loop, new_reconcile_loop, 1)
    print("Added upgrade detection to scrapeMyClanDrawer reconciliation loop")
else:
    print("Warning: old_reconcile_loop not found")

old_after_join = """                // 4. Dispatch Departure alerts (capped at <= 2 to prevent false mass-departure spam)"""
new_after_join = """                // 3b. Dispatch Member Upgrade alerts
                for (const u of upgradesDetected) {
                    db.recordMemberUpgrade(u.member, u.oldPower, u.newPower, u.oldEff, u.newEff);
                    const dest = db.data.config.templateDestinations?.memberUpgrade || "minerWarsUpdates";
                    const details = `⚡ <b>Hashrate Boost:</b> ${u.oldPower} TH ➔ <b>${u.newPower} TH</b> (+${u.diff} TH/s)`;
                    const msg = db.renderTemplate('memberUpgrade', {
                        memberName: u.member,
                        upgradeDetails: details
                    });
                    sendTelegramMessage(msg, dest);
                    logger.log('Roster', `🚀 SUCCESS: Dispatched Member Upgrade Alert for ${u.member} (+${u.diff} TH/s) to Topic #216.`);
                }

                // 4. Dispatch Departure alerts (capped at <= 2 to prevent false mass-departure spam)"""

if old_after_join in main_src:
    main_src = main_src.replace(old_after_join, new_after_join, 1)
    print("Added memberUpgrade Telegram dispatcher in scrapeMyClanDrawer")
else:
    print("Warning: old_after_join not found")

with open('src/main.js', 'w') as f:
    f.write(main_src)
