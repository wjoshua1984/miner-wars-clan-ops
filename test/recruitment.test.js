const test = require('node:test');
const assert = require('node:assert/strict');
const { createRecruitmentEngine } = require('../src/modules/recruitment');

test('recruitment module generates Founding Clan and standard theme infographic HTML', () => {
    const engine = createRecruitmentEngine({});
    const ffHtml = engine.buildRecruitmentInfographicHtml({
        clanName: 'Finding Freedom',
        clanId: '47806',
        clanSize: '42',
        openSeats: '8',
        clanPower: '8,384.73 TH/s',
        clanRank: '12',
        leagueName: 'Horizon VI',
        blocksWonToday: '3',
        blocksWonWeek: '18',
        blocksWonLastCycle: '24'
    });
    assert.ok(ffHtml.includes('FINDING FREEDOM'));
    assert.ok(ffHtml.includes('47806'));
    assert.ok(ffHtml.includes('Horizon VI'));
    assert.ok(ffHtml.includes('window.__renderInfographic'));

    const otherHtml = engine.buildRecruitmentInfographicHtml({
        clanName: 'Other Squad',
        clanId: '99999',
        clanSize: '20',
        openSeats: '30',
        clanPower: '1,200 TH/s',
        clanRank: '5',
        leagueName: 'Dune IV'
    });
    assert.ok(otherHtml.includes('OTHER SQUAD'));
    assert.ok(otherHtml.includes('99999'));
});
