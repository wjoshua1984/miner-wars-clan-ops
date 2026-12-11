# Contributing to Miner Wars Clan Ops

Thank you for helping improve **Miner Wars Clan Ops**!

## Core Project Rules

- **ToS-Safe & Read-Only**: All GoMining Arena integrations must remain strictly read-only analytics. Do not add automated spell-casting, auto-bidding, or gameplay automation.
- **Zero-Breakage Persistence**: Changes touching `src/database.js` must preserve `clan_ledger.last_good.json` rolling backups and `initFailed` write-protection.

## Local Development & Checks

1. Clone the repository and install dev dependencies:
   ```bash
   npm install
   ```
2. Run the syntax linter and unit test suite before committing:
   ```bash
   npm run lint
   npm test
   ```
3. Launch the desktop app locally:
   ```bash
   npm start
   ```

## Submitting Pull Requests

1. Branch from `main` with a descriptive branch name (e.g., `fix/block-history-backfill`).
2. Keep changes focused and ensure `npm run lint` and `npm test` pass cleanly.
3. Describe what changed, how you tested it, and reference any related GitHub issue.
