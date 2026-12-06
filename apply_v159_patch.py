import os, re, json

# 1. Bump package.json to v1.5.9
with open('package.json', 'r') as f:
    pkg = json.load(f)

pkg['version'] = '1.5.9'

with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)

print("Bumped package.json to v1.5.9")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Update version string in logger boot
main_src = main_src.replace("Finding Freedom Companion v1.5.8 started online", "Finding Freedom Companion v1.5.9 started online")

# Fix bodyTxt TDZ bug in DOM_SCANNER_SCRIPT
old_body_txt_snippet = """        // 2b. Personal Victory Watcher on live screen
        if (/YOU WON THE BLOCK|YOU FOUND THE BLOCK|YOUR MINER FOUND/i.test(bodyTxt)) {
            result.isVictory = true;
            result.winnerMvp = "Caspr";
            result.winnerPower = "286.88 TH/s";
        }

        // 3. Multiplier from DOM
        const bodyTxt = (document.body ? (document.body.innerText + ' ' + document.body.textContent) : '');
        const multMatches = bodyTxt.match(/\\b([1-9]\\d{0,2})\\s*x\\b/i) || bodyTxt.match(/\\bx\\s*([1-9]\\d{0,2})\\b/i);"""

new_body_txt_snippet = """        // Extract body text once for pattern matching (Declared before all visual watchers to prevent TDZ ReferenceError)
        const bodyTxt = (document.body ? (document.body.innerText + ' ' + document.body.textContent) : '');

        // 2b. Personal Victory Watcher on live screen
        if (/YOU WON THE BLOCK|YOU FOUND THE BLOCK|YOUR MINER FOUND/i.test(bodyTxt)) {
            result.isVictory = true;
            result.winnerMvp = "Caspr";
            result.winnerPower = "286.88 TH/s";
        }

        // 3. Multiplier from DOM
        const multMatches = bodyTxt.match(/\\b([1-9]\\d{0,2})\\s*x\\b/i) || bodyTxt.match(/\\bx\\s*([1-9]\\d{0,2})\\b/i);"""

if old_body_txt_snippet in main_src:
    main_src = main_src.replace(old_body_txt_snippet, new_body_txt_snippet, 1)
    print("Fixed bodyTxt Temporal Dead Zone in DOM_SCANNER_SCRIPT")
else:
    print("Warning: old_body_txt_snippet not found in main.js")

# Guard against executing into navigating/loading frame in startTelemetryPoller
old_guard = "if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady) return;"
new_guard = "if (!gameView || !gameView.webContents || gameView.webContents.isDestroyed() || !isPageDomReady || gameView.webContents.isLoading()) return;"

if old_guard in main_src:
    main_src = main_src.replace(old_guard, new_guard, 1)
    print("Added isLoading guard to startTelemetryPoller in main.js")
else:
    print("Warning: old_guard not found in main.js")

with open('src/main.js', 'w') as f:
    f.write(main_src)
