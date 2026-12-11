const test = require('node:test');
const assert = require('node:assert/strict');

const {
    extractRoundFromPayload,
    extractBlockIdFromPayload,
    formatDurationSeconds,
    extractRoundDurationCore,
    parseTimerToSeconds,
    getTacticalDirective
} = require('../src/modules/arena-parsers.js');

test('arena-parsers extracts rounds, block IDs, and durations accurately', () => {
    assert.equal(extractRoundFromPayload({ data: { roundNumber: '979,660' } }), 979660);
    assert.equal(extractRoundFromPayload({ round: 100 }), null);
    assert.equal(extractBlockIdFromPayload({ blockHeight: 1450123 }), 1450123);

    assert.equal(formatDurationSeconds(3665), '01:01:05');
    assert.equal(extractRoundDurationCore({ duration: '4:12' }), '00:04:12');
    assert.equal(extractRoundDurationCore(null, 979660, { round: 979660, durationSec: 125 }), '00:02:05');
    assert.equal(parseTimerToSeconds('00:02:05'), 125);
    assert.match(getTacticalDirective(16), /16x Multiplier Active/);
    assert.match(getTacticalDirective(1), /Conserve Mode/);
});
