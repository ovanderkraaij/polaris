/**
 * Roadmap-relevant Feature Requests in Portfolio:
 * - Linked to an Epic via custom field "Epic link" (integer issue id)
 * - Target version (milestone) due date is today or in the future
 * - Empty epic link or past/no milestone → excluded
 */
const { resolveCustomFieldId } = require('./customFields');

const EPIC_LINK_CF_NAMES = ['Epic link', 'epic_link'];
const DEFAULT_CACHE_TTL_MS = Number(process.env.REDMINE_FR_INDEX_TTL_MS || 120000);

/**
 * @typedef {{ builtAt: number, byEpicId: Map<number, object[]>, all: object[] }} FrIndex
 */

/** @type {{ builtAt: number, roadmap: FrIndex, effort: FrIndex } | null} */
let indexCache = null;

function resetRoadmapFrIndexCache() {
    indexCache = null;
}

function startOfTodayUtc() {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    return d;
}

/**
 * @param {string|undefined|null} dueDateStr ISO date from Redmine version.due_date
 * @param {Date} [ref]
 */
function isFutureMilestoneDueDate(dueDateStr, ref = startOfTodayUtc()) {
    if (!dueDateStr) return false;
    const due = new Date(dueDateStr);
    if (Number.isNaN(due.getTime())) return false;
    due.setUTCHours(0, 0, 0, 0);
    return due >= ref;
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number} projectId
 */
async function getFutureVersionIdSet(client, projectId) {
    const versions = await client.listProjectVersions(projectId);
    const ids = new Set();
    for (const v of versions) {
        if (isFutureMilestoneDueDate(v.due_date)) {
            ids.add(Number(v.id));
        }
    }
    return ids;
}

function extractCustomFieldValue(customFields, fieldId) {
    for (const cf of customFields || []) {
        if (Number(cf.id) === Number(fieldId)) {
            return cf.value;
        }
    }
    return null;
}

