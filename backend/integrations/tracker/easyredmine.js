const { createReadonlyRedmineClient, isReadonlyMode } = require('./easyredmine/client');
const { sumHoursForIssue } = require('./easyredmine/effort');
const { collectExecutionIssuesForEpic } = require('./easyredmine/executionIssues');
const { extractTagsFromRedmineIssue } = require('./easyredmine/tags');
const { resolveCustomFieldPayload } = require('./easyredmine/customFields');
const {
    getRoadmapFeatureRequestsForEpic,
    getEffortFeatureRequestsForEpic,
    getAllRoadmapFeatureRequests,
    getAllEffortFeatureRequests,
    resetRoadmapFrIndexCache,
    EPIC_LINK_CF_NAMES,
} = require('./easyredmine/roadmapFeatureRequests');
const {
    ensureVersionIndex,
    resolveVersionIdByReleaseTitle,
} = require('./easyredmine/milestones');
const { themesFromRedmineCustomFields } = require('./redmineThemes');
const { programsFromRedmineCustomFields } = require('./redminePrograms');
const {
    themesCustomFieldsForWrite,
    programsCustomFieldsForWrite,
} = require('./easyredmine/epicMetadataWrite');
const { FR_EXCLUDED_STATUSES } = require('./types');
const { isEpicCreateEnabled, wrapEpicDescription } = require('./epicCreate');
const {
    listUnlinkedPortfolioFeatureRequests,
    linkFeatureRequestsToEpicOnRedmine,
    unlinkFeatureRequestsFromEpicOnRedmine,
} = require('./easyredmine/epicLinkWrite');
const {
    normalizeStoryPoints,
    storyPointsFromIssue,
} = require('./storyPoints');

const NOT_CONFIGURED =
    'Easy Redmine tracker is not configured. Set REDMINE_URL and REDMINE_API_KEY, or TRACKER_PROVIDER=mock for local development.';

const PORTFOLIO_PROJECT_ID = Number(process.env.REDMINE_PORTFOLIO_PROJECT_ID || 381);
const TRACKER_EPIC_ID = Number(process.env.REDMINE_TRACKER_EPIC_ID || 8);
const TRACKER_FR_ID = Number(process.env.REDMINE_TRACKER_FR_ID || 10);
const STATUS_NEW = Number(process.env.REDMINE_IMPORT_STATUS_ID || 2);

function notConfigured(method) {
    const err = new Error(`${NOT_CONFIGURED} (called: ${method})`);
    err.code = 'TRACKER_NOT_CONFIGURED';
    return err;
}

function readonlyFail(method) {
    const err = new Error(
        `Redmine is read-only (REDMINE_READONLY=true). Blocked: ${method}`
    );
    err.code = 'REDMINE_READONLY';
    return err;
}

function getClient() {
    if (!process.env.REDMINE_URL || !process.env.REDMINE_API_KEY) {
        throw notConfigured('connect');
    }
    return createReadonlyRedmineClient();
}

function mapIssueToTrackerIssue(issue) {
    const trackerName = (issue.tracker?.name || '').toLowerCase();
    let tracker = 'issue';
    if (trackerName.includes('epic')) tracker = 'epic';
    else if (trackerName.includes('feature')) tracker = 'featureRequest';

    const customFields = issue.custom_fields || [];
    let businessValue = null;
    let marketValue = null;
    for (const cf of customFields) {
        const n = (cf.name || '').toLowerCase();
        if (n.includes('business value') || n.includes('business_value')) {
            const v = Number(cf.value);
            if (Number.isFinite(v)) businessValue = v;
        }
        if (n.includes('market value') || n.includes('market_value')) {
            const v = Number(cf.value);
            if (Number.isFinite(v)) marketValue = v;
        }
    }

    const themes = themesFromRedmineCustomFields(customFields);
    const domains = programsFromRedmineCustomFields(customFields);
    const tags = extractTagsFromRedmineIssue(issue);
    const storyPoints = storyPointsFromIssue(
        issue,
        process.env.REDMINE_CF_STORY_POINTS_ID
            ? Number(process.env.REDMINE_CF_STORY_POINTS_ID)
            : null,
    );

    return {
        id: issue.id,
        tracker,
        subject: issue.subject || '',
        description: issue.description || '',
        status: (issue.status?.name || 'open').toLowerCase(),
        parentId: issue.parent?.id ?? issue.parent_id ?? null,
        businessValue,
        marketValue,
        storyPoints,
        tags,
        /** @deprecated Use tags — kept for legacy Polaris JSON / filters */
        labels: tags,
        themes,
        domains,
        updatedOn: issue.updated_on || issue.closed_on || issue.created_on || null,
        fixedVersionName: issue.fixed_version?.name
            ? String(issue.fixed_version.name).trim()
            : null,
    };
}

