/**
 * License Verification, Heartbeat Telemetry & Affiliate Rotation
 */

// Hardcoded, non-editable affiliate partners (separate from user-editable templates)
const HARDCODED_AFFILIATE_ADS = Object.freeze([
    {
        id: 'gomining',
        name: 'GoMining',
        url: 'https://gomining.com/?ref=uqycc',
        bannerText: '⛏️ GoMining — 5% Cashback on First Purchase (30 Days)',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://gomining.com/?ref=uqycc">GoMining</a> — 5% cashback on first purchase within 30 days'
    },
    {
        id: 'stake',
        name: 'Stake.us',
        url: 'https://stake.us/?c=findingfreedom',
        bannerText: '🎰 Stake.us — Join with Code: findingfreedom',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://stake.us/?c=findingfreedom">Stake.us</a> — Play with code <b>findingfreedom</b>'
    },
    {
        id: 'coinpayu',
        name: 'Coinpayu',
        url: 'https://www.coinpayu.com/?r=caspr',
        bannerText: '🪙 Coinpayu — Earn Free Crypto & Rewards',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://www.coinpayu.com/?r=caspr">Coinpayu</a> — Earn free crypto &amp; rewards'
    },
    {
        id: 'firefaucet',
        name: 'Firefaucet',
        url: 'https://firefaucet.win/ref/902881',
        bannerText: '🔥 FireFaucet — Auto Faucet & Crypto Rewards',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://firefaucet.win/ref/902881">FireFaucet</a> — Auto faucet &amp; crypto rewards'
    },
    {
        id: 'cointiply',
        name: 'Cointiply',
        url: 'https://cointiply.com/r/WMRMW',
        bannerText: '💰 Cointiply — Earn Free Bitcoin Every Hour',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://cointiply.com/r/WMRMW">Cointiply</a> — Earn free Bitcoin every hour'
    },
    {
        id: 'upland',
        name: 'Upland',
        url: 'https://r.upland.me/E1Lq',
        bannerText: '🏙️ Upland — Collect Virtual Properties & Earn',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://r.upland.me/E1Lq">Upland</a> — Collect virtual properties &amp; earn'
    },
    {
        id: 'honeygain',
        name: 'Honeygain',
        url: 'https://join.honeygain.com/WJOSHEA0FD',
        bannerText: '🐝 Honeygain — Earn Passive Income Sharing Unused Bandwidth',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://join.honeygain.com/WJOSHEA0FD">Honeygain</a> — Earn passive income sharing unused internet'
    },
    {
        id: 'jumptask',
        name: 'JumpTask',
        url: 'https://www.jumptask.io/r/divamuvijopy',
        bannerText: '⚡ JumpTask — +10% Bonus Earnings on Your 1st Task',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://www.jumptask.io/r/divamuvijopy">JumpTask</a> — Get +10% bonus earnings on your 1st task'
    },
    {
        id: 'crimeradar',
        name: 'CrimeRadar',
        url: 'https://crimeradar.go.link/34fDS?adj_label=33E7EZ3J',
        bannerText: '🚨 CrimeRadar — Real-Time Local Safety & Crime Alerts',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://crimeradar.go.link/34fDS?adj_label=33E7EZ3J">CrimeRadar</a> — Real-time local safety &amp; crime alerts'
    },
    {
        id: 'zbd',
        name: 'ZBD',
        url: 'https://zbd.link/hcHi/invite?af_sub1=7J63G4&deep_link_value=fwb_two_for_two',
        bannerText: '⚡ ZBD — Earn Bitcoin Playing Games & Tasks',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://zbd.link/hcHi/invite?af_sub1=7J63G4&amp;deep_link_value=fwb_two_for_two">ZBD</a> — Earn Bitcoin playing games &amp; tasks'
    },
    {
        id: 'hashfarm',
        name: 'HashFarm',
        url: 'https://hashfarm.me/',
        bannerText: '🧮 HashFarm — Bitcoin Mining ROI Calculator & Tools',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://hashfarm.me/">HashFarm</a> — Bitcoin mining ROI calculator &amp; GoMining tools'
    },
    {
        id: 'crypto_com',
        name: 'Crypto.com',
        url: 'https://crypto.com/app/8edqt9p9jc',
        bannerText: '💳 Crypto.com — Buy, Trade & Earn Crypto (Code: 8edqt9p9jc)',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://crypto.com/app/8edqt9p9jc">Crypto.com</a> — Buy, trade &amp; earn crypto (code: <code>8edqt9p9jc</code>)'
    },
    {
        id: 'donation',
        name: 'Support Miner Wars Clan Ops',
        url: 'https://nowpayments.io/donation/FindingFreedom',
        bannerText: '❤️ Support Miner Wars Clan Ops — Donate Crypto (NOWPayments)',
        footerHtml: '💎 <b>Partner Spotlight:</b> <a href="https://nowpayments.io/donation/FindingFreedom">Support Miner Wars Clan Ops</a> — Crypto donations via NOWPayments'
    },
    {
        id: 'clanops_download',
        name: 'Miner Wars Clan Ops',
        url: 'https://minerwarsops.com/?utm_source=telegram&utm_medium=social&utm_campaign=partner_spotlight',
        bannerText: '⚡ Get Miner Wars Clan Ops — Free & Pro Plans',
        footerHtml: '⚡ <b>Partner Spotlight:</b> <a href="https://minerwarsops.com/?utm_source=telegram&amp;utm_medium=social&amp;utm_campaign=partner_spotlight">Miner Wars Clan Ops</a> — Run this bot for your own clan'
    }
]);

