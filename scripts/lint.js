const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const roots = ['src', 'scripts', 'test'];
const jsFiles = [];

function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full);
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            jsFiles.push(full);
        }
    }
}

for (const r of roots) walk(r);

let failed = 0;
for (const file of jsFiles) {
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
        failed++;
        console.error(`Syntax error in ${file}:`);
        console.error(err.stderr?.toString() || err.message);
    }
}

if (failed > 0) {
    console.error(`Lint failed: ${failed} file(s) had syntax errors.`);
    process.exit(1);
}

console.log(`Lint passed: ${jsFiles.length} JS file(s) verified.`);
