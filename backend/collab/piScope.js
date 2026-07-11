const { unassignFrAllTeams } = require('./piSprint');

function parseFrKey(frKey) {
    const parts = String(frKey).split('::');
    if (parts.length >= 3) {
        return {
            epicLink: parts[0],
            type: parts[1],
            id: parts.slice(2).join('::'),
        };
    }
    return { epicLink: parts[0] || '', id: parts[1] || '' };
}

/** FR is in PI scope when deliveredInRelease on R0 (matches getUniqueBOsForRelease planning mode). */
function frKeyInPiScope(release, frKey) {
    if (!release) return false;
    const { epicLink, id } = parseFrKey(frKey);
    if (!epicLink || !id) return false;

    for (const pi of release.initiatives || []) {
        if (pi._mirrorShell) continue;
        if (String(pi.link) !== String(epicLink)) continue;
        for (const bo of pi.businessObjectives || []) {
            if (String(bo.issueKey) === String(id) && bo.deliveredInRelease === true) {
                return true;
            }
        }
    }
    return false;
}

/** Drop sprint assignments for FRs no longer in R0 Priorities In. */
function cascadePiAfterReleasesUpdate(release) {
    if (!release?.piPlanning?.sprintByFr) return;
    const keys = Object.keys(release.piPlanning.sprintByFr);
    for (const frKey of keys) {
        if (!frKeyInPiScope(release, frKey)) {
            unassignFrAllTeams(release.piPlanning.sprintByFr, frKey);
        }
    }
}

module.exports = {
    parseFrKey,
    frKeyInPiScope,
    cascadePiAfterReleasesUpdate,
};