async function updateEpicThemesOnRedmine(epicId, themeIds) {
    if (isReadonlyMode()) {
        return { success: false, error: 'REDMINE_READONLY' };
    }
    const client = getClient();
    const id = Number(epicId);
    if (!Number.isFinite(id)) {
        return { success: false, error: 'INVALID_ID' };
    }
    try {
        const data = await client.getIssue(id);
        const issue = data?.issue;
        if (!issue) return { success: false, error: 'NOT_FOUND' };
        const mapped = mapIssueToTrackerIssue(issue);
        if (mapped.tracker !== 'epic') {
            return { success: false, error: 'NOT_EPIC' };
        }
        const ids = Array.isArray(themeIds)
            ? [...new Set(themeIds.map(String).filter(Boolean))]
            : [];
        const built = await themesCustomFieldsForWrite(client, ids);
        if (!built.ok) return { success: false, error: built.error };
        return updateIssueCustomFields(id, built.fields);
    } catch (err) {
        return { success: false, error: err.message || 'UPDATE_FAILED' };
    }
}

async function updateEpicProgramsOnRedmine(epicId, programIds) {
    if (isReadonlyMode()) {
        return { success: false, error: 'REDMINE_READONLY' };
    }
    const client = getClient();
    const id = Number(epicId);
    if (!Number.isFinite(id)) {
        return { success: false, error: 'INVALID_ID' };
    }
    try {
        const data = await client.getIssue(id);
        const issue = data?.issue;
        if (!issue) return { success: false, error: 'NOT_FOUND' };
        const mapped = mapIssueToTrackerIssue(issue);
        if (mapped.tracker !== 'epic') {
            return { success: false, error: 'NOT_EPIC' };
        }
        const ids = Array.isArray(programIds)
            ? [...new Set(programIds.map(String).filter(Boolean))]
            : [];
        const built = await programsCustomFieldsForWrite(client, ids);
        if (!built.ok) return { success: false, error: built.error };
        return updateIssueCustomFields(id, built.fields);
    } catch (err) {
        return { success: false, error: err.message || 'UPDATE_FAILED' };
    }
}

async function businessValueCustomFields(client, value) {
    const v = String(Math.min(10, Math.max(0, Number(value))));
    return resolveCustomFieldPayload(client, {
        envId: process.env.REDMINE_CF_BUSINESS_VALUE_ID,
        names: ['Business value', 'business_value'],
        value: v,
        tracker: 'featureRequest',
    });
}

async function marketValueCustomFields(client, total) {
    const v = String(Number(total));
    return resolveCustomFieldPayload(client, {
        envId: process.env.REDMINE_CF_MARKET_VALUE_ID,
        names: ['Market value', 'market_value'],
        value: v,
        tracker: 'epic',
    });
}

async function updateIssueCustomFields(issueId, customFields) {
    if (isReadonlyMode()) {
        return { success: false, error: 'REDMINE_READONLY' };
    }
    const client = getClient();
    const id = Number(issueId);
    if (!Number.isFinite(id)) {
        return { success: false, error: 'INVALID_ID' };
    }
    try {
        await client.updateIssue(id, { custom_fields: customFields });
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message || 'UPDATE_FAILED' };
    }
}

async function updateIssueBusinessValue(issueId, value) {
    const client = getClient();
    const fields = await businessValueCustomFields(client, value);
    return updateIssueCustomFields(issueId, fields);
}

async function updateIssueStoryPoints(issueId, value) {
    if (isReadonlyMode()) {
        return { success: false, error: 'REDMINE_READONLY' };
    }
    const client = getClient();
    const id = Number(issueId);
    if (!Number.isFinite(id)) {
        return { success: false, error: 'INVALID_ID' };
    }
    const points = normalizeStoryPoints(value);
    try {
        await client.updateIssue(id, { easy_story_points: points });
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message || 'UPDATE_FAILED' };
    }
}

