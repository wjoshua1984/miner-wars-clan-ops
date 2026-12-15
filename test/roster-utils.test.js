const test = require('node:test');
const assert = require('node:assert/strict');

const {
    extractMembersFromClanDataCore,
    pairRosterRenames
} = require('../src/modules/roster-utils.js');

test('extractMembersFromClanDataCore enforces clan match and extracts member array', () => {
    const valid = { data: { clan: { id: 47806, name: 'Finding Freedom', members: [{ name: 'Caspr', power: 1000 }] } } };
    const wrongClan = { data: { clan: { id: 99999, name: 'Other Clan', members: [{ name: 'Bob', power: 500 }] } } };

    assert.equal(extractMembersFromClanDataCore(valid, { clanId: '47806', clanName: 'Finding Freedom' }).length, 1);
    assert.equal(extractMembersFromClanDataCore(wrongClan, { clanId: '47806', clanName: 'Finding Freedom' }).length, 0);
});

test('pairRosterRenames pairs simultaneous leave and join with matching hashrate', () => {
    const departed = [{ name: 'OldNick', power: 1000, efficiency: 15 }];
    const joined = [{ name: 'NewNick', power: 1010, efficiency: 15 }];
    const renames = pairRosterRenames(departed, joined);

    assert.equal(renames.length, 1);
    assert.equal(renames[0].oldName, 'OldNick');
    assert.equal(renames[0].newName, 'NewNick');
    assert.equal(departed.length, 0);
    assert.equal(joined.length, 0);
});
