import json

# 1. Bump package.json to v1.5.13
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.13'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.13")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. In handleApiResponse: never let API internal ID (>= 1.5M) overwrite the on-screen round card number (< 1.5M)
old_api_round = """    const detectedRound = extractRoundFromPayload(data);
    if (detectedRound && detectedRound !== liveGameState.roundNumber) {"""

new_api_round = """    const detectedRound = extractRoundFromPayload(data);
    // Retain the on-screen round card number (< 1.5M); do not overwrite it with internal API IDs (>= 1.5M)
    if (detectedRound && detectedRound !== liveGameState.roundNumber && !(detectedRound >= 1500000 && liveGameState.roundNumber > 0 && liveGameState.roundNumber < 1500000)) {"""

if old_api_round in main_src:
    main_src = main_src.replace(old_api_round, new_api_round, 1)
    print("Added on-screen round card retention guard in handleApiResponse")
else:
    print("Warning: old_api_round not found")

# B. In startTelemetryPoller: allow Visual DOM Inspection to always update to the on-screen round card number
old_dom_round = """            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging
            // Guard: Do not let DOM block-height (< 1.5M) overwrite API roundNumber (>= 1.5M)
            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber && !(liveGameState.roundNumber >= 1500000 && res.roundNumber < 1500000)) {"""

new_dom_round = """            // Always update roundNumber, clanRank, leagueName dynamically with Cause & Effect logging
            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber) {"""

if old_dom_round in main_src:
    main_src = main_src.replace(old_dom_round, new_dom_round, 1)
    print("Restored Visual DOM round card priority in startTelemetryPoller")
else:
    print("Warning: old_dom_round not found")

with open('src/main.js', 'w') as f:
    f.write(main_src)