async function updateEpicMarketValueOnRedmine(epicId, total) {
    if (!Number.isFinite(Number(total))) {
        return { success: false, error: 'INVALID_VALUE' };
    }
    const client = getClient();
    const id = Number(epicId);
    if (!Number.isFinite(id)) {
        return { success: false, error: 'INVALID_ID' };
    }
    try {
        const data = await client.getIssue(id);
        const issue = data?.issue;
        if (!issue) return { success: false, error: 'NOT_FOUND' };
        const mapped = mapIssueToTrackerIssue(issue);
        if (mapped.tracker !== 'epic') {
            return { success: false, error: 'NOT_EPIC' };
        }
        const fields = await marketValueCustomFields(client, total);
        return updateIssueCustomFields(id, fields);
    } catch (err) {
        return { success: false, error: err.message || 'UPDATE_FAILED' };
    }
}

function toPlanningItemFromIssue(issue, epicId, type) {
    return {
        type,
        id: issue.id,
        epicId: Number(epicId),
        title: issue.subject || String(issue.id),
        description: issue.description || '',
        businessValue: Number(issue.businessValue) || 0,
        storyPoints: normalizeStoryPoints(issue.storyPoints),
        status: issue.status || 'open',
        tags: issue.tags || issue.labels || [],
        labels: issue.tags || issue.labels || [],
        fixedVersionName: issue.fixedVersionName || null,
    };
}

