const { cascadePiAfterReleasesUpdate } = require('./piScope');
const { countsTowardRoadmapInventory } = require('../repos/roadmapInventory');

function countPlacedInitiatives(release) {
    return (release?.initiatives || []).filter((pi) => countsTowardRoadmapInventory(pi)).length;
}

function getReleaseById(state, releaseId) {
    return (state.releases || []).find((r) => String(r.id) === String(releaseId));
}

function findCanonicalPi(state, epicLink) {
    const link = String(epicLink);
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === link && !pi._mirrorShell) return pi;
        }
    }
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === link) return pi;
        }
    }
    return null;
}

function findBoInPi(pi, issueKey) {
    return (pi?.businessObjectives || []).find((b) => String(b.issueKey) === String(issueKey));
}

function clonePiShell(canonical) {
    return {
        ...canonical,
        deliveredInRelease: false,
        _mirrorShell: true,
        businessObjectives: (canonical.businessObjectives || []).map((bo) => ({
            ...bo,
            deliveredInRelease: false,
            showOnRoadmap: bo.showOnRoadmap ?? false,
        })),
    };
}

function recomputeReleaseEffort(release) {
    if (!release) return;
    let effort = 0;
    let fEffort = 0;
    let bEffort = 0;
    for (const pi of release.initiatives || []) {
        effort += Number(pi.effort) || 0;
        fEffort += Number(pi.bFrontEnd ?? pi.fEffort) || 0;
        bEffort += Number(pi.bBackEnd ?? pi.bEffort) || 0;
    }
    release.effort = effort;
    release.fEffort = fEffort;
    release.bEffort = bEffort;
}

/** Set FR selection to one release column (mutual exclusivity). */
function setFrSelection(state, op) {
    const epicLink = String(op.epicLink || '');
    const issueKey = String(op.issueKey || '');
    const type = op.planningItemType || 'featureRequest';
    const targetReleaseId = op.targetReleaseId ? String(op.targetReleaseId) : null;

    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) !== epicLink) continue;
            for (const bo of pi.businessObjectives || []) {
                if (String(bo.issueKey) === issueKey) {
                    bo.deliveredInRelease = false;
                }
            }
        }
    }

    if (targetReleaseId) {
        const release = getReleaseById(state, targetReleaseId);
        if (release) {
            let pi = (release.initiatives || []).find((i) => String(i.link) === epicLink);
            if (!pi) {
                const canonical = findCanonicalPi(state, epicLink);
                if (canonical) {
                    pi = clonePiShell(canonical);
                    release.initiatives = release.initiatives || [];
                    release.initiatives.push(pi);
                }
            }
            if (pi) {
                pi.businessObjectives = pi.businessObjectives || [];
                let bo = findBoInPi(pi, issueKey);
                if (!bo) {
                    const canonical = findCanonicalPi(state, epicLink);
                    const srcBo = findBoInPi(canonical, issueKey);
                    bo = srcBo
                        ? { ...srcBo, deliveredInRelease: false, showOnRoadmap: false }
                        : {
                            issueKey,
                            summary: issueKey,
                            description: issueKey,
                            marketValue: 0,
                            deliveredInRelease: false,
                            showOnRoadmap: false,
                            initiativeLink: epicLink,
                        };
                    pi.businessObjectives.push(bo);
                }
                bo.deliveredInRelease = true;
                bo.planningItemType = type;
                bo.initiativeLink = epicLink;
            }
        }
    }

    cascadePiAfterReleasesUpdate(state.releases?.[0]);
}

/** Move a placed epic initiative between release columns. */
function moveInitiative(state, op) {
    const initiativeId = op.initiativeId;
    const toReleaseId = String(op.toReleaseId || '');
    let moved = null;
    let fromRelease = null;

    for (const release of state.releases || []) {
        const idx = (release.initiatives || []).findIndex((i) => i.id === initiativeId);
        if (idx >= 0) {
            moved = release.initiatives[idx];
            fromRelease = release;
            release.initiatives.splice(idx, 1);
            break;
        }
    }
    if (!moved) return;

    const toRelease = getReleaseById(state, toReleaseId);
    if (!toRelease) {
        fromRelease.initiatives.push(moved);
        return;
    }

    moved.deliveredInRelease = true;
    toRelease.initiatives = toRelease.initiatives || [];
    const dup = toRelease.initiatives.findIndex((i) => i.id === moved.id);
    if (dup >= 0) toRelease.initiatives[dup] = moved;
    else toRelease.initiatives.push(moved);

    recomputeReleaseEffort(fromRelease);
    recomputeReleaseEffort(toRelease);
}

/** Replace one release column (piPlanning preserved from existing). */
function replaceRelease(state, op) {
    const releaseId = String(op.releaseId || '');
    const idx = (state.releases || []).findIndex((r) => String(r.id) === releaseId);
    const existing = idx >= 0 ? state.releases[idx] : null;
    const incoming = {
        ...(op.release || {}),
        id: releaseId,
        piPlanning: op.release?.piPlanning ?? existing?.piPlanning,
    };

    // Partial release payloads must not wipe placed epics (e.g. milestone-only edits).
    if (
        existing &&
        countPlacedInitiatives(incoming) < countPlacedInitiatives(existing)
    ) {
        incoming.initiatives = existing.initiatives;
    }

    if (idx >= 0) state.releases[idx] = incoming;
    else state.releases.push(incoming);
    cascadePiAfterReleasesUpdate(state.releases?.[0]);
}

module.exports = {
    setFrSelection,
    moveInitiative,
    replaceRelease,
};
