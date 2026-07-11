const { FR_EXCLUDED_STATUSES } = require('../types');
const { normalizeStoryPoints } = require('../storyPoints');

/**
 * Build deduplicated planning items for an Epic.
 *
 * Rules:
 * - Feature Request with an "implements" Issue → show Issue only, hide FR
 * - Feature Request without implementation → show FR (unless excluded status)
 * - Issue under epic not hidden as someone's implementation → show Issue
 * - Multiple FRs → same Issue → Issue once
 *
 * @param {import('./repository').MockRedmineRepository} repo
 * @param {number|string} epicId
 * @param {{ includeExcludedFr?: boolean }} [options]
 * @returns {import('../types').PlanningItem[]}
 */
function getPlanningItemsForEpic(repo, epicId, options = {}) {
    const epic = repo.findById(epicId);
    if (!epic || epic.tracker !== 'epic') {
        return [];
    }

    const eid = Number(epicId);
    const { featureRequestsForEpic } = require('./epicLink');
    const frs = featureRequestsForEpic(repo, eid);
    const children = repo.childrenOf(eid);
    const issuesUnderEpic = children.filter((i) => i.tracker === 'issue');

    const implMap = repo.implementationMapForEpic(eid);
    const implementationIssueIds = new Set(implMap.values());
    const issueIdToFrId = new Map();
    for (const [frId, issueId] of implMap.entries()) {
        issueIdToFrId.set(issueId, frId);
    }

    /** @type {import('../types').PlanningItem[]} */
    const items = [];

    for (const fr of frs) {
        if (implMap.has(fr.id)) continue;
        if (!options.includeExcludedFr && FR_EXCLUDED_STATUSES.has(String(fr.status || '').toLowerCase())) {
            continue;
        }
        items.push(toPlanningItem(fr, eid, 'featureRequest'));
    }

    for (const issue of issuesUnderEpic) {
        const linkedFrId = issueIdToFrId.get(issue.id);
        items.push(toPlanningItem(issue, eid, 'issue', linkedFrId));
    }

    // Issues that implement an FR but are not direct children of epic (parentId = FR)
    for (const [frId, issueId] of implMap.entries()) {
        if (issuesUnderEpic.some((i) => i.id === issueId)) continue;
        const issue = repo.findById(issueId);
        if (!issue || issue.tracker !== 'issue') continue;
        if (items.some((p) => p.type === 'issue' && p.id === issue.id)) continue;
        items.push(toPlanningItem(issue, eid, 'issue', frId));
    }

    items.sort((a, b) => {
        if (b.businessValue !== a.businessValue) return b.businessValue - a.businessValue;
        return String(a.title).localeCompare(String(b.title));
    });

    return items;
}

/**
 * @param {import('../types').TrackerIssue} issue
 * @param {number} epicId
 * @param {import('../types').PlanningItemType} type
 * @param {number} [linkedFeatureRequestId]
 * @returns {import('../types').PlanningItem}
 */
function toPlanningItem(issue, epicId, type, linkedFeatureRequestId) {
    return {
        type,
        id: issue.id,
        epicId,
        title: issue.subject,
        description: issue.description || '',
        businessValue: Number(issue.businessValue) || 0,
        storyPoints: normalizeStoryPoints(issue.storyPoints),
        status: issue.status || 'unknown',
        labels: issue.labels || [],
        ...(linkedFeatureRequestId != null ? { linkedFeatureRequestId } : {}),
    };
}

module.exports = {
    getPlanningItemsForEpic,
    toPlanningItem,
};
