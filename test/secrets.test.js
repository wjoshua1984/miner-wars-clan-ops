const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ClanDatabase = require('../src/database.js');
const { ENC_PREFIX, encryptSecret, decryptSecret } = require('../src/security/secrets.js');

function createMockSafeStorage() {
    return {
        isEncryptionAvailable: () => true,
        encryptString: (str) => Buffer.from(str.split('').reverse().join(''), 'utf8'),
        decryptString: (buf) => buf.toString('utf8').split('').reverse().join('')
    };
}

test('secrets helper encrypts and decrypts when safeStorage is available', () => {
    const mock = createMockSafeStorage();
    const cipher = encryptSecret('123456:ABCDEF', mock);
    assert.equal(cipher.startsWith(ENC_PREFIX), true);
    assert.notEqual(cipher.includes('123456:ABCDEF'), true);
    assert.equal(decryptSecret(cipher, mock), '123456:ABCDEF');
});

test('ClanDatabase stores secrets encrypted on disk while keeping plaintext in memory', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-sec-test-'));
    const mock = createMockSafeStorage();
    let db = null;
    let dbReloaded = null;
    try {
        db = new ClanDatabase(tmpDir, { safeStorage: mock });
        db.data.config.telegramBotToken = 'bot-secret-token';
        db.data.config.licenseKey = 'FF-PRO-KEY-999';
        db.saveNow();

        // In-memory remains plaintext
        assert.equal(db.data.config.telegramBotToken, 'bot-secret-token');
        assert.equal(db.data.config.licenseKey, 'FF-PRO-KEY-999');

        // On-disk JSON is encrypted
        const rawDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'clan_ledger.json'), 'utf8'));
        assert.equal(rawDisk.config.telegramBotToken.startsWith(ENC_PREFIX), true);
        assert.equal(rawDisk.config.licenseKey.startsWith(ENC_PREFIX), true);

        // Reloading decrypts back into memory
        dbReloaded = new ClanDatabase(tmpDir, { safeStorage: mock });
        assert.equal(dbReloaded.data.config.telegramBotToken, 'bot-secret-token');
        assert.equal(dbReloaded.data.config.licenseKey, 'FF-PRO-KEY-999');
    } finally {
        if (db?._saveTimer) clearTimeout(db._saveTimer);
        if (dbReloaded?._saveTimer) clearTimeout(dbReloaded._saveTimer);
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('ClanDatabase unlockSecrets decrypts tokens after delayed Electron app.whenReady()', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-sec-delay-'));
    let ready = true;
    const delayedSafeStorage = {
        isEncryptionAvailable: () => ready,
        encryptString: (str) => Buffer.from(str.split('').reverse().join(''), 'utf8'),
        decryptString: (buf) => buf.toString('utf8').split('').reverse().join('')
    };
    let db1 = null;
    let db2 = null;
    try {
        db1 = new ClanDatabase(tmpDir, { safeStorage: delayedSafeStorage });
        db1.data.config.telegramBotToken = '999888:XYZTOKEN';
        db1.data.config.licenseKey = 'FF-KEY-123';
        db1.saveNow();

        // Simulate boot before app.whenReady() where isEncryptionAvailable() === false
        ready = false;
        db2 = new ClanDatabase(tmpDir, { safeStorage: delayedSafeStorage });
        assert.equal(db2.data.config.telegramBotToken.startsWith(ENC_PREFIX), true);

        // Simulate app.whenReady() unlocking secrets
        ready = true;
        db2.unlockSecrets(delayedSafeStorage);
        assert.equal(db2.data.config.telegramBotToken, '999888:XYZTOKEN');
        assert.equal(db2.data.config.licenseKey, 'FF-KEY-123');
    } finally {
        if (db1?._saveTimer) clearTimeout(db1._saveTimer);
        if (db2?._saveTimer) clearTimeout(db2._saveTimer);
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
