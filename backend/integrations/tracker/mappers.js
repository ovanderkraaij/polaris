/**
 * Map normalized tracker shapes to legacy Polaris/Jira-compatible API responses.
 * Removed in Phase 2+ when the frontend uses tracker types directly.
 */

/** Bump when effort cache shape changes (e.g. FR → nfr bucket). */
const {
    emptyChildIncluded,
    emptyChildSpendSeconds,
    effortTypeLabelFromTrackerName,
} = require('./effortBuckets');
const { resolveEpicThemes } = require('./epicThemes');
const { resolveEpicPrograms } = require('./epicPrograms');
const { normalizeStoryPoints } = require('./storyPoints');

const EFFORT_CACHE_VERSION = 3;

/** @param {number|string} id */
function issueKey(id) {
    return String(id);
}

/**
 * @param {import('./types').PlanningItem} item
 * @param {number|string} epicId
 */
function planningItemToLegacyBO(item, epicId) {
    return {
        issueKey: issueKey(item.id),
        summary: item.title,
        description: item.description || item.title,
        marketValue: item.businessValue,
        storyPoints: normalizeStoryPoints(item.storyPoints),
        showOnRoadmap: false,
        deliveredInRelease: false,
        initiative: issueKey(epicId),
        initiativeLink: issueKey(epicId),
        planningItemType: item.type,
        linkedFeatureRequestId: item.linkedFeatureRequestId
            ? issueKey(item.linkedFeatureRequestId)
            : undefined,
        fixedVersionName: item.fixedVersionName || null,
    };
}

/**
 * @param {import('./types').TrackerIssue} fr
 * @param {number|string} epicId
 */
function featureRequestToLegacyBO(fr, epicId) {
    return {
        issueKey: issueKey(fr.id),
        summary: fr.subject,
        description: fr.description || fr.subject,
        status: fr.status || '',
        updatedOn: fr.updatedOn || null,
        marketValue: Number(fr.businessValue) || 0,
        storyPoints: normalizeStoryPoints(fr.storyPoints),
        showOnRoadmap: false,
        deliveredInRelease: false,
        initiative: issueKey(epicId),
        initiativeLink: issueKey(epicId),
        planningItemType: 'featureRequest',
        fixedVersionName: fr.fixedVersionName || null,
    };
}

/**
 * @param {import('./mock/adapter').createMockTracker extends (...args: any) => infer R ? R : never} epic
 * @param {number|string} epicId
 */
function epicToLegacyIssueFetch(epic, epicId, featureRequests) {
    const bos = (featureRequests || epic.featureRequests || []).map((fr) =>
        featureRequestToLegacyBO(fr, epicId)
    );
    const tickets = (epic.issues || []).map((issue) => issueToLegacyTicket(issue, epicId));

    return {
        key: issueKey(epicId),
        allowed: true,
        issuetype: 'Epic',
        summary: epic.subject,
        status: epic.status,
        updatedOn: epic.updatedOn || null,
        description: epic.description || epic.subject,
        labels: epic.tags || epic.labels || [],
        tags: epic.tags || epic.labels || [],
        themes: resolveEpicThemes(epicId, epic),
        domains: resolveEpicPrograms(epicId, epic),
        marketValue:
            epic.marketValue != null && Number.isFinite(Number(epic.marketValue))
                ? Number(epic.marketValue)
                : undefined,
        businessObjectives: bos,
        tickets,
        teamIds: [],
        productManager: null,
        drives: [],
    };
}

/**
 * @param {import('./types').TrackerIssue} issue
 * @param {number|string} [parentKey]
 */
function issueToLegacyTicket(issue, parentKey) {
    return {
        id: issue.id,
        link: issueKey(issue.id),
        key: issueKey(issue.id),
        title: issue.subject,
        jiraTitle: issue.subject,
        summary: issue.subject,
        jiraStatus: issue.status,
        jiraType: 'Issue',
        issuetype: 'Issue',
        description: issue.description || '',
        labels: issue.tags || issue.labels || [],
        parentLink: parentKey != null ? issueKey(parentKey) : undefined,
        linkedBOs: [],
        businessObjectives: [],
    };
}

/**
 * @param {Awaited<ReturnType<import('./mock/adapter').createMockTracker>>['getEpicEffort']>} effort
 */
function effortToLegacySpend(epicKey, effort) {
    if (!effort) return null;

    const epicId = Number(epicKey);
    let piSeconds = 0;
    let nfrSeconds = 0;

    const piItem = {
        key: issueKey(epicKey),
        summary: effort.epicSubject,
        seconds: 0,
        statusName: 'open',
        type: 'Epic',
    };
    const featureRequests = [];
    const epics = [];
    const childSpend = emptyChildSpendSeconds();
    const children = emptyChildIncluded();

    for (const row of effort.byIssue || []) {
        const seconds = Math.round((row.hours || 0) * 3600);
        const item = {
            key: issueKey(row.id),
            summary: row.subject,
            seconds,
            statusName: row.status,
            type: 'Issue',
        };

        const isEpicRow =
            Number(row.id) === epicId || row.tracker === 'epic';
        const isFrRow = row.tracker === 'featureRequest';

        if (isEpicRow) {
            piSeconds += seconds;
            piItem.seconds = seconds;
            piItem.statusName = row.status || piItem.statusName;
            piItem.summary = row.subject || piItem.summary;
            continue;
        }

        if (isFrRow) {
            nfrSeconds += seconds;
            featureRequests.push({
                ...item,
                type: 'Feature Request',
            });
            continue;
        }

        const bucket = row.effortBucket || 'misc';
        if (Object.prototype.hasOwnProperty.call(childSpend, bucket)) {
            childSpend[bucket] += seconds;
            children[bucket].push({
                ...item,
                type:
                    row.trackerName != null
                        ? effortTypeLabelFromTrackerName(row.trackerName)
                        : effortTypeLabelFromTrackerName(bucket),
            });
        } else {
            childSpend.misc += seconds;
            children.misc.push(item);
        }
    }

    const executionSeconds = Object.values(childSpend).reduce((sum, n) => sum + n, 0);
    const totalSeconds = piSeconds + nfrSeconds + executionSeconds;
    const epicChildCount = Object.values(children).reduce(
        (sum, list) => sum + list.length,
        0
    );

    return {
        piKey: issueKey(epicKey),
        piSummary: effort.epicSubject,
        totalSeconds,
        spendSeconds: {
            pi: piSeconds,
            initiatives: 0,
            epics: 0,
            nfr: nfrSeconds,
            ...childSpend,
        },
        included: {
            pi: piItem,
            initiatives: [],
            epics,
            featureRequests,
            children,
        },
        meta: {
            ...(effort.meta || {}),
            effortCacheVersion: EFFORT_CACHE_VERSION,
            startedAt: Date.now(),
            finishedAt: Date.now(),
            durationMs: 0,
            nodeCounts: {
                total: featureRequests.length + epicChildCount + 1,
                initiatives: 0,
                epics: epics.length,
                epicChildren: epicChildCount,
                featureRequests: featureRequests.length,
            },
        },
    };
}

module.exports = {
    EFFORT_CACHE_VERSION,
    issueKey,
    planningItemToLegacyBO,
    featureRequestToLegacyBO,
    epicToLegacyIssueFetch,
    issueToLegacyTicket,
    effortToLegacySpend,
};
