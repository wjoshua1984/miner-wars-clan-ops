'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    isPasskeyPromptText,
    isSuspiciousNonMemberName,
    analyzeRosterScrape,
    formatDriftAlertHtml,
    createUiDriftWatchdog
} = require('../src/modules/ui-drift-watchdog');

test('isSuspiciousNonMemberName detects GoMining UI labels and ignores normal member names', () => {
    assert.equal(isSuspiciousNonMemberName('clans'), true);
    assert.equal(isSuspiciousNonMemberName('BTC rewards'), true);
    assert.equal(isSuspiciousNonMemberName('GOMINING rewards'), true);
    assert.equal(isSuspiciousNonMemberName('Power share'), true);
    assert.equal(isSuspiciousNonMemberName('Search by alias'), true);
    assert.equal(isSuspiciousNonMemberName('Caspr'), false);
    assert.equal(isSuspiciousNonMemberName('SolarMiner99'), false);
});

test('analyzeRosterScrape flags non-member noise and sharp roster drops', () => {
    const noisy = analyzeRosterScrape({
        members: {
            a: { name: 'clans', power: 10 },
            b: { name: 'BTC rewards', power: 20 },
            c: { name: 'Caspr', power: 500 }
        },
        prevCount: 20,
        url: '/miner-wars/pool/47806',
        sampleText: 'clans BTC rewards GOMINING rewards'
    });
    assert.equal(noisy.hasNoise, true);
    assert.equal(noisy.isSharpDrop, true);
    assert.equal(noisy.issues.length, 2);

    const healthy = analyzeRosterScrape({
        members: {
            a: { name: 'Caspr', power: 500 },
            b: { name: 'Alex', power: 300 },
            c: { name: 'Nova', power: 250 },
            d: { name: 'Orion', power: 180 },
            e: { name: 'Zenith', power: 120 },
            f: { name: 'Pulse', power: 90 }
        },
        prevCount: 6,
        url: '/miner-wars/pool/47806'
    });
    assert.equal(healthy.hasNoise, false);
    assert.equal(healthy.isSharpDrop, false);
    assert.equal(healthy.issues.length, 0);
});

test('createUiDriftWatchdog enforces consecutive thresholds, resets on hit, and throttles per key', () => {
    let now = 1_000_000;
    const wd = createUiDriftWatchdog({ throttleMs: 6 * 60 * 60 * 1000, nowFn: () => now });

    assert.equal(wd.recordMiss('missing_my_clan_btn', 3, 'missing btn'), null);
    assert.equal(wd.recordMiss('missing_my_clan_btn', 3, 'missing btn'), null);
    // Reset on hit
    wd.recordHit('missing_my_clan_btn');
    assert.equal(wd.recordMiss('missing_my_clan_btn', 3, 'missing btn'), null);
    assert.equal(wd.recordMiss('missing_my_clan_btn', 3, 'missing btn'), null);
    const alert = wd.recordMiss('missing_my_clan_btn', 3, 'missing btn', 'url=/miner-wars');
    assert.ok(alert);
    assert.equal(alert.key, 'missing_my_clan_btn');
    assert.equal(alert.count, 3);

    // Throttled within 6 hours
    now += 60 * 60 * 1000;
    assert.equal(wd.recordMiss('missing_my_clan_btn', 3, 'missing btn'), null);

    // Independent key still fires immediately when its own threshold is met
    const otherAlert = wd.recordMiss('missing_members_nav', 1, 'missing members nav');
    assert.ok(otherAlert);
    assert.equal(otherAlert.key, 'missing_members_nav');

    // After throttle window passes, original key can alert again
    now += 6 * 60 * 60 * 1000;
    const secondAlert = wd.recordMiss('missing_my_clan_btn', 3, 'missing btn');
    assert.ok(secondAlert);
});

test('formatDriftAlertHtml escapes HTML special characters cleanly', () => {
    const html = formatDriftAlertHtml({
        key: 'roster_sanity_noise',
        count: 2,
        summary: 'Found <weird> & "bad" text',
        detail: 'sample <div>'
    });
    assert.ok(html.includes('UI Drift Detected'));
    assert.ok(html.includes('&lt;weird&gt; &amp;'));
    assert.ok(html.includes('&lt;div&gt;'));
});

test('isPasskeyPromptText and analyzeRosterScrape emit dedicated passkey_prompt_blocking alert', () => {
    const sample = "Create a passkey to continue We're moving every account from passwords and 2FA to passkeys. It takes about a minute";
    assert.equal(isPasskeyPromptText(sample), true);
    assert.equal(isPasskeyPromptText('Finding Freedom Members 26 Total Power'), false);

    const res = analyzeRosterScrape({
        members: {},
        prevCount: 26,
        url: '/miner-wars/pool/47806/members',
        sampleText: sample
    });
    assert.equal(res.hasPasskeyPrompt, true);
    assert.equal(res.issues.length, 1);
    assert.equal(res.issues[0].key, 'passkey_prompt_blocking');
    assert.equal(res.issues[0].threshold, 1);

    const html = formatDriftAlertHtml(res.issues[0]);
    assert.ok(html.includes('GoMining Passkey Prompt Blocking Tracking'));
    assert.ok(html.includes('/miner-wars/pool/47806/members'));
    assert.ok(html.includes('Game Arena'));
});