async function listAllProjectIssues(client, projectId) {
    const all = [];
    let offset = 0;
    const limit = 100;

    while (true) {
        const data = await client.listIssues({
            project_id: projectId,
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
 * Easy Redmine adapter — read-only by default (REDMINE_READONLY=true).
 */
function createEasyRedmineTracker() {
    const failWrite = (name) => async () => {
        throw readonlyFail(name);
    };

    return {
        provider: 'easyredmine',

        async ping() {
            return getClient().ping();
        },

        async getEpic(id) {
            const client = getClient();
            let data;
            try {
                data = await client.getIssue(id, ['children', 'relations']);
            } catch (err) {
                if (err?.status === 404) return null;
                throw err;
            }
            const issue = data?.issue;
            if (!issue) return null;

            const mapped = mapIssueToTrackerIssue(issue);
            if (mapped.tracker !== 'epic') return null;

            const featureRequests = await this.getFeatureRequestsForEpic(id);
            const children = (issue.children || []).map((c) => ({
                id: c.id,
                tracker: 'issue',
                subject: c.subject || String(c.id),
                status: 'open',
                parentId: Number(id),
            }));

            return {
                id: mapped.id,
                subject: mapped.subject,
                description: mapped.description,
                status: mapped.status,
                updatedOn: mapped.updatedOn,
                tracker: mapped.tracker,
                marketValue: mapped.marketValue,
                tags: mapped.tags,
                labels: mapped.labels,
                themes: mapped.themes || [],
                domains: mapped.domains || [],
                planningItems: [],
                featureRequests,
                issues: children.filter(() => false),
            };
        },

        async getFeatureRequestsForEpic(epicId) {
            const client = getClient();
            return getEffortFeatureRequestsForEpic(
                client,
                epicId,
                mapIssueToTrackerIssue,
                {
                    projectId: PORTFOLIO_PROJECT_ID,
                    trackerFrId: TRACKER_FR_ID,
                }
            );
        },

        async getUnlinkedPortfolioFeatureRequests() {
            const client = getClient();
            let projectName = 'Portfolio';
            try {
                const proj = await client.getProject(PORTFOLIO_PROJECT_ID);
                projectName = proj?.project?.name || projectName;
            } catch {
                /* use default */
            }
            const featureRequests = await listUnlinkedPortfolioFeatureRequests(
                client,
                mapIssueToTrackerIssue,
                {
                    projectId: PORTFOLIO_PROJECT_ID,
                    trackerFrId: TRACKER_FR_ID,
                }
            );
            return {
                projectId: PORTFOLIO_PROJECT_ID,
                projectName,
                featureRequests,
            };
        },

        async linkFeatureRequestsToEpic(epicId, frIds) {
            const client = getClient();
            return linkFeatureRequestsToEpicOnRedmine(
                client,
                epicId,
                frIds,
                mapIssueToTrackerIssue,
                {
                    projectId: PORTFOLIO_PROJECT_ID,
                    trackerFrId: TRACKER_FR_ID,
                }
            );
        },

        async unlinkFeatureRequestsFromEpic(epicId) {
            const client = getClient();
            return unlinkFeatureRequestsFromEpicOnRedmine(
                client,
                epicId,
                mapIssueToTrackerIssue,
                {
                    projectId: PORTFOLIO_PROJECT_ID,
                    trackerFrId: TRACKER_FR_ID,
                }
            );
        },

        async getPlanningItemsForEpic(epicId, options = {}) {
            if (options.refresh) {
                resetRoadmapFrIndexCache();
            }
            const frs = await this.getFeatureRequestsForEpic(epicId);
            const eid = Number(epicId);
            const items = [];
            for (const fr of frs) {
                if (
                    !options.includeExcludedFr &&
                    FR_EXCLUDED_STATUSES.has(String(fr.status || '').toLowerCase())
                ) {
                    continue;
                }
                items.push(toPlanningItemFromIssue(fr, eid, 'featureRequest'));
            }
            items.sort((a, b) => {
                if (b.businessValue !== a.businessValue) return b.businessValue - a.businessValue;
                return String(a.title).localeCompare(String(b.title));
            });
            return items;
        },

        async getPortfolioEpicsAndFeatureRequests() {
            const client = getClient();
            let projectName = 'Portfolio';
            try {
                const proj = await client.getProject(PORTFOLIO_PROJECT_ID);
                projectName = proj?.project?.name || projectName;
            } catch {
                /* use default name */
            }

            const raw = await listAllProjectIssues(client, PORTFOLIO_PROJECT_ID);
            const epics = [];

            for (const issue of raw) {
                const mapped = mapIssueToTrackerIssue(issue);
                if (mapped.tracker === 'epic') epics.push(mapped);
            }

            // Import review lists all Epic-link FRs; milestone filter applies to roadmap sync only.
            const featureRequests = await getAllEffortFeatureRequests(
                client,
                mapIssueToTrackerIssue,
                {
                    projectId: PORTFOLIO_PROJECT_ID,
                    trackerFrId: TRACKER_FR_ID,
                }
            );

            return {
                projectId: PORTFOLIO_PROJECT_ID,
                projectName,
                epics,
                featureRequests,
            };
        },

        /** @param {number|string} epicId */
        async getEpicEffort(epicId) {
            const effortClient = getClient();
            const data = await effortClient.getIssue(epicId);
            const issue = data?.issue;
            if (!issue) return null;

            const mapped = mapIssueToTrackerIssue(issue);
            if (mapped.tracker !== 'epic') return null;

            const frs = await getEffortFeatureRequestsForEpic(
                effortClient,
                epicId,
                mapIssueToTrackerIssue,
                {
                    projectId: PORTFOLIO_PROJECT_ID,
                    trackerFrId: TRACKER_FR_ID,
                }
            );
            const executionIssues = await collectExecutionIssuesForEpic(
                effortClient,
                PORTFOLIO_PROJECT_ID,
                epicId,
                frs,
                mapIssueToTrackerIssue
            );

            const targets = [
                {
                    id: mapped.id,
                    subject: mapped.subject,
                    status: mapped.status,
                    tracker: 'epic',
                },
                ...frs.map((fr) => ({
                    id: fr.id,
                    subject: fr.subject,
                    status: fr.status,
                    tracker: 'featureRequest',
                })),
                ...executionIssues.map((row) => ({
                    id: row.id,
                    subject: row.subject,
                    status: row.status,
                    tracker: 'issue',
                    effortBucket: row.effortBucket,
                    trackerName: row.trackerName,
                })),
            ];

            const byIssue = [];
            for (const t of targets) {
                const hours = await sumHoursForIssue(effortClient, t.id);
                byIssue.push({
                    id: t.id,
                    subject: t.subject,
                    status: t.status,
                    hours,
                    tracker: t.tracker,
                    ...(t.effortBucket ? { effortBucket: t.effortBucket } : {}),
                    ...(t.trackerName ? { trackerName: t.trackerName } : {}),
                });
            }

            const totalHours = byIssue.reduce((sum, row) => sum + row.hours, 0);

            return {
                epicId: Number(epicId),
                epicSubject: mapped.subject,
                totalHours,
                byIssue,
                meta: { provider: 'easyredmine', source: 'redmine-time_entries' },
            };
        },

        async updatePlanningItemValue(type, id, value) {
            const expected =
                type === 'featureRequest' ? 'featureRequest' : type === 'issue' ? 'issue' : null;
            if (!expected) return { success: false, error: 'INVALID_TYPE' };
            const client = getClient();
            const data = await client.getIssue(id);
            const issue = data?.issue;
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            const mapped = mapIssueToTrackerIssue(issue);
            if (mapped.tracker !== expected) return { success: false, error: 'TRACKER_MISMATCH' };
            return updateIssueBusinessValue(id, value);
        },

        async updatePlanningItemValueByKey(issueKey, value) {
            const id = Number(issueKey);
            if (!Number.isFinite(id)) return { success: false, error: 'INVALID_KEY' };
            const client = getClient();
            const data = await client.getIssue(id);
            const issue = data?.issue;
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            const mapped = mapIssueToTrackerIssue(issue);
            if (mapped.tracker !== 'featureRequest' && mapped.tracker !== 'issue') {
                return { success: false, error: 'TRACKER_MISMATCH' };
            }
            return updateIssueBusinessValue(id, value);
        },

        async updatePlanningItemStoryPoints(issueKey, value) {
            const id = Number(issueKey);
            if (!Number.isFinite(id)) return { success: false, error: 'INVALID_KEY' };
            const client = getClient();
            const data = await client.getIssue(id);
            const issue = data?.issue;
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            const mapped = mapIssueToTrackerIssue(issue);
            if (mapped.tracker !== 'featureRequest') {
                return { success: false, error: 'NOT_FEATURE_REQUEST' };
            }
            const result = await updateIssueStoryPoints(id, value);
            if (result.success) {
                resetRoadmapFrIndexCache();
            }
            return result;
        },

        async updateEpicMarketValue(epicId, total) {
            return updateEpicMarketValueOnRedmine(epicId, total);
        },

        async updateEpicThemes(epicId, themeIds) {
            return updateEpicThemesOnRedmine(epicId, themeIds);
        },

        async updateEpicPrograms(epicId, programIds) {
            return updateEpicProgramsOnRedmine(epicId, programIds);
        },

        async createPortfolioFeatureRequest({ subject, descriptionHtml, epicId }) {
            if (!isEpicCreateEnabled()) {
                return { success: false, error: 'WRITE_NOT_ALLOWED' };
            }
            if (isReadonlyMode()) {
                return { success: false, error: 'REDMINE_READONLY' };
            }
            const title = String(subject || '').trim();
            const body = String(descriptionHtml || '').trim();
            if (!title) return { success: false, error: 'MISSING_TITLE' };
            if (!body) return { success: false, error: 'MISSING_DESCRIPTION' };

            const client = getClient();
            const eid =
                epicId != null && Number.isFinite(Number(epicId)) ? Number(epicId) : null;

            if (eid != null) {
                const epic = await this.getEpic(eid);
                if (!epic) return { success: false, error: 'EPIC_NOT_FOUND' };
            }

            try {
                const issuePayload = {
                    project_id: PORTFOLIO_PROJECT_ID,
                    tracker_id: TRACKER_FR_ID,
                    status_id: STATUS_NEW,
                    subject: title,
                    description: body,
                };

                if (eid != null) {
                    const fields = await resolveCustomFieldPayload(client, {
                        envId: process.env.REDMINE_CF_EPIC_LINK_ID,
                        names: EPIC_LINK_CF_NAMES,
                        value: String(eid),
                        tracker: 'featureRequest',
                    });
                    issuePayload.custom_fields = fields;
                }

                const data = await client.createIssue(issuePayload);
                const id = data?.issue?.id;
                if (!id) return { success: false, error: 'CREATE_FAILED' };

                if (eid != null) {
                    resetRoadmapFrIndexCache();
                }

                const base = (process.env.REDMINE_URL || '').replace(/\/+$/, '');
                return {
                    success: true,
                    id,
                    epicLinked: eid != null,
                    redmineUrl: base ? `${base}/issues/${id}` : null,
                };
            } catch (err) {
                return {
                    success: false,
                    error: err.code || err.message || 'CREATE_FAILED',
                };
            }
        },

        async createPortfolioEpic({ title, description }) {
            if (!isEpicCreateEnabled()) {
                return { success: false, error: 'WRITE_NOT_ALLOWED' };
            }
            if (isReadonlyMode()) {
                return { success: false, error: 'REDMINE_READONLY' };
            }
            const subject = String(title || '').trim();
            const body = String(description || '').trim();
            if (!subject) return { success: false, error: 'MISSING_TITLE' };
            if (!body) return { success: false, error: 'MISSING_DESCRIPTION' };

            const client = getClient();
            try {
                const data = await client.createIssue({
                    project_id: PORTFOLIO_PROJECT_ID,
                    tracker_id: TRACKER_EPIC_ID,
                    status_id: STATUS_NEW,
                    subject,
                    description: wrapEpicDescription(body),
                });
                const id = data?.issue?.id;
                if (!id) return { success: false, error: 'CREATE_FAILED' };
                const epic = await this.getEpic(id);
                return { success: true, id, epic };
            } catch (err) {
                return {
                    success: false,
                    error: err.code || err.message || 'CREATE_FAILED',
                };
            }
        },

        /**
         * Set FR target version (milestone) from Polaris release column title.
         * @param {string|number} issueKey
         * @param {string} releaseTitle e.g. "2.7"
         */
        async updateFeatureRequestMilestone(issueKey, releaseTitle) {
            if (isReadonlyMode()) {
                return { success: false, error: 'REDMINE_READONLY' };
            }
            const client = getClient();
            const id = Number(issueKey);
            if (!Number.isFinite(id)) {
                return { success: false, error: 'INVALID_KEY' };
            }
            const title = String(releaseTitle || '').trim();
            if (!title) {
                return { success: false, error: 'MISSING_RELEASE_TITLE' };
            }

            try {
                const data = await client.getIssue(id);
                const issue = data?.issue;
                if (!issue) return { success: false, error: 'NOT_FOUND' };
                const mapped = mapIssueToTrackerIssue(issue);
                if (mapped.tracker !== 'featureRequest') {
                    return { success: false, error: 'TRACKER_MISMATCH' };
                }

                const index = await ensureVersionIndex(client, PORTFOLIO_PROJECT_ID);
                const versionId = resolveVersionIdByReleaseTitle(index, title);
                if (!versionId) {
                    return {
                        success: false,
                        error: 'VERSION_NOT_FOUND',
                        releaseTitle: title,
                    };
                }

                await client.updateIssue(id, { fixed_version_id: versionId });
                resetRoadmapFrIndexCache();
                return { success: true, versionId, releaseTitle: title };
            } catch (err) {
                return { success: false, error: err.message || 'UPDATE_FAILED' };
            }
        },

        updateIssueSummary: failWrite('updateIssueSummary'),
        getChildrenOfEpic: failWrite('getChildrenOfEpic'),
        getExecutionItems: failWrite('getExecutionItems'),
        async getBulkLabels(issueKeys) {
            const client = getClient();
            const keys = Array.isArray(issueKeys) ? issueKeys : [];
            const results = [];

            for (const key of keys) {
                const id = Number(key);
                if (!Number.isFinite(id)) {
                    results.push({ issueKey: String(key), tags: [], labels: [] });
                    continue;
                }

                let tags = [];
                try {
                    const plugin = await client.requestGet(`/issues/${id}/tags.json`);
                    tags = extractTagsFromRedmineIssue({}, plugin);
                } catch {
                    /* redmine_tags plugin not installed or route unavailable */
                }

                if (tags.length === 0) {
                    try {
                        const data = await client.getIssue(id, []);
                        tags = extractTagsFromRedmineIssue(data?.issue);
                    } catch {
                        tags = [];
                    }
                }

                results.push({
                    issueKey: String(key),
                    tags,
                    labels: tags,
                });
            }

            return results;
        },
        searchUsers: failWrite('searchUsers'),
        getUserByLogin: failWrite('getUserByLogin'),
        searchTeams: failWrite('searchTeams'),
        getTeamById: failWrite('getTeamById'),
        bulkPlanningItems: failWrite('bulkPlanningItems'),

        isReadonly: isReadonlyMode,
    };
}

module.exports = { createEasyRedmineTracker, NOT_CONFIGURED };
