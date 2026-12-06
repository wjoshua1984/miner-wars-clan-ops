import json

# 1. Bump package.json to v1.5.18
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.18'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.18")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Remove the noisy newVersionAvailable auto-reload (GoMining 0.9.29 keeps that banner visible even after reload)
old_ver_reload = """            if (res.newVersionAvailable && (!global._lastVersionReload || Date.now() - global._lastVersionReload > 1800000)) {
                global._lastVersionReload = Date.now();
                logger.log('System', 'Detected GoMining "New version is available" banner. Auto-reloading arena to clear stale frontend session...');
                gameView.webContents.reloadIgnoringCache();
                return;
            }"""
if old_ver_reload in main_src:
    main_src = main_src.replace(old_ver_reload, "            // Auto-reload on version banner disabled; OS wake-up (powerMonitor resume) handles stale sessions cleanly.", 1)
    print("Disabled noisy newVersionAvailable auto-reload")

# B. Upgrade Step 2 in scrapeMyClanDrawer to wait up to 10s for 'LOADING...' to finish before scraping
old_wait = """        // Step 2: Wait in Node for drawer or route navigation to settle
        await new Promise(r => setTimeout(r, 2500));"""

new_wait = """        // Step 2: Wait up to 10 seconds for Angular 'LOADING...' spinner to finish and clan cards to render
        for (let w = 0; w < 20; w++) {
            await new Promise(r => setTimeout(r, 500));
            try {
                const ready = await gameView.webContents.executeJavaScript(`
                    (() => {
                        const txt = (document.body?.innerText || '').toUpperCase();
                        const isLoading = txt.includes('LOADING...');
                        const path = window.location.pathname || '';
                        return !isLoading && (path.includes('/pool') || path.includes('/clan') || txt.includes('MEMBERS') || txt.includes('POWER SHARE') || w >= 12);
                    })()
                `.replace('w >= 12', String(w >= 12)));
                if (ready) break;
            } catch(e) {}
        }
        await new Promise(r => setTimeout(r, 800));"""

if old_wait in main_src:
    main_src = main_src.replace(old_wait, new_wait, 1)
    print("Upgraded Step 2 in scrapeMyClanDrawer to wait for LOADING... to finish")
else:
    print("Warning: old_wait not found")

with open('src/main.js', 'w') as f:
    f.write(main_src)
