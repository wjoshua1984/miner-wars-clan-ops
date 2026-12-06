import json

# 1. Bump package.json to v1.5.19
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.19'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.19")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# A. Preserve all valid scraped members across reboots in sanitizeRosterOnBoot
old_sanitize_loop = """    // Preserve any verified 7th member added via config or confirmed
    if (db.data.roster && db.data.roster['seventh_member']) {
        cleanRoster['seventh_member'] = db.data.roster['seventh_member'];
    }"""

new_sanitize_loop = """    // Preserve all previously scraped valid members (up to 35) across reboots
    if (db.data.roster && Object.keys(db.data.roster).length <= 35) {
        for (const [k, v] of Object.entries(db.data.roster)) {
            if (!cleanRoster[k] && v && v.name) {
                cleanRoster[k] = v;
            }
        }
    }"""

if old_sanitize_loop in main_src:
    main_src = main_src.replace(old_sanitize_loop, new_sanitize_loop, 1)
    print("Updated sanitizeRosterOnBoot to preserve all valid scraped members across reboots")

# B. Add multi-page pagination loop inside scrapeMyClanDrawer()
old_scroll_loop = """                    for (let step = 0; step < 6; step++) {
                        harvestScope();
                        window.scrollBy(0, 450);
                        const scrollables = Array.from(scope.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport')).concat([scope]);
                        scrollables.forEach(s => {
                            if (s.scrollHeight > s.clientHeight && s.clientHeight > 80) {
                                s.scrollTop += 450;
                            }
                        });
                        await new Promise(r => setTimeout(r, 300));
                    }
                    harvestScope();"""

new_scroll_loop = """                    const scrollAndHarvestCurrentPage = async () => {
                        for (let step = 0; step < 5; step++) {
                            harvestScope();
                            window.scrollBy(0, 450);
                            const scrollables = Array.from(scope.querySelectorAll('div, section, main, cdk-virtual-scroll-viewport')).concat([scope]);
                            scrollables.forEach(s => {
                                if (s.scrollHeight > s.clientHeight && s.clientHeight > 80) {
                                    s.scrollTop += 450;
                                }
                            });
                            await new Promise(r => setTimeout(r, 250));
                        }
                        harvestScope();
                    };

                    const findNextPageButton = (nextPageNum) => {
                        const btns = Array.from(scope.querySelectorAll('button, a, [role="button"], li, span')).filter(el => {
                            if (el.disabled || el.getAttribute('aria-disabled') === 'true' || (el.className || '').toString().toLowerCase().includes('disabled')) return false;
                            const r = el.getBoundingClientRect();
                            return r.width > 12 && r.height > 12;
                        });
                        // Priority 1: Explicit numbered page button (e.g. "2", "3", ...)
                        const numBtn = btns.find(el => (el.innerText || '').trim() === String(nextPageNum));
                        if (numBtn) return numBtn.closest('button, a, [role="button"]') || numBtn;

                        // Priority 2: Next arrow / pagination button
                        const nextBtn = btns.find(el => {
                            const txt = (el.innerText || '').trim().toLowerCase();
                            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                            const cls = (el.className || '').toString().toLowerCase();
                            return aria.includes('next') || cls.includes('next') || txt === '>' || txt === '›' || txt === '→' || txt === 'next';
                        });
                        return nextBtn ? (nextBtn.closest('button, a, [role="button"]') || nextBtn) : null;
                    };

                    // Harvest Page 1, then advance through up to 5 additional pages
                    await scrollAndHarvestCurrentPage();
                    for (let pageNum = 2; pageNum <= 5; pageNum++) {
                        const beforeCount = Object.keys(members).length;
                        const nextBtn = findNextPageButton(pageNum);
                        if (!nextBtn) break;
                        try { nextBtn.click(); } catch(e) {}
                        try { nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch(e) {}
                        await new Promise(r => setTimeout(r, 1200));
                        await scrollAndHarvestCurrentPage();
                        if (Object.keys(members).length === beforeCount) break;
                    }"""

if old_scroll_loop in main_src:
    main_src = main_src.replace(old_scroll_loop, new_scroll_loop, 1)
    print("Added multi-page pagination loop to scrapeMyClanDrawer")
else:
    print("Warning: old_scroll_loop not found")

# C. Guard against partial-page overwrites when reconciling roster
old_reconcile_guard = "if (count >= Math.max(6, Math.floor(prevCount * 0.7))) {"
new_reconcile_guard = "if (count >= Math.max(liveGameState.clanSize || 6, Math.floor(prevCount * 0.85))) {"
if old_reconcile_guard in main_src:
    main_src = main_src.replace(old_reconcile_guard, new_reconcile_guard, 1)
    print("Strengthened full-roster replacement guard to prevent partial-page overwrites")

with open('src/main.js', 'w') as f:
    f.write(main_src)
