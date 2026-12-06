import json

# 1. Bump package.json to v1.5.22
with open('package.json', 'r') as f:
    pkg = json.load(f)
pkg['version'] = '1.5.22'
with open('package.json', 'w') as f:
    json.dump(pkg, f, indent=2)
print("Bumped package.json to v1.5.22")

# 2. Patch src/main.js
with open('src/main.js', 'r') as f:
    main_src = f.read()

# Import os and child_process (spawn)
if "const os = require('os');" not in main_src:
    main_src = main_src.replace(
        "const path = require('path');",
        "const path = require('path');\nconst os = require('os');\nconst { spawn } = require('child_process');"
    )
    print("Added os and child_process imports")

# Add startAutoUpdater() call inside app.whenReady()
old_boot_calls = "    startAutoDeleteWorker();"
new_boot_calls = "    startAutoDeleteWorker();\n    startAutoUpdater();"
if old_boot_calls in main_src and "startAutoUpdater();" not in main_src:
    main_src = main_src.replace(old_boot_calls, new_boot_calls, 1)
    print("Wired startAutoUpdater() into boot sequence")

# Add Auto-Updater & Remote Config engine at bottom of main.js (or before end)
auto_updater_code = r'''

// ==========================================
// OTA AUTO-UPDATER & REMOTE CONFIG ENGINE (v1.5.22)
// ==========================================
const OTA_MANIFEST_DOC_ID = '1T3gcQkY6hH0Abhhpvi1cucZ8blA7fXIDNt_-a7cP1z0';
const OTA_MANIFEST_URL = `https://docs.google.com/document/d/${OTA_MANIFEST_DOC_ID}/export?format=txt`;
let isAutoUpdating = false;
let lastFailedUpdateVersion = null;

function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

function fetchUrlTextWithRedirects(url, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                return resolve(fetchUrlTextWithRedirects(res.headers.location, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode} fetching manifest`));
            }
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => resolve(body));
        }).on('error', reject);
    });
}

function downloadFileWithRedirects(url, destPath, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                return resolve(downloadFileWithRedirects(res.headers.location, destPath, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                return reject(new Error(`HTTP ${res.statusCode} downloading update`));
            }
            const file = fs.createWriteStream(destPath);
            res.pipe(file);
            file.on('finish', () => {
                file.close(() => resolve(destPath));
            });
            file.on('error', (err) => {
                try { fs.unlinkSync(destPath); } catch(e) {}
                reject(err);
            });
        }).on('error', reject);
    });
}

function isValidZipFile(filePath) {
    try {
        if (!fs.existsSync(filePath)) return false;
        const stat = fs.statSync(filePath);
        if (stat.size < 10240) return false;
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(2);
        fs.readSync(fd, buf, 0, 2, 0);
        fs.closeSync(fd);
        return buf[0] === 0x50 && buf[1] === 0x4B;
    } catch(e) {
        return false;
    }
}

async function checkAndApplyOtaUpdate() {
    if (isAutoUpdating) return;
    let currentVer = '1.5.22';
    try { currentVer = require('../package.json').version || currentVer; } catch(e) {}

    try {
        const rawText = await fetchUrlTextWithRedirects(OTA_MANIFEST_URL);
        const cleanJsonText = rawText.replace(/^\uFEFF/, '').trim();
        const jsonMatch = cleanJsonText.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error('OTA Manifest did not contain valid JSON');
        const manifest = JSON.parse(jsonMatch[0]);

        // Apply any remote hot-config overrides if present
        if (manifest.remoteConfig && typeof manifest.remoteConfig === 'object') {
            global.remoteHotConfig = manifest.remoteConfig;
        }

        if (!manifest.version || !manifest.fileId) return;
        if (compareSemver(manifest.version, currentVer) <= 0) return;
        if (lastFailedUpdateVersion === manifest.version) return;

        isAutoUpdating = true;
        logger.log('Auto-Update', `New MW Desktop release v${manifest.version} detected (current: v${currentVer}). Starting OTA download...`);

        const downloadsDir = path.join(os.homedir(), 'Downloads');
        if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });
        const zipPath = path.join(downloadsDir, 'finding_freedom_desktop.zip');
        try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch(e) {}

        const directUrl = `https://drive.usercontent.google.com/download?id=${manifest.fileId}&export=download&confirm=t`;
        try {
            await downloadFileWithRedirects(directUrl, zipPath);
        } catch(e) {}

        if (!isValidZipFile(zipPath)) {
            try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch(e) {}
            logger.log('Auto-Update', `Direct Drive download requires session auth. Opening browser to fetch v${manifest.version}...`);
            shell.openExternal(`https://drive.google.com/uc?export=download&id=${manifest.fileId}`);

            // Wait up to 120 seconds for browser download to land in Downloads
            let waited = 0;
            while (!isValidZipFile(zipPath) && waited < 120000) {
                await new Promise(r => setTimeout(r, 2000));
                waited += 2000;
            }
        }

        if (!isValidZipFile(zipPath)) {
            throw new Error(`Timed out waiting for valid finding_freedom_desktop.zip (v${manifest.version}) in Downloads.`);
        }

        // Save pending changelog so the newly booted version sends the deployed confirmation
        db.data.pendingUpdateVersion = manifest.version;
        db.data.pendingUpdateChangelog = manifest.changelog || 'Routine stability and telemetry improvements.';
        db.save();

        const appDir = path.resolve(__dirname, '..');
        const batPath = path.join(os.tmpdir(), 'mw_apply_ota_update.bat');
        const batContent = [
            '@echo off',
            'timeout /t 3 /nobreak >nul',
            `powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${appDir}' -Force"`,
            `if errorlevel 1 (`,
            `  echo Expand-Archive failed > "${path.join(os.tmpdir(), 'mw_ota_error.txt')}"`,
            `) else (`,
            `  del /f /q "${zipPath}"`,
            `)`,
            `start "" /D "${appDir}" cmd /c start_desktop.bat`,
            'exit'
        ].join('\r\n');

        fs.writeFileSync(batPath, batContent, 'utf8');
        logger.log('Auto-Update', `Applying v${manifest.version} and restarting MW Desktop...`);

        isQuitting = true;
        spawn('cmd.exe', ['/c', batPath], { detached: true, stdio: 'ignore' }).unref();
        setTimeout(() => { app.quit(); }, 500);

    } catch(err) {
        isAutoUpdating = false;
        lastFailedUpdateVersion = err?.version || 'unknown';
        logger.log('Auto-Update', `ERROR: Auto-update failed: ${err.message}`, { severity: 'ERROR' });
        sendTelegramMessage(`⚠️ <b>MW Desktop Auto-Update Error</b>\n\n<b>Details:</b> ${err.message}`, 'adminDiagnostics');
    }
}

function startAutoUpdater() {
    let currentVer = '1.5.22';
    try { currentVer = require('../package.json').version || currentVer; } catch(e) {}

    // 1. On first boot after an update, notify Admin Diagnostics with version & changelog
    setTimeout(() => {
        try {
            if (db.data.lastDeployedVersion && db.data.lastDeployedVersion !== currentVer) {
                const changelog = db.data.pendingUpdateChangelog || 'Telemetry, roster sync, and stability updates.';
                const msg = `🚀 <b>MW Desktop v${currentVer} Deployed!</b>\n\n📋 <b>Changelog:</b>\n${changelog}`;
                sendTelegramMessage(msg, 'adminDiagnostics');
                logger.log('Auto-Update', `Sent v${currentVer} deployment confirmation to Admin Diagnostics.`);
            }
            db.data.lastDeployedVersion = currentVer;
            db.data.pendingUpdateChangelog = null;
            db.data.pendingUpdateVersion = null;
            db.save();
        } catch(e) {}
    }, 6000);

    // 2. Check for OTA updates 45s after boot and every 15 minutes thereafter
    setTimeout(checkAndApplyOtaUpdate, 45000);
    setInterval(checkAndApplyOtaUpdate, 15 * 60 * 1000);
}
'''

if "OTA_MANIFEST_DOC_ID" not in main_src:
    main_src = main_src + auto_updater_code
    print("Appended OTA Auto-Updater & Remote Config Engine to main.js")

with open('src/main.js', 'w') as f:
    f.write(main_src)
