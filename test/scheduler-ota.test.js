const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanupLegacyPatchScripts, createSchedulerOtaEngine } = require('../src/modules/scheduler-ota');
const { compareSemver } = require('../src/modules/ota-utils');

test('scheduler-ota prefers GitHub manifest and limits Drive backup checks to once per 24h', async () => {
    const fetchedUrls = [];
    const now = Date.now();
    const db = {
        data: { config: { lastDriveOtaCheckAt: now - (60 * 60 * 1000) } }, // 1h ago
        save: () => {}
    };

    const engine = createSchedulerOtaEngine({
        db,
        compareSemver,
        fetchUrlTextWithRedirects: async (url) => {
            fetchedUrls.push(url);
            if (url.includes('github.com')) return JSON.stringify({ version: '1.5.280' });
            return JSON.stringify({ version: '1.5.281' });
        }
    });

    // Within 24h: only GitHub should be queried
    const raw1 = await engine.fetchPreferredOtaManifestRaw(false, now);
    assert.equal(JSON.parse(raw1).version, '1.5.280');
    assert.equal(fetchedUrls.length, 1);
    assert.ok(fetchedUrls[0].includes('github.com'));

    // After 24h: Drive backup is queried too and lastDriveOtaCheckAt updates
    fetchedUrls.length = 0;
    const future = now + (25 * 60 * 60 * 1000);
    const raw2 = await engine.fetchPreferredOtaManifestRaw(false, future);
    assert.equal(JSON.parse(raw2).version, '1.5.281');
    assert.equal(fetchedUrls.length, 2);
    assert.equal(db.data.config.lastDriveOtaCheckAt, future);
});

test('cleanupLegacyPatchScripts removes old root patch scripts without touching app files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-clean-'));
    try {
        fs.writeFileSync(path.join(tmpDir, 'apply_v15_260.py'), 'print(1)');
        fs.writeFileSync(path.join(tmpDir, 'audit_script.py'), 'print(2)');
        fs.writeFileSync(path.join(tmpDir, 'check_error.py'), 'print(3)');
        fs.writeFileSync(path.join(tmpDir, 'package.json'), '{}');

        const removed = cleanupLegacyPatchScripts(tmpDir, fs, path);
        assert.equal(removed, 3);
        assert.equal(fs.existsSync(path.join(tmpDir, 'apply_v15_260.py')), false);
        assert.equal(fs.existsSync(path.join(tmpDir, 'audit_script.py')), false);
        assert.equal(fs.existsSync(path.join(tmpDir, 'check_error.py')), false);
        assert.equal(fs.existsSync(path.join(tmpDir, 'package.json')), true);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
