const { effortBucketFromTrackerName } = require('../effortBuckets');

/**
 * List non-epic, non-FR issues under a parent in Portfolio (tasks, bugs, …).
 *
 * @param {{ listIssues: (params: object) => Promise<{ issues?: object[] }> }} client
 * @param {number} projectId
 * @param {number|string} parentId
 */
async function listExecutionIssuesUnderParent(client, projectId, parentId) {
    const all = [];
    let offset = 0;
    const limit = 100;

    while (true) {
        const data = await client.listIssues({
            project_id: projectId,
            parent_id: parentId,
            status_id: '*',
            limit,
            offset,
        });
        const batch = data?.issues || [];
        all.push(...batch);
        const total = data?.total_count ?? batch.length;
        offset += batch.length;
        if (!batch.length || offset >= total) break;
    }

    return all;
}

/**
 * @param {object} issue Raw Redmine issue
 * @param {(issue: object) => import('../types').TrackerIssue} mapIssue
 */
function toExecutionRow(issue, mapIssue) {
    const mapped = mapIssue(issue);
    if (mapped.tracker === 'epic' || mapped.tracker === 'featureRequest') {
        return null;
    }
    const trackerName = issue.tracker?.name || '';
    return {
        id: mapped.id,
        subject: mapped.subject,
        status: mapped.status,
        tracker: 'issue',
        effortBucket: effortBucketFromTrackerName(trackerName),
        trackerName,
    };
}

/**
 * Execution issues under epic (direct) and under each FR child.
 *
 * @param {{ listIssues: (params: object) => Promise<{ issues?: object[] }> }} client
 * @param {number} projectId
 * @param {number|string} epicId
 * @param {import('../types').TrackerIssue[]} frs
 * @param {(issue: object) => import('../types').TrackerIssue} mapIssue
 */
async function collectExecutionIssuesForEpic(client, projectId, epicId, frs, mapIssue) {
    const seen = new Set();
    const rows = [];

    const addBatch = (issues) => {
        for (const issue of issues) {
            const row = toExecutionRow(issue, mapIssue);
            if (!row || seen.has(row.id)) continue;
            seen.add(row.id);
            rows.push(row);
        }
    };

    addBatch(await listExecutionIssuesUnderParent(client, projectId, epicId));
    for (const fr of frs) {
        addBatch(await listExecutionIssuesUnderParent(client, projectId, fr.id));
    }

    return rows;
}

module.exports = {
    listExecutionIssuesUnderParent,
    collectExecutionIssuesForEpic,
};
