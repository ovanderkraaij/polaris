const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { countsTowardRoadmapInventory } = require('./roadmapInventory');

describe('countsTowardRoadmapInventory', () => {
    it('ignores mirror shells and undelivered copies', () => {
        assert.equal(
            countsTowardRoadmapInventory({
                link: '11275',
                candidate: false,
                deliveredInRelease: false,
                _mirrorShell: true,
            }),
            false
        );
        assert.equal(
            countsTowardRoadmapInventory({
                link: '11275',
                candidate: false,
                deliveredInRelease: false,
            }),
            false
        );
    });

    it('counts a delivered non-mirror epic on the roadmap', () => {
        assert.equal(
            countsTowardRoadmapInventory({
                link: '11275',
                candidate: false,
                deliveredInRelease: true,
            }),
            true
        );
    });
});
