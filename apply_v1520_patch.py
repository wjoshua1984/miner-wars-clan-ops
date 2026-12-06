import json

# 1. Bump package.json to v1.5.20
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.20'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.20")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

old_mult_fn = """async function checkAndTriggerMultiplierAlert(roundNum, mult) {
    if (!mult || mult < 4) return;
    const selected = db.data.config.selectedMultipliers || [4, 8, 16, 32, 64, 128, 256];
    if (!selected.includes(mult)) {
        logger.log('Multiplier', `Multiplier ${mult}x detected on Round #${roundNum}, but not in selected alert list [${selected.join(', ')}]. Skipping.`);
        return;
    }

    const rNum = roundNum || liveGameState.roundNumber;
    const alreadyAlerted = db.hasAlertedMultiplier(rNum, mult);

    if (alreadyAlerted) {
        logger.log('Multiplier', `Round #${rNum} ${mult}x multiplier already alerted, skipping duplicate.`);
        return;
    }

    db.recordRoundActivity(rNum, mult, null);"""

new_mult_fn = """const pendingMultiplierLocks = new Set();
const lastMultiplierSentAt = {};

async function checkAndTriggerMultiplierAlert(roundNum, mult) {
    if (!mult || mult < 4) return;
    const selected = db.data.config.selectedMultipliers || [4, 8, 16, 32, 64, 128, 256];
    if (!selected.includes(mult)) {
        logger.log('Multiplier', `Multiplier ${mult}x detected on Round #${roundNum}, but not in selected alert list [${selected.join(', ')}]. Skipping.`);
        return;
    }

    const rNum = roundNum || liveGameState.roundNumber;
    const lockKey = `${rNum}_${mult}`;

    // Synchronous in-memory lock & 90s per-multiplier anti-spam guard BEFORE any await
    if (pendingMultiplierLocks.has(lockKey)) {
        return;
    }
    if (lastMultiplierSentAt[mult] && (Date.now() - lastMultiplierSentAt[mult] < 90000)) {
        return;
    }

    const alreadyAlerted = db.hasAlertedMultiplier(rNum, mult);
    if (alreadyAlerted) {
        logger.log('Multiplier', `Round #${rNum} ${mult}x multiplier already alerted, skipping duplicate.`);
        return;
    }

    pendingMultiplierLocks.add(lockKey);
    lastMultiplierSentAt[mult] = Date.now();
    try {
    db.recordRoundActivity(rNum, mult, null);"""

if old_mult_fn in main_src:
    main_src = main_src.replace(old_mult_fn, new_mult_fn, 1)
    # Close the try { ... } finally { pendingMultiplierLocks.delete(lockKey); } at the end of checkAndTriggerMultiplierAlert
    old_end = """        logger.log('Multiplier', `ERROR: Failed to deliver multiplier alert: ${sendRes?.error || sendRes?.description || 'Unknown error'}`);
    }
}"""
    new_end = """        logger.log('Multiplier', `ERROR: Failed to deliver multiplier alert: ${sendRes?.error || sendRes?.description || 'Unknown error'}`);
    }
    } finally {
        pendingMultiplierLocks.delete(lockKey);
    }
}"""
    if old_end in main_src:
        main_src = main_src.replace(old_end, new_end, 1)
        print("Added synchronous lock & 90s anti-spam guard to checkAndTriggerMultiplierAlert")
    else:
        print("Warning: old_end not found in checkAndTriggerMultiplierAlert")
else:
    print("Warning: old_mult_fn not found")

with open('src/main.js', 'w') as f:
    f.write(main_src)
