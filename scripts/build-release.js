/**
 * Miner Wars Clan Ops - Obfuscated Release Builder
 * Stages src/ into build_stage/, obfuscates JS with javascript-obfuscator,
 * and builds Windows NSIS + Portable executables via electron-builder.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const stageDir = path.join(rootDir, 'build_stage');

let JavaScriptObfuscator;
try {
    JavaScriptObfuscator = require('javascript-obfuscator');
} catch (e) {
    console.error('Missing javascript-obfuscator. Run: npm install --save-dev javascript-obfuscator');
    process.exit(1);
}

function copyRecursive(src, dest) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            copyRecursive(s, d);
        } else {
            fs.copyFileSync(s, d);
        }
    }
}

console.log('1. Preparing build_stage/ ...');
fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });
copyRecursive(path.join(rootDir, 'src'), path.join(stageDir, 'src'));

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
delete pkg.build;
delete pkg.devDependencies;
fs.writeFileSync(path.join(stageDir, 'package.json'), JSON.stringify(pkg, null, 2));

const targets = [
    { file: 'src/main.js', target: 'node' },
    { file: 'src/database.js', target: 'node' },
    { file: 'src/logger.js', target: 'node' },
    { file: 'src/patch-generator.js', target: 'node' },
    { file: 'src/preload-dashboard.js', target: 'node' },
    { file: 'src/preload-game.js', target: 'node' },
    { file: 'src/dashboard/renderer.js', target: 'browser' }
];

console.log('2. Obfuscating JS modules...');
for (const item of targets) {
    const fp = path.join(stageDir, item.file);
    if (!fs.existsSync(fp)) continue;
    const code = fs.readFileSync(fp, 'utf8');
    const obf = JavaScriptObfuscator.obfuscate(code, {
        compact: true,
        controlFlowFlattening: false,
        deadCodeInjection: false,
        identifierNamesGenerator: 'hexadecimal',
        renameGlobals: false,
        selfDefending: false,
        stringArray: true,
        stringArrayEncoding: ['base64'],
        stringArrayThreshold: 0.75,
        target: item.target
    });
    fs.writeFileSync(fp, obf.getObfuscatedCode(), 'utf8');
    console.log(`   Obfuscated ${item.file}`);
}

console.log('3. Running electron-builder --win...');
execSync('npx electron-builder --win --publish never --config.directories.app=build_stage --config.directories.output=dist', { cwd: rootDir, stdio: 'inherit' });
console.log('Build complete! Check dist/');
