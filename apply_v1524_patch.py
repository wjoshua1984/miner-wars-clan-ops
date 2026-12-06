import json, re

# 1. Bump package.json to v1.5.24
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.24'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.24")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Prefer API Round Number (>= 1,500,000) and prevent Bitcoin block height (< 1,500,000) from overwriting it
old_api_round = """    const detectedRound = extractRoundFromPayload(data);
    // Retain the on-screen round card number (< 1.5M); do not overwrite it with internal API IDs (>= 1.5M)
    if (detectedRound && detectedRound !== liveGameState.roundNumber && !(detectedRound >= 1500000 && liveGameState.roundNumber > 0 && liveGameState.roundNumber < 1500000)) {"""

new_api_round = """    const detectedRound = extractRoundFromPayload(data);
    // Prioritize API round number (>= 1.5M); ignore lower Bitcoin block heights (< 1.5M)
    if (detectedRound && detectedRound !== liveGameState.roundNumber && (detectedRound >= 1500000 || !liveGameState.roundNumber || liveGameState.roundNumber < 1500000)) {"""

if old_api_round in main_src:
    main_src = main_src.replace(old_api_round, new_api_round, 1)
    print("Restored API round number priority in handleApiResponse")

old_dom_round = """            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging
            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber) {"""

new_dom_round = """            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging
            // Do not let Bitcoin block height (< 1.5M) overwrite API round number (>= 1.5M)
            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber && !(liveGameState.roundNumber >= 1500000 && res.roundNumber < 1500000)) {"""

if old_dom_round in main_src:
    main_src = main_src.replace(old_dom_round, new_dom_round, 1)
    print("Prevented DOM block height from overwriting API round number")

# B. Fix getVerifiedWinningMember so unknown MVP does NOT falsely credit DCmining@WAGREBORN
old_mvp_fallback = """    if (!memberName && roster.length > 0) {
        const sorted = [...roster].sort((a, b) => (b.power || 0) - (a.power || 0));
        const pick = sorted[0];
        memberName = pick.name;
        memberPower = `${(pick.power || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TH/s`;
    }

    if (!memberName) {
        memberName = "DCmining@WAGREBORN";
        memberPower = "5,650.67 TH/s";
    }"""

new_mvp_fallback = """    if (!memberName) {
        memberName = "Finding Freedom Squad";
        memberPower = liveGameState.clanPower || "Verified in Arena";
    }"""

if old_mvp_fallback in main_src:
    main_src = main_src.replace(old_mvp_fallback, new_mvp_fallback, 1)
    print("Removed false DCmining@WAGREBORN fallback in getVerifiedWinningMember")

# C. Delay generic Clan/League blocksCount delta alerts by 8s so Modal Inspector / Round API wins the MVP lock first
old_league_vic = """                    for (let b = db.data.lastKnownClanBlocksWon + 1; b <= lBlocks; b++) {
                        triggerVictoryAlert({
                            roundNum: liveGameState.roundNumber,
                            totalBlocks: b,
                            eventKey: `block_count_${b}`,
                            source: 'Tournament Leaderboard Delta'
                        });
                    }"""

new_league_vic = """                    for (let b = db.data.lastKnownClanBlocksWon + 1; b <= lBlocks; b++) {
                        const targetBlock = b;
                        setTimeout(() => {
                            triggerVictoryAlert({
                                roundNum: liveGameState.roundNumber,
                                totalBlocks: targetBlock,
                                eventKey: `block_count_${targetBlock}`,
                                source: 'Tournament Leaderboard Delta'
                            });
                        }, 8000);
                    }"""

if old_league_vic in main_src:
    main_src = main_src.replace(old_league_vic, new_league_vic, 1)
    print("Added 8s MVP-priority delay to League Leaderboard victory delta")

old_clan_vic = """                    for (let b = db.data.lastKnownClanBlocksWon + 1; b <= parsed; b++) {
                        triggerVictoryAlert({
                            roundNum: liveGameState.roundNumber,
                            totalBlocks: b,
                            eventKey: `block_count_${b}`,
                            source: 'Clan Profile API'
                        });
                    }"""

new_clan_vic = """                    for (let b = db.data.lastKnownClanBlocksWon + 1; b <= parsed; b++) {
                        const targetBlock = b;
                        setTimeout(() => {
                            triggerVictoryAlert({
                                roundNum: liveGameState.roundNumber,
                                totalBlocks: targetBlock,
                                eventKey: `block_count_${targetBlock}`,
                                source: 'Clan Profile API'
                            });
                        }, 8000);
                    }"""

if old_clan_vic in main_src:
    main_src = main_src.replace(old_clan_vic, new_clan_vic, 1)
    print("Added 8s MVP-priority delay to Clan Profile victory delta")

# D. Improve Modal Inspector to prefer WINNING PLAYER line & liveGameState.roundNumber (>= 1.5M)
old_modal_mvp = """                                for (const name of ['Caspr', 'DCmining@WAGREBORN', 'Makaveli', '383woohoo383', 'Lucath3fish']) {
                                    if (scopeText.includes(name.toUpperCase()) || bodyText.includes(name.toUpperCase())) {
                                        mvpWinner = name;
                                        break;
                                    }
                                }"""

new_modal_mvp = """                                const wpExact = (searchScope.innerText || '').match(/winning\s*player[\s\n\r]+([^\n\r]+)/i);
                                if (wpExact && wpExact[1]) {
                                    const rawWp = wpExact[1].trim();
                                    if (rawWp && !/finding\s*freedom/i.test(rawWp)) {
                                        mvpWinner = rawWp.split(/\s+/)[0];
                                    }
                                }
                                if (!mvpWinner) {
                                    for (const name of ['Caspr', 'DCmining@WAGREBORN', 'Linseoo', 'Clayrubalcava4082', 'Makaveli', '383woohoo383', 'Lucath3fish']) {
                                        if (scopeText.includes(name.toUpperCase())) {
                                            mvpWinner = name;
                                            break;
                                        }
                                    }
                                }"""

if old_modal_mvp in main_src:
    main_src = main_src.replace(old_modal_mvp, new_modal_mvp, 1)
    print("Updated Modal Inspector to parse WINNING PLAYER from searchScope first")

old_modal_round_pass = "roundNum: res.detectedRound || liveGameState.roundNumber,"
new_modal_round_pass = "roundNum: (liveGameState.roundNumber >= 1500000 ? liveGameState.roundNumber : (res.detectedRound || liveGameState.roundNumber)),"
if old_modal_round_pass in main_src:
    main_src = main_src.replace(old_modal_round_pass, new_modal_round_pass, 1)
    print("Ensured Modal Inspector victory alert uses API round number (>= 1.5M)")

with open('src/main.js', 'w') as f:
    f.write(main_src)
