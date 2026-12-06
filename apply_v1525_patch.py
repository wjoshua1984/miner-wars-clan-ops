import json

# 1. Bump package.json to v1.5.25
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.25'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.25")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Strictly cap extractRoundFromPayload to < 1,450,000 and exclude roundId/round_id
main_src = main_src.replace(
    "const directKeys = ['round', 'roundNumber', 'round_number', 'number', 'roundIndex', 'roundId', 'round_id'];",
    "const directKeys = ['round', 'roundNumber', 'round_number', 'number', 'roundIndex'];"
)
main_src = main_src.replace(
    "parsed >= 850000 && parsed <= 3000000",
    "parsed >= 850000 && parsed < 1450000"
)

# B. Cap DOM_SCANNER_SCRIPT round checks to < 1,450,000 (removing 50000000)
main_src = main_src.replace("< 50000000", "< 1450000")

# C. Remove >= 1,500,000 priority guards so Visual DOM round card (< 1.45M) is always used
old_api_round = "    // Prioritize API round number (>= 1.5M); ignore lower Bitcoin block heights (< 1.5M)\n    if (detectedRound && detectedRound !== liveGameState.roundNumber && (detectedRound >= 1500000 || !liveGameState.roundNumber || liveGameState.roundNumber < 1500000)) {"
new_api_round = "    if (detectedRound && detectedRound !== liveGameState.roundNumber && detectedRound < 1450000) {"
if old_api_round in main_src:
    main_src = main_src.replace(old_api_round, new_api_round, 1)
    print("Removed >= 1.5M guard in handleApiResponse")

old_dom_round = "            // Do not let Bitcoin block height (< 1.5M) overwrite API round number (>= 1.5M)\n            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber && !(liveGameState.roundNumber >= 1500000 && res.roundNumber < 1500000)) {"
new_dom_round = "            if (res.roundNumber && res.roundNumber !== liveGameState.roundNumber && res.roundNumber < 1450000) {"
if old_dom_round in main_src:
    main_src = main_src.replace(old_dom_round, new_dom_round, 1)
    print("Restored unconditional visual round card priority in startTelemetryPoller")

old_modal_pass = "roundNum: (liveGameState.roundNumber >= 1500000 ? liveGameState.roundNumber : (res.detectedRound || liveGameState.roundNumber)),"
new_modal_pass = "roundNum: (res.detectedRound && res.detectedRound < 1450000 ? res.detectedRound : liveGameState.roundNumber),"
if old_modal_pass in main_src:
    main_src = main_src.replace(old_modal_pass, new_modal_pass, 1)
    print("Updated Modal Inspector to use visual round card number")

# D. Add synchronous 60-second global victory lock inside triggerVictoryAlert
old_vic_start = """// Centralized Victory Alert Dispatcher with Dual Fail-Safe Deduplication
async function triggerVictoryAlert(details = {}) {
    const isTest = !!details.forceTest;
    const roundNum = details.roundNum || liveGameState.roundNumber;
    const eventKey = isTest ? `test_victory_${Date.now()}` : (details.eventKey || (details.totalBlocks ? `block_count_${details.totalBlocks}` : (roundNum ? `round_${roundNum}` : `time_${Date.now()}`)));

    if (!isTest) {
        if (db.hasAlertedVictory(eventKey)) {"""

new_vic_start = """// Centralized Victory Alert Dispatcher with Dual Fail-Safe Deduplication
let lastVictoryAlertTimestamp = 0;

async function triggerVictoryAlert(details = {}) {
    const isTest = !!details.forceTest;
    const roundNum = (details.roundNum && details.roundNum < 1450000) ? details.roundNum : liveGameState.roundNumber;
    const eventKey = isTest ? `test_victory_${Date.now()}` : (details.eventKey || (details.totalBlocks ? `block_count_${details.totalBlocks}` : (roundNum ? `round_${roundNum}` : `time_${Date.now()}`)));

    if (!isTest) {
        // Synchronous 60-second global lock: strictly 1 Telegram victory alert per block win
        if (Date.now() - lastVictoryAlertTimestamp < 60000) {
            logger.log('Victory', `Victory already alerted within 60s window (${details.source || 'Engine'}), skipping duplicate.`);
            return;
        }
        if (db.hasAlertedVictory(eventKey)) {"""

if old_vic_start in main_src:
    main_src = main_src.replace(old_vic_start, new_vic_start, 1)
    # Set lastVictoryAlertTimestamp = Date.now() synchronously right before db.recordAlertedVictory(eventKey)
    main_src = main_src.replace(
        "        db.recordAlertedVictory(eventKey);",
        "        lastVictoryAlertTimestamp = Date.now();\n        db.recordAlertedVictory(eventKey);",
        1
    )
    print("Added synchronous 60s global victory lock to triggerVictoryAlert")
else:
    print("Warning: old_vic_start not found")

with open('src/main.js', 'w') as f:
    f.write(main_src)
