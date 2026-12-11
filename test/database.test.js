const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ClanDatabase = require('../src/database.js');

function withTempDb(fn) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-ci-test-'));
    let db = null;
    try {
        db = new ClanDatabase(tmpDir);
        db.data.config.clanName = 'Finding Freedom';
        fn(db, tmpDir);
    } finally {
        if (db && db._saveTimer) {
            clearTimeout(db._saveTimer);
            db._saveTimer = null;
        }
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

test('ClanDatabase initializes default schema and records completed blocks', () => {
    withTempDb((db) => {
        db.recordCompletedBlock({
            round: 980001,
            multiplier: 4,
            winnerClan: 'Finding Freedom',
            winnerMvp: 'Caspr',
            winningPower: '1,250.00 TH/s',
            isOurClan: true
        });
        assert.equal(db.data.blockHistory.length, 1);
        assert.equal(db.data.blockHistory[0].winnerMvp, 'Caspr');
        assert.equal(db.getDailyRecord().blocksWon, 4);
        assert.equal(db.getWeeklyRecord().topContributors['Caspr'], 4);
    });
});

test('reassignBlockWinner updates daily/weekly ledgers, raffles, and Telegram metadata', () => {
    withTempDb((db) => {
        const created = db.createRaffle({
            title: 'Weekly MVP Raffle',
            type: 'mvp',
            mvpScoring: 'weighted',
            startsAt: new Date(Date.now() - 60000).toISOString(),
            endsAt: new Date(Date.now() + 3600000).toISOString()
        });
        const raffle = created.raffle || created;

        const today = db.getDailyRecord();
        const week = db.getWeeklyRecord();
        today.blocksWon = 16;
        week.blocksWon = 16;
        today.contributors['Finding Freedom Squad'] = 16;
        week.topContributors['Finding Freedom Squad'] = 16;

        db.recordCompletedBlock({
            round: 979660,
            multiplier: 16,
            winnerClan: 'Finding Freedom',
            winnerMvp: 'Finding Freedom Squad',
            winningPower: '8,371.44 TH/s',
            isOurClan: true,
            skipLedgerIncrement: true,
            telegramAlert: { chatId: '-100123', messageId: 999, isFallbackSquad: true }
        });

        const res = db.reassignBlockWinner(979660, 'Caspr', '1,250.00 TH/s');
        assert.equal(res.ok, true);
        assert.equal(res.changed, true);
        assert.equal(today.contributors['Finding Freedom Squad'], undefined);
        assert.equal(today.contributors['Caspr'], 16);
        assert.equal(week.topContributors['Caspr'], 16);
        assert.equal(res.entry.telegramAlert.isFallbackSquad, false);

        const board = db.getRaffleLeaderboard(raffle);
        assert.equal(board.length, 1);
        assert.equal(board[0].name, 'Caspr');
        assert.equal(board[0].tickets, 16);
    });
});

test('saveNow writes atomically and protects main ledger when initFailed is true', () => {
    withTempDb((db, tmpDir) => {
        db.data.config.clanId = '47806';
        db.saveNow();
        assert.equal(fs.existsSync(path.join(tmpDir, 'clan_ledger.json')), true);

        db.initFailed = true;
        db.data.config.leagueName = 'Horizon VI';
        db.saveNow();
        assert.equal(fs.existsSync(path.join(tmpDir, 'clan_ledger.json.recovery.json')), true);
    });
});
