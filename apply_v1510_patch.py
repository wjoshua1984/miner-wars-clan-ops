import os, re, json

# 1. Bump package.json to v1.5.10
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.10'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.10")

# 2. Update src/logger.js to dynamically read package.json version
with open('src/logger.js', 'r') as f:
    logger_src = f.read()

old_boot = "this.streamToSheet('SYSTEM', 'Finding Freedom Companion v1.5.4 started online', { severity: 'SUCCESS', context: 'Runtime Boot' });"
new_boot = """let appVer = '1.5.10';
        try { appVer = require('../package.json').version || appVer; } catch(e) {}
        this.streamToSheet('SYSTEM', `Finding Freedom Companion v${appVer} started online`, { severity: 'SUCCESS', context: 'Runtime Boot' });"""

if old_boot in logger_src:
    logger_src = logger_src.replace(old_boot, new_boot, 1)
    with open('src/logger.js', 'w') as f:
        f.write(logger_src)
    print("Updated logger.js to use dynamic package.json version")

# 3. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Import powerMonitor from electron
old_electron_import = "const { app, BrowserWindow, BrowserView, Tray, Menu, ipcMain, shell } = require('electron');"
new_electron_import = "const { app, BrowserWindow, BrowserView, Tray, Menu, ipcMain, shell, powerMonitor } = require('electron');"
if old_electron_import in main_src:
    main_src = main_src.replace(old_electron_import, new_electron_import, 1)
    print("Added powerMonitor to electron import")

# Fix DOM_SCANNER_SCRIPT: convert to String.raw and normalize double-escaped \\ to single \
m_dom = re.search(r'const DOM_SCANNER_SCRIPT = `([\s\S]*?)`;', main_src)
if m_dom:
    dom_body = m_dom.group(1)
    # Replace double-escaped backslashes used for template literal with single backslashes for String.raw
    dom_body_fixed = dom_body.replace('\\\\', '\\')
    # Add newVersionAvailable detection
    dom_body_fixed = dom_body_fixed.replace(
        "continueClicked: false,",
        "continueClicked: false,\n            newVersionAvailable: false,"
    )
    dom_body_fixed = dom_body_fixed.replace(
        "// 2b. Personal Victory Watcher on live screen",
        "result.newVersionAvailable = /new version is available/i.test(bodyTxt);\n\n        // 2b. Personal Victory Watcher on live screen"
    )
    main_src = main_src[:m_dom.start()] + "const DOM_SCANNER_SCRIPT = String.raw`" + dom_body_fixed + "`;" + main_src[m_dom.end():]
    print("Converted DOM_SCANNER_SCRIPT to String.raw and added newVersionAvailable check")
else:
    print("Warning: DOM_SCANNER_SCRIPT not found")

# Fix Modal Inspector executeJavaScript: convert to String.raw and normalize double-escaped \\ to single \
m_modal = re.search(r'(const res = await gameView\.webContents\.executeJavaScript\()`([\s\S]*?)`(\);[\s\S]*?if \(res && res\.modalVisible\))', main_src)
if m_modal:
    modal_body = m_modal.group(2).replace('\\\\', '\\')
    # Also ensure 'YOUR CLAN IS THE WINNER' is explicitly matched in isClanWinMention
    modal_body = modal_body.replace(
        "const isClanWinMention =",
        "const isClanWinMention = /YOUR CLAN IS THE WINNER/i.test(scopeText) || /YOUR CLAN IS THE WINNER/i.test(bodyText) ||"
    )
    replacement = m_modal.group(1) + "String.raw`" + modal_body + "`" + m_modal.group(3)
    main_src = main_src[:m_modal.start()] + replacement + main_src[m_modal.end():]
    print("Converted Modal Inspector executeJavaScript to String.raw and enhanced YOUR CLAN IS THE WINNER match")
else:
    print("Warning: Modal Inspector executeJavaScript block not found")

# Add auto-reload for newVersionAvailable + stale session watchdog + powerMonitor resume handler
old_continue_block = """            if (res.continueClicked) {
                // Secondary clicker handled
            }"""

new_continue_block = """            if (res.continueClicked) {
                // Secondary clicker handled
            }

            if (res.newVersionAvailable && (!global._lastVersionReload || Date.now() - global._lastVersionReload > 120000)) {
                global._lastVersionReload = Date.now();
                logger.log('System', 'Detected GoMining "New version is available" banner. Auto-reloading arena to clear stale frontend session...');
                gameView.webContents.reloadIgnoringCache();
                return;
            }"""

if old_continue_block in main_src:
    main_src = main_src.replace(old_continue_block, new_continue_block, 1)
    print("Added newVersionAvailable auto-reload in startTelemetryPoller")

# Add powerMonitor resume listener inside app.whenReady()
old_ready_anchor = "    startTelemetryPoller();"
new_ready_anchor = """    startTelemetryPoller();

    // Auto-refresh stale GoMining session when Windows laptop wakes from sleep/hibernation
    try {
        powerMonitor.on('resume', () => {
            logger.log('System', 'OS Wake-Up detected after sleep/hibernation. Reloading GoMining arena in 3s to clear stale session...');
            setTimeout(() => {
                if (gameView && gameView.webContents && !gameView.webContents.isDestroyed()) {
                    gameView.webContents.reloadIgnoringCache();
                }
            }, 3000);
        });
    } catch(e) {}"""

if old_ready_anchor in main_src:
    main_src = main_src.replace(old_ready_anchor, new_ready_anchor, 1)
    print("Added powerMonitor resume handler for stale session recovery")

with open('src/main.js', 'w') as f:
    f.write(main_src)
