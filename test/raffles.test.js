const test = require('node:test');
const assert = require('node:assert/strict');

const rafflesMod = require('../src/modules/raffles.js');

test('raffles module enforces max-2 active cap, tracks TH upgrade carryover, and draws winners', () => {
    const state = rafflesMod.ensureRafflesState({});
    const r1 = rafflesMod.createRaffle(state, { title: 'MVP 1', type: 'mvp', mvpScoring: 'weighted' });
    const r2 = rafflesMod.createRaffle(state, { title: 'Upgrades 1', type: 'upgrades', thPerTicket: 5 });
    const r3 = rafflesMod.createRaffle(state, { title: 'Overflow', type: 'mvp' });

    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, false);

    // TH upgrade carryover: +3 TH (0 tickets, 3 carry) then +4 TH -> 1 ticket, 2 carry
    rafflesMod.recordRaffleUpgrade(state, 'Caspr', 3);
    assert.equal(rafflesMod.getRaffleLeaderboard(r2.raffle)[0].tickets, 0);
    rafflesMod.recordRaffleUpgrade(state, 'Caspr', 4);
    const entry = rafflesMod.getRaffleLeaderboard(r2.raffle)[0];
    assert.equal(entry.tickets, 1);
    assert.equal(entry.carryoverTH, 2);

    // Draw winner & verify history move
    const draw = rafflesMod.drawRaffleWinners(state, r2.raffle.id);
    assert.equal(draw.ok, true);
    assert.equal(draw.winners[0].name, 'Caspr');
    assert.equal(state.history.length, 1);
    assert.equal(state.active.length, 1);

    // Cancel remaining
    assert.equal(rafflesMod.cancelRaffle(state, r1.raffle.id).ok, true);
    assert.equal(state.active.length, 0);
});
