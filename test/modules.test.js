const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const {
    computeClanEconomics,
    getVipTierByTH,
    computeClanSoloEconomics,
    formatCompactMemberName,
    formatCompactSats
} = require('../src/modules/economics.js');
const {
    compareSemver,
    isMandatoryOtaUpdate,
    isTrustedOtaDownloadUrl,
    verifyZipSha256
} = require('../src/modules/ota-utils.js');
const {
    normalizeTelegramThreadId,
    parseTelegramDestination,
    stripLoneSurrogates
} = require('../src/modules/telegram-utils.js');

test('economics computes clan and solo shares accurately', () => {
    const roster = {
        a: { name: 'Caspr', power: 1000, efficiency: 15 },
        b: { name: 'Miner2', power: 500, efficiency: 20 }
    };
    const econ = computeClanEconomics(roster, 4, 600000, 42, 'HORIZON');
    assert.equal(econ.totalPower, 1500);
    assert.equal(econ.memberCount, 2);
    assert.equal(econ.shares[0].name, 'Caspr');
    assert.ok(econ.roundGrossSats > 0);

    assert.equal(getVipTierByTH(1000).label, 'Platinum II');
    const solo = computeClanSoloEconomics(roster, 90000, 42);
    assert.equal(solo.memberCount, 2);
    assert.ok(solo.totalFullDiscountDay >= solo.totalNoDiscountDay);
    assert.equal(formatCompactSats(1500), '1.5K');
    assert.equal(formatCompactMemberName('VeryLongMemberName', 10), 'VeryLongM…');
});

test('ota-utils validates semver, trusted URLs, and SHA-256 checksums', () => {
    assert.equal(compareSemver('1.5.267', '1.5.266'), 1);
    assert.equal(isMandatoryOtaUpdate('1.5.250', '1.5.267', null), true);
    assert.equal(isMandatoryOtaUpdate('1.5.265', '1.5.267', null), false);
    assert.equal(isTrustedOtaDownloadUrl('https://github.com/wjoshua1984/miner-wars-clan-ops/releases/download/v1.5.267/app.zip'), true);
    assert.equal(isTrustedOtaDownloadUrl('https://evil.example.com/app.zip'), false);

    const tmpFile = path.join(os.tmpdir(), `ff-sha-${Date.now()}.bin`);
    try {
        const buf = Buffer.from('hello-ota-release');
        fs.writeFileSync(tmpFile, buf);
        const expected = crypto.createHash('sha256').update(buf).digest('hex');
        assert.equal(verifyZipSha256(tmpFile, expected), true);
        assert.equal(verifyZipSha256(tmpFile, '0'.repeat(64)), false);
    } finally {
        fs.rmSync(tmpFile, { force: true });
    }
});

test('telegram-utils parses t.me links, topic threads, and lone surrogates', () => {
    assert.equal(normalizeTelegramThreadId('1'), null);
    assert.equal(normalizeTelegramThreadId('42'), 42);
    assert.deepEqual(parseTelegramDestination('https://t.me/c/123456/77'), { chatId: '-100123456', threadId: 77 });
    assert.deepEqual(parseTelegramDestination('-100999/12'), { chatId: '-100999', threadId: 12 });
    assert.equal(stripLoneSurrogates('ok\uD83Dbad'), 'okbad');
});