function createLicensingEngine(deps = {}) {
    const { db, logger, https, getConfiguredClanName } = deps;

    const LICENSE_API_BASE = 'https://clanops.wjoshua1984.workers.dev';
    let proMessageCounter = 0;

    function postJsonToLicenseApi(endpointPath, payloadObj, timeoutMs = 8000) {
        return new Promise((resolve) => {
            try {
                const u = new URL(endpointPath, LICENSE_API_BASE);
                const dataStr = JSON.stringify(payloadObj || {});
                const req = https.request({
                    hostname: u.hostname,
                    path: u.pathname,
                    method: 'POST',
                    timeout: timeoutMs,
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(dataStr)
                    }
                }, (res) => {
                    let body = '';
                    res.on('data', c => body += c);
                    res.on('end', () => {
                        try { resolve(JSON.parse(body)); } catch (_) { resolve(null); }
                    });
                });
                req.on('error', () => resolve(null));
                req.on('timeout', () => { req.destroy(); resolve(null); });
                req.write(dataStr);
                req.end();
            } catch (_) {
                resolve(null);
            }
        });
    }

    async function verifyLicenseWithServer(overrideKey = null) {
        const instanceId = db.ensureInstanceId();
        const key = overrideKey !== null ? String(overrideKey).trim().toUpperCase() : String(db.data?.config?.licenseKey || '').trim().toUpperCase();
        let appVersion = '1.5.224';
        try { appVersion = require('../../package.json').version || appVersion; } catch (_) { /* intentionally ignored */ }

        const res = await postJsonToLicenseApi('/verify-license', {
            licenseKey: key,
            clanId: String(db.data?.config?.clanId || ''),
            clanName: getConfiguredClanName(),
            instanceId,
            appVersion
        });

        if (res && res.ok) {
            if (overrideKey !== null) db.data.config.licenseKey = key;
            db.data.config.licenseTier = res.tier || 'free';
            db.data.config.licenseExpiresAt = res.expiresAt || null;
            db.data.config.licenseLastCheckedAt = Date.now();
            db.save();
            logger.log('System', `License verified: tier=${String(db.getEffectiveLicenseTier()).toUpperCase()}${res.grandfathered ? ' (Grandfathered Founding Clan)' : ''}`);
            return {
                ok: true,
                valid: !!res.valid,
                tier: db.getEffectiveLicenseTier(),
                grandfathered: !!res.grandfathered,
                expiresAt: res.expiresAt || null,
                reason: res.reason || null
            };
        }

        return {
            ok: false,
            valid: true,
            tier: db.getEffectiveLicenseTier(),
            grandfathered: String(db.data?.config?.clanId || '').trim() === '47806',
            expiresAt: db.data?.config?.licenseExpiresAt || null,
            reason: 'offline_cached'
        };
    }

    async function sendInstanceHeartbeat() {
        try {
            const instanceId = db.ensureInstanceId();
            let appVersion = '1.5.224';
            try { appVersion = require('../../package.json').version || appVersion; } catch (_) { /* intentionally ignored */ }
            let clanPowerTh = 0;
            let memberCount = 0;
            let blocksToday = 0;
            let blocksWeek = 0;
            try {
                const rawPwr = typeof db.getTotalClanPower === 'function' ? db.getTotalClanPower() : '';
                const parsedPwr = parseFloat(String(rawPwr || '').replace(/[^0-9.]/g, ''));
                if (Number.isFinite(parsedPwr) && parsedPwr > 0) clanPowerTh = Number(parsedPwr.toFixed(2));
            } catch (_) { /* intentionally ignored */ }
            try {
                if (typeof db.getClanSize === 'function') memberCount = Math.max(0, parseInt(db.getClanSize(), 10) || 0);
            } catch (_) { /* intentionally ignored */ }
            try {
                if (typeof db.getDailyRecord === 'function') blocksToday = Math.max(0, parseInt(db.getDailyRecord()?.blocksWon || 0, 10) || 0);
            } catch (_) { /* intentionally ignored */ }
            try {
                if (typeof db.getWeeklyRecord === 'function') blocksWeek = Math.max(0, parseInt(db.getWeeklyRecord()?.blocksWon || 0, 10) || 0);
            } catch (_) { /* intentionally ignored */ }
            await postJsonToLicenseApi('/heartbeat', {
                instanceId,
                clanId: String(db.data?.config?.clanId || ''),
                clanName: getConfiguredClanName(),
                licenseTier: db.getEffectiveLicenseTier(),
                appVersion,
                uptimeSec: Math.round(process.uptime()),
                clanPowerTh,
                memberCount,
                blocksToday,
                blocksWeek
            });
        } catch (_) { /* intentionally ignored */ }
    }

    const recentAffiliateIds = [];
    function pickNextAffiliateAd() {
        const recentSet = new Set(recentAffiliateIds.slice(-3));
        let pool = HARDCODED_AFFILIATE_ADS.filter(ad => !recentSet.has(ad.id));
        if (pool.length === 0) pool = HARDCODED_AFFILIATE_ADS;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        recentAffiliateIds.push(chosen.id);
        if (recentAffiliateIds.length > 10) recentAffiliateIds.shift();
        return chosen;
    }

    let currentLiveDashAd = null;
    let currentLiveDashAdPickedAt = 0;
    const LIVE_DASH_AD_ROTATION_MS = 10 * 60 * 1000;
    function getLiveDashboardAffiliateAd() {
        const t = db.getEffectiveLicenseTier();
        if (t === 'pro' || t === 'hybrid') return null;
        const now = Date.now();
        if (!currentLiveDashAd || (now - currentLiveDashAdPickedAt) >= LIVE_DASH_AD_ROTATION_MS) {
            currentLiveDashAd = pickNextAffiliateAd();
            currentLiveDashAdPickedAt = now;
        }
        return currentLiveDashAd;
    }

    return {
        postJsonToLicenseApi,
        verifyLicenseWithServer,
        sendInstanceHeartbeat,
        pickNextAffiliateAd,
        getLiveDashboardAffiliateAd
    };
}

module.exports = {
    HARDCODED_AFFILIATE_ADS,
    createLicensingEngine
};
