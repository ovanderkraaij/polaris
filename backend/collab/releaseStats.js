const { countsTowardRoadmapInventory } = require('../repos/roadmapInventory');

function countRoadmapPlacementStats(state) {
    const byRelease = new Map();
    let placedFr = 0;
    let totalInits = 0;

    for (const release of state?.releases || []) {
        const releaseId = String(release.id);
        let inits = 0;
        let frIn = 0;
        for (const pi of release.initiatives || []) {
            if (!pi?.link) continue;
            inits += 1;
            for (const bo of pi.businessObjectives || []) {
                if (bo?.deliveredInRelease === true) frIn += 1;
            }
            if (countsTowardRoadmapInventory(pi)) {
                /* epic placement tracked via totalInits */
            }
        }
        byRelease.set(releaseId, { inits, frIn });
        totalInits += inits;
        placedFr += frIn;
    }

    return { byRelease, placedFr, totalInits };
}

/**
 * Reject collab mutations that would clear release columns or all FR placements.
 * @param {object} beforeState
 * @param {object} afterState
 * @param {string} opType
 */
function assertReleaseMutationSafe(beforeState, afterState, opType) {
    const before = countRoadmapPlacementStats(beforeState);
    const after = countRoadmapPlacementStats(afterState);

    if (before.placedFr > 0 && after.placedFr === 0) {
        throw new Error(
            `Collab op rejected (${opType}): would remove all feature placements from the roadmap`,
        );
    }

    for (const [releaseId, stats] of before.byRelease) {
        const afterStats = after.byRelease.get(releaseId);
        if (stats.inits > 0 && (!afterStats || afterStats.inits === 0)) {
            throw new Error(
                `Collab op rejected (${opType}): would clear release column ${releaseId}`,
            );
        }
    }
}

module.exports = {
    countRoadmapPlacementStats,
    assertReleaseMutationSafe,
};
