/**
 * Finding Freedom Desktop - Flight-Recorder & Patch Prompt Generator
 * Compiles diagnostic snapshots and DOM context into instant copy-paste patch prompts.
 */

const fs = require('fs');
const path = require('path');

class PatchGenerator {
    constructor(patchDir) {
        this.patchDir = patchDir;
    }

    generatePrompt(errorObj, gameContext = {}) {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `patch_${timestamp}.md`;
        const filePath = path.join(this.patchDir, filename);

        const promptContent = `# Bug Report & Self-Healing Patch Request
**Application:** Finding Freedom Desktop Companion
**Timestamp:** ${errorObj.timestamp}
**Context:** ${errorObj.context}
**Error Title:** ${errorObj.title}

## Live Game State at Failure
- **Active Round:** ${gameContext.roundNumber || 'N/A'}
- **Current Multiplier:** ${gameContext.multiplier || '1x'}
- **Clan Rank:** #${gameContext.clanRank || '28'}
- **Clan Hashrate:** ${gameContext.clanPower || '359.64 TH/s'}
- **Active URL:** ${gameContext.currentUrl || '/miner-wars/mining'}

## Failure Diagnostics & Stack
\`\`\`text
${errorObj.detail || 'No detailed stack available'}
\`\`\`

${errorObj.domSnapshot ? `## Captured DOM / Payload Snapshot
\`\`\`html
${errorObj.domSnapshot}
\`\`\`
` : ''}

## Requested Action for Collaborator
Please analyze this failure trace and provide a pinpoint update to the desktop application codebase:
1. Identify whether this is an authentication expiry, layout selector shift, or network timeout.
2. Provide the corrected selector, endpoint handler, or DOM parser patch.
3. Keep the dual-window daily/weekly ledgers and topic routing preserved.
`;

        try {
            if (!fs.existsSync(this.patchDir)) {
                fs.mkdirSync(this.patchDir, { recursive: true });
            }
            fs.writeFileSync(filePath, promptContent, 'utf-8');
            console.log(`[Patch Generator] Saved patch prompt to ${filePath}`);
        } catch (e) {
            console.error("[Patch Generator Save Error]", e);
        }

        return {
            filename: filename,
            filePath: filePath,
            content: promptContent
        };
    }
}

module.exports = PatchGenerator;