function parseEpicLinkValue(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const cleaned = String(raw).trim().replace(/,/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

function issueFixedVersionId(issue) {
    const id = issue.fixed_version?.id ?? issue.fixed_version_id;
    const n = Number(id);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number} projectId
 * @param {number} trackerFrId
 */
async function listAllFeatureRequestIssues(client, projectId, trackerFrId) {
    const all = [];
    let offset = 0;
    const limit = 100;

    while (true) {
        const data = await client.listIssues({
            project_id: projectId,
            tracker_id: trackerFrId,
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
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 */
async function resolveEpicLinkCustomFieldId(client) {
    return resolveCustomFieldId(client, {
        envId: process.env.REDMINE_CF_EPIC_LINK_ID,
        names: EPIC_LINK_CF_NAMES,
        tracker: 'featureRequest',
    });
}

function emptyFrIndex() {
    return { builtAt: 0, byEpicId: new Map(), all: [] };
}

function pushToFrIndex(index, epicLinkId, mapped) {
    index.all.push(mapped);
    if (!index.byEpicId.has(epicLinkId)) {
        index.byEpicId.set(epicLinkId, []);
    }
    index.byEpicId.get(epicLinkId).push(mapped);
}

/**
 * Build roadmap (future milestone) and effort (all Epic-link FRs) indexes in one scan.
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {{ projectId: number, trackerFrId: number, epicLinkCfId: number, mapIssue: (issue: object) => object, ttlMs?: number }} opts
 */
async function buildFrIndexes(client, opts) {
    const ttlMs = opts.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    if (indexCache && Date.now() - indexCache.builtAt < ttlMs) {
        return indexCache;
    }

    const futureVersionIds = await getFutureVersionIdSet(client, opts.projectId);
    const rawIssues = await listAllFeatureRequestIssues(
        client,
        opts.projectId,
        opts.trackerFrId
    );

    const roadmap = emptyFrIndex();
    const effort = emptyFrIndex();
    const builtAt = Date.now();

    for (const issue of rawIssues) {
        const epicLinkRaw = extractCustomFieldValue(issue.custom_fields, opts.epicLinkCfId);
        const epicLinkId = parseEpicLinkValue(epicLinkRaw);
        if (!epicLinkId) continue;

        const versionId = issueFixedVersionId(issue);
        const mapped = {
            ...opts.mapIssue(issue),
            epicLinkId,
            fixedVersionId: versionId,
        };

        pushToFrIndex(effort, epicLinkId, mapped);

        if (versionId && futureVersionIds.has(versionId)) {
            pushToFrIndex(roadmap, epicLinkId, mapped);
        }
    }

    roadmap.builtAt = builtAt;
    effort.builtAt = builtAt;
    indexCache = { builtAt, roadmap, effort };
    return indexCache;
}

/** @deprecated internal alias */
async function buildRoadmapFrIndex(client, opts) {
    const indexes = await buildFrIndexes(client, opts);
    return indexes.roadmap;
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number|string} epicId
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number, ttlMs?: number }} opts
 */
async function getRoadmapFeatureRequestsForEpic(client, epicId, mapIssue, opts) {
    const eid = Number(epicId);
    if (!Number.isFinite(eid)) return [];

    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) {
        console.warn(
            '[easyredmine] Epic link custom field not found — cannot list FRs for epic',
            eid
        );
        return [];
    }

    const indexes = await buildFrIndexes(client, {
        projectId: opts.projectId,
        trackerFrId: opts.trackerFrId,
        epicLinkCfId,
        mapIssue,
        ttlMs: opts.ttlMs,
    });

    return indexes.roadmap.byEpicId.get(eid) || [];
}

/**
 * All FRs linked to an epic via Epic link CF (any milestone) — for effort/spent rollup.
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number|string} epicId
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number, ttlMs?: number }} opts
 */
async function getEffortFeatureRequestsForEpic(client, epicId, mapIssue, opts) {
    const eid = Number(epicId);
    if (!Number.isFinite(eid)) return [];

    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) {
        console.warn(
            '[easyredmine] Epic link custom field not found — cannot roll up effort for epic',
            eid
        );
        return [];
    }

    const indexes = await buildFrIndexes(client, {
        projectId: opts.projectId,
        trackerFrId: opts.trackerFrId,
        epicLinkCfId,
        mapIssue,
        ttlMs: opts.ttlMs,
    });

    return indexes.effort.byEpicId.get(eid) || [];
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number, ttlMs?: number }} opts
 */
async function getAllRoadmapFeatureRequests(client, mapIssue, opts) {
    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) {
        console.warn('[easyredmine] Epic link custom field not found — no roadmap FRs');
        return [];
    }

    const indexes = await buildFrIndexes(client, {
        projectId: opts.projectId,
        trackerFrId: opts.trackerFrId,
        epicLinkCfId,
        mapIssue,
        ttlMs: opts.ttlMs,
    });

    return indexes.roadmap.all;
}

/**
 * All Portfolio FRs linked to an epic via Epic link CF (any milestone).
 * Used for portfolio import review and epic fetch — not the future-milestone roadmap filter.
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {(issue: object) => object} mapIssue
 * @param {{ projectId: number, trackerFrId: number, ttlMs?: number }} opts
 */
async function getAllEffortFeatureRequests(client, mapIssue, opts) {
    const epicLinkCfId = await resolveEpicLinkCustomFieldId(client);
    if (!epicLinkCfId) {
        console.warn('[easyredmine] Epic link custom field not found — no linked FRs');
        return [];
    }

    const indexes = await buildFrIndexes(client, {
        projectId: opts.projectId,
        trackerFrId: opts.trackerFrId,
        epicLinkCfId,
        mapIssue,
        ttlMs: opts.ttlMs,
    });

    return indexes.effort.all;
}

module.exports = {
    EPIC_LINK_CF_NAMES,
    isFutureMilestoneDueDate,
    parseEpicLinkValue,
    issueFixedVersionId,
    getFutureVersionIdSet,
    listAllFeatureRequestIssues,
    buildFrIndexes,
    buildRoadmapFrIndex,
    getRoadmapFeatureRequestsForEpic,
    getEffortFeatureRequestsForEpic,
    getAllRoadmapFeatureRequests,
    getAllEffortFeatureRequests,
    resolveEpicLinkCustomFieldId,
    resetRoadmapFrIndexCache,
};
