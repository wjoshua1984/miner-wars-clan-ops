import json

# 1. Bump package.json to v1.5.16
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.16'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.16")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

m_start = main_src.find("                    const members = {};")
m_end = main_src.find("                    for (let step = 0; step < 6; step++) {")

if m_start != -1 and m_end != -1:
    new_harvest = r'''                    const members = {};
                    const harvestScope = () => {
                        const cards = Array.from(scope.querySelectorAll('div, section, tr, li, app-clan-member, gmt-clan-member, [class*="member" i], [class*="user" i], [class*="row" i], [class*="item" i]')).filter(el => {
                            const txt = (el.innerText || '').trim();
                            if (txt.length < 6 || txt.length > 350) return false;
                            // Match cards that have either TH/GH/PH, W/TH, %, a date, or a decimal hashrate like 286.88 / 5,651.12
                            const hasMetric = /\b[0-9,.]+\s*(TH|GH|PH|W\/TH|J\/TH|%)\b/i.test(txt) || /\b\d{1,3}(?:,\d{3})*\.\d{1,2}\b/.test(txt);
                            if (!hasMetric) return false;
                            const up = txt.toUpperCase();
                            if (up.includes('STATS FOR THE LAST') || up.includes('POWER SHARE') || up.includes('SCORE SHARE') || up.includes('FINDING FREEDOM') || up.includes('TOTAL POWER') || up.includes('CLAN RANK') || up.includes('LEADERBOARD') || up.includes('ROUND FINISHED')) return false;
                            return el.children.length <= 16;
                        });

                        cards.forEach(card => {
                            const txt = (card.innerText || '').trim();
                            const lines = txt.split(/\n+/).map(l => l.trim()).filter(Boolean);
                            if (lines.length < 2 || lines.length > 8) return;

                            let name = '';
                            let power = 0;
                            let eff = null;

                            for (const l of lines) {
                                // Match explicit TH/GH/PH first, then standalone decimal number (not % or W/TH or date)
                                const pm = l.match(/([0-9,.]+)\s*(TH|GH|PH)(\/s)?\b/i);
                                if (pm && !power) {
                                    let p = parseFloat(pm[1].replace(/,/g, ''));
                                    if (pm[2].toUpperCase() === 'PH') p *= 1000;
                                    if (pm[2].toUpperCase() === 'GH') p /= 1000;
                                    if (p > 0 && p < 50000) power = p;
                                    continue;
                                }
                                const em = l.match(/([0-9.]+)\s*(W\/TH|J\/TH)/i);
                                if (em && !eff) {
                                    eff = parseFloat(em[1]);
                                    continue;
                                }
                                if (/^\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$/.test(l) && !power) {
                                    const p = parseFloat(l.replace(/,/g, ''));
                                    if (p > 0 && p < 50000 && p !== 6288.36 && p !== 6012.22 && p !== 6011.69) {
                                        power = p;
                                        continue;
                                    }
                                }
                                if (!name && l.length >= 2 && l.length <= 45 && !/%|W\/TH|J\/TH|\b(TH|GH|PH)\b|rank|level|stats|leave|my clan|members|active|owner|leader|boost|power|efficiency|share/i.test(l) && !/^[\d,.\s#%+-]+$/.test(l) && !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d/i.test(l)) {
                                    name = l.replace(/[🌟💀👑⛏️🚀⭐]/g, '').trim();
                                }
                            }

                            if (name && power > 0) {
                                const normKey = name.toLowerCase().replace(/[^a-z0-9]/g, '');
                                if (normKey && (!members[normKey] || txt.length < (members[normKey]._len || 9999))) {
                                    members[normKey] = {
                                        name: name,
                                        power: power,
                                        efficiency: eff,
                                        status: "Active",
                                        _len: txt.length
                                    };
                                }
                            }
                        });
                    };

'''
    main_src = main_src[:m_start] + new_harvest + main_src[m_end:]
    print("Updated harvestScope in scrapeMyClanDrawer to support icon-based hashrates without 'TH' text")

# Also add sampleText in return object if count < 6 for instant diagnostics
old_ret = "return { ok: true, members, navigated, url: window.location.pathname, usedOverlay: panes.length > 0 };"
new_ret = "return { ok: true, members, navigated, url: window.location.pathname, usedOverlay: panes.length > 0, sampleText: (scope.innerText || '').replace(/\\s+/g, ' ').slice(0, 300) };"
if old_ret in main_src:
    main_src = main_src.replace(old_ret, new_ret, 1)

old_log_line = "logger.log('Roster', `MY CLAN scan on ${scraped.url} extracted ${count} member(s): [${namesList.slice(0, 300)}]`);"
new_log_line = "logger.log('Roster', `MY CLAN scan on ${scraped.url} extracted ${count} member(s): [${namesList.slice(0, 300)}]${count < 6 ? ' | DOM sample: ' + (scraped.sampleText || '') : ''}`);"
if old_log_line in main_src:
    main_src = main_src.replace(old_log_line, new_log_line, 1)

with open('src/main.js', 'w') as f:
    f.write(main_src)
print("Updated diagnostic logging in main.js")
