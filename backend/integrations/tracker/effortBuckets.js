/**
 * Map Redmine tracker names (and mock hints) to legacy spend / included.children keys.
 */

/** @typedef {'tasks'|'bugs'|'stories'|'incidents'|'improvements'|'clarifications'|'specifications'|'documentation'|'misc'} EffortChildBucket */

const CHILD_BUCKETS = [
    'tasks',
    'bugs',
    'stories',
    'incidents',
    'improvements',
    'clarifications',
    'specifications',
    'documentation',
    'misc',
];

/**
 * @param {string} [trackerName] Redmine tracker.name
 * @returns {EffortChildBucket}
 */
function effortBucketFromTrackerName(trackerName) {
    const n = String(trackerName || '').toLowerCase();
    if (n.includes('bug')) return 'bugs';
    if (n.includes('incident')) return 'incidents';
    if (n.includes('task')) return 'tasks';
    if (n.includes('story') || n.includes('user story')) return 'stories';
    if (n.includes('improvement')) return 'improvements';
    if (n.includes('clarification')) return 'clarifications';
    if (n.includes('specification')) return 'specifications';
    if (n.includes('documentation') || n.includes('doc')) return 'documentation';
    return 'misc';
}

/**
 * @param {string} trackerName
 * @returns {string} Display type for included issue rows
 */
function effortTypeLabelFromTrackerName(trackerName) {
    const bucket = effortBucketFromTrackerName(trackerName);
    const labels = {
        tasks: 'Task',
        bugs: 'Bug',
        stories: 'Story',
        incidents: 'Incident',
        improvements: 'Improvement',
        clarifications: 'Clarification',
        specifications: 'Specification',
        documentation: 'Documentation',
        misc: 'Issue',
    };
    return labels[bucket] || 'Issue';
}

/**
 * Mock seed helper — optional labels: task, bug, story, …
 * @param {import('./types').TrackerIssue} issue
 * @returns {EffortChildBucket}
 */
function effortBucketForMockIssue(issue) {
    const labels = (issue.labels || []).map((l) => String(l).toLowerCase());
    for (const bucket of CHILD_BUCKETS) {
        const singular = bucket.replace(/s$/, '');
        if (labels.includes(bucket) || labels.includes(singular)) return bucket;
    }
    return 'misc';
}

function emptyChildIncluded() {
    return {
        stories: [],
        improvements: [],
        tasks: [],
        bugs: [],
        incidents: [],
        clarifications: [],
        specifications: [],
        documentation: [],
        misc: [],
    };
}

function emptyChildSpendSeconds() {
    return {
        stories: 0,
        improvements: 0,
        tasks: 0,
        bugs: 0,
        incidents: 0,
        clarifications: 0,
        specifications: 0,
        documentation: 0,
        misc: 0,
    };
}

module.exports = {
    CHILD_BUCKETS,
    effortBucketFromTrackerName,
    effortTypeLabelFromTrackerName,
    effortBucketForMockIssue,
    emptyChildIncluded,
    emptyChildSpendSeconds,
};
