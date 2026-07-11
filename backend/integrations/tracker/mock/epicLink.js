const { TRACKER_KIND } = require('../types');
const { isUnlinkedPortfolioFr } = require('../unlinkedFeatureRequests');

/**
 * FRs linked to an epic via Epic link CF (detached model) or legacy parentId.
 * @param {import('./repository').MockRedmineRepository} repo
 * @param {number|string} epicId
 */
function featureRequestsForEpic(repo, epicId) {
    const eid = Number(epicId);
    return repo.issues.filter((i) => {
        if (i.tracker !== TRACKER_KIND.FEATURE_REQUEST) return false;
        if (Number(i.epicLinkId) === eid) return true;
        if (i.parentId === eid) return true;
        return false;
    });
}

/**
 * @param {import('./repository').MockRedmineRepository} repo
 * @param {number|string} epicId
 * @param {Array<number|string>} frIds
 */
function linkFeatureRequestsToEpic(repo, epicId, frIds) {
    const eid = Number(epicId);
    if (!Number.isFinite(eid)) {
        return { success: false, error: 'INVALID_EPIC_ID' };
    }

    const epic = repo.findById(eid);
    if (!epic || epic.tracker !== TRACKER_KIND.EPIC) {
        return { success: false, error: 'EPIC_NOT_FOUND' };
    }

    const ids = [...new Set((frIds || []).map((id) => Number(id)).filter(Number.isFinite))];
    if (!ids.length) {
        return { success: true, linked: [] };
    }

    const linked = [];
    const errors = [];

    for (const frId of ids) {
        const fr = repo.findById(frId);
        if (!fr || fr.tracker !== TRACKER_KIND.FEATURE_REQUEST) {
            errors.push({ id: frId, error: 'NOT_FOUND' });
            continue;
        }
        if (!isUnlinkedPortfolioFr(fr)) {
            errors.push({ id: frId, error: 'ALREADY_LINKED' });
            continue;
        }
        repo.updateIssue(frId, { epicLinkId: eid, parentId: null });
        linked.push(frId);
    }

    if (!linked.length && errors.length) {
        return { success: false, error: 'LINK_FAILED', errors };
    }

    return {
        success: true,
        linked,
        errors: errors.length ? errors : undefined,
    };
}

/**
 * Clear Epic link CF on detached FRs pointing at epicId (epic may already be deleted).
 * @param {import('./repository').MockRedmineRepository} repo
 * @param {number|string} epicId
 */
function unlinkFeatureRequestsFromEpic(repo, epicId) {
    const eid = Number(epicId);
    if (!Number.isFinite(eid)) {
        return { success: false, error: 'INVALID_EPIC_ID' };
    }

    const unlinked = [];
    for (const issue of repo.issues) {
        if (issue.tracker !== TRACKER_KIND.FEATURE_REQUEST) continue;
        if (Number(issue.epicLinkId) !== eid) continue;
        repo.updateIssue(issue.id, { epicLinkId: null });
        unlinked.push(issue.id);
    }

    return { success: true, unlinked };
}

module.exports = {
    featureRequestsForEpic,
    linkFeatureRequestsToEpic,
    unlinkFeatureRequestsFromEpic,
};
