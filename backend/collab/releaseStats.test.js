const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { assertReleaseMutationSafe, countRoadmapPlacementStats } = require('./releaseStats');

function makeState(releaseSpecs) {
    return {
        releases: releaseSpecs.map((spec) => ({
            id: spec.id,
            title: spec.title || spec.id,
            initiatives: (spec.inits || []).map((init) => ({
                link: init.link,
                deliveredInRelease: true,
                businessObjectives: (init.frs || []).map((fr) => ({
                    issueKey: fr.key,
                    deliveredInRelease: fr.in === true,
                })),
            })),
        })),
    };
}

describe('releaseStats', () => {
    it('countRoadmapPlacementStats tallies initiatives and placed FRs', () => {
        const state = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [{ key: '101', in: true }] }] },
            { id: 'r2', inits: [{ link: '100', frs: [{ key: '102', in: true }] }] },
        ]);
        const stats = countRoadmapPlacementStats(state);
        assert.equal(stats.placedFr, 2);
        assert.equal(stats.totalInits, 2);
        assert.equal(stats.byRelease.get('r1').frIn, 1);
        assert.equal(stats.byRelease.get('r2').frIn, 1);
    });

    it('assertReleaseMutationSafe rejects clearing all FR placements', () => {
        const before = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [{ key: '101', in: true }] }] },
        ]);
        const after = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [{ key: '101', in: false }] }] },
        ]);
        assert.throws(
            () => assertReleaseMutationSafe(before, after, 'releases.update'),
            /would remove all feature placements/,
        );
    });

    it('assertReleaseMutationSafe rejects clearing a release column', () => {
        const before = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [] }] },
            { id: 'r2', inits: [{ link: '200', frs: [] }] },
        ]);
        const after = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [] }] },
            { id: 'r2', inits: [] },
        ]);
        assert.throws(
            () => assertReleaseMutationSafe(before, after, 'releases.update'),
            /would clear release column r2/,
        );
    });

    it('assertReleaseMutationSafe allows targeted FR moves', () => {
        const before = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [{ key: '101', in: true }] }] },
            { id: 'r2', inits: [{ link: '100', frs: [{ key: '101', in: false }] }] },
        ]);
        const after = makeState([
            { id: 'r1', inits: [{ link: '100', frs: [{ key: '101', in: false }] }] },
            { id: 'r2', inits: [{ link: '100', frs: [{ key: '101', in: true }] }] },
        ]);
        assert.doesNotThrow(() =>
            assertReleaseMutationSafe(before, after, 'roadmap.setFrSelection'),
        );
    });
});
