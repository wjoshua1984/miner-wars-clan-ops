import json

# 1. Bump package.json to v1.5.17
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.17'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.17")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Throttle newVersionAvailable reload to once every 30 minutes (1800000ms) instead of 2 minutes (120000ms)
old_reload = "if (res.newVersionAvailable && (!global._lastVersionReload || Date.now() - global._lastVersionReload > 120000)) {"
new_reload = "if (res.newVersionAvailable && (!global._lastVersionReload || Date.now() - global._lastVersionReload > 1800000)) {"
if old_reload in main_src:
    main_src = main_src.replace(old_reload, new_reload, 1)
    print("Throttled newVersionAvailable reload to 30 minutes")

# B. Also make newVersionAvailable check only visible banner text (not hidden elements)
old_ver_check = "result.newVersionAvailable = /new version is available/i.test(bodyTxt);"
new_ver_check = "result.newVersionAvailable = Array.from(document.querySelectorAll('div, p, span, button')).some(el => el.offsetParent !== null && /new version is available/i.test(el.innerText || ''));"
if old_ver_check in main_src:
    main_src = main_src.replace(old_ver_check, new_ver_check, 1)
    print("Restricted newVersionAvailable to visible elements only")

# C. Throttle automatic runBackgroundRosterSync drawer navigation to once every 30 minutes (1800000ms)
old_bg_sync = """async function runBackgroundRosterSync() {
    if (Object.keys(db.data.roster || {}).length < (liveGameState.clanSize || 0)) {
        await scrapeMyClanDrawer(false);
    }"""

new_bg_sync = """let lastAutoDrawerScanTime = 0;
async function runBackgroundRosterSync() {
    const now = Date.now();
    if (Object.keys(db.data.roster || {}).length < (liveGameState.clanSize || 0) && (now - lastAutoDrawerScanTime > 1800000)) {
        lastAutoDrawerScanTime = now;
        await scrapeMyClanDrawer(false);
    }"""

if old_bg_sync in main_src:
    main_src = main_src.replace(old_bg_sync, new_bg_sync, 1)
    print("Throttled automatic MY CLAN page navigation to once every 30 minutes")

with open('src/main.js', 'w') as f:
    f.write(main_src)
