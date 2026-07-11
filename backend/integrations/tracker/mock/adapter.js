const { getDefaultRepository } = require('./repository');
const { getPlanningItemsForEpic } = require('./planning');
const { effortBucketForMockIssue } = require('../effortBuckets');
const { resolveEpicThemes } = require('../epicThemes');
const { resolveEpicPrograms } = require('../epicPrograms');
const { TRACKER_KIND } = require('../types');
const { normalizeStoryPoints } = require('../storyPoints');
const { isEpicCreateEnabled, wrapEpicDescription } = require('../epicCreate');
const {
    featureRequestsForEpic,
    linkFeatureRequestsToEpic,
    unlinkFeatureRequestsFromEpic,
} = require('./epicLink');

/**
 * Mock Easy Redmine tracker adapter (in-process JSON store).
 */
function createMockTracker(repo = getDefaultRepository()) {
    return {
        provider: 'mock',

        /** @param {number|string} id */
        async getEpic(id) {
            const issue = repo.findById(id);
            if (!issue || issue.tracker !== TRACKER_KIND.EPIC) {
                return null;
            }
            const epicId = Number(id);
            const planningItems = getPlanningItemsForEpic(repo, epicId);
            const children = repo.childrenOf(epicId);
            const linkedFrs = featureRequestsForEpic(repo, epicId);
            return {
                id: issue.id,
                subject: issue.subject,
                description: issue.description || '',
                status: issue.status,
                updatedOn: issue.updatedOn || null,
                tracker: issue.tracker,
                marketValue: Number(issue.marketValue) || 0,
                tags: issue.tags || issue.labels || [],
                labels: issue.tags || issue.labels || [],
                themes: resolveEpicThemes(epicId, issue),
                domains: resolveEpicPrograms(epicId, issue),
                planningItems,
                featureRequests: linkedFrs,
                issues: children.filter((c) => c.tracker === TRACKER_KIND.ISSUE),
            };
        },

        getPlanningItemsForEpic: async (epicId, options) =>
            getPlanningItemsForEpic(repo, epicId, options),

        /**
         * @param {'featureRequest'|'issue'} type
         * @param {number|string} id
         * @param {number} value
         */
        async updatePlanningItemValue(type, id, value) {
            const issue = repo.findById(id);
            if (!issue) {
                return { success: false, error: 'NOT_FOUND' };
            }
            const expected =
                type === 'featureRequest'
                    ? TRACKER_KIND.FEATURE_REQUEST
                    : TRACKER_KIND.ISSUE;
            if (issue.tracker !== expected) {
                return { success: false, error: 'TRACKER_MISMATCH' };
            }
            repo.updateIssue(id, { businessValue: Number(value) });
            return { success: true };
        },

        /**
         * @param {number|string} issueKey
         * @param {number} value
         */
        async updatePlanningItemStoryPoints(issueKey, value) {
            const issue = repo.findById(issueKey);
            if (!issue) {
                return { success: false, error: 'NOT_FOUND' };
            }
            if (issue.tracker !== TRACKER_KIND.FEATURE_REQUEST) {
                return { success: false, error: 'NOT_FEATURE_REQUEST' };
            }
            repo.updateIssue(issueKey, { storyPoints: normalizeStoryPoints(value) });
            return { success: true };
        },

        /** @param {number|string} id */
        async updateIssueSummary(id, summary) {
            const updated = repo.updateIssue(id, { subject: summary });
            if (!updated) return { success: false, error: 'NOT_FOUND' };
            return { success: true };
        },

        /** @param {number|string} epicId */
        async getChildrenOfEpic(epicId) {
            const children = repo.childrenOf(epicId);
            return children.filter((c) => c.tracker === TRACKER_KIND.ISSUE);
        },

        /** @param {number|string} epicId */
        async getExecutionItems(epicId) {
            const eid = Number(epicId);
            const direct = repo.childrenOf(eid).filter((c) => c.tracker === TRACKER_KIND.ISSUE);
            const implIds = new Set(repo.implementationMapForEpic(eid).values());
            const extra = [];
            for (const issueId of implIds) {
                if (direct.some((d) => d.id === issueId)) continue;
                const issue = repo.findById(issueId);
                if (issue) extra.push(issue);
            }
            return [...direct, ...extra];
        },

        /** @param {number|string} epicId */
        async getEpicEffort(epicId) {
            const epic = repo.findById(epicId);
            if (!epic) return null;

            const execution = await createMockTracker(repo).getExecutionItems(epicId);
            const byIssue = execution.map((issue) => ({
                id: issue.id,
                subject: issue.subject,
                status: issue.status,
                hours: repo.timeHoursForIssue(issue.id),
                tracker: issue.tracker,
                effortBucket: effortBucketForMockIssue(issue),
            }));
            const totalHours = byIssue.reduce((s, i) => s + i.hours, 0);

            return {
                epicId: Number(epicId),
                epicSubject: epic.subject,
                totalHours,
                byIssue,
                meta: { provider: 'mock', source: 'time-entries.json' },
            };
        },

        async searchUsers(query) {
            const q = String(query || '').toLowerCase();
            return MOCK_USERS.filter(
                (u) =>
                    u.displayName.toLowerCase().includes(q) ||
                    u.login.toLowerCase().includes(q)
            );
        },

        async searchTeams(query) {
            const q = String(query || '').toLowerCase();
            return MOCK_TEAMS.filter((t) => t.name.toLowerCase().includes(q));
        },

        /** @param {number[]} epicIds */
        async bulkPlanningItems(epicIds) {
            const results = [];
            for (const id of epicIds || []) {
                results.push({
                    epicId: Number(id),
                    planningItems: getPlanningItemsForEpic(repo, id),
                });
            }
            return results;
        },

        /** All FRs linked to epic via Epic link CF or legacy parentId. */
        async getFeatureRequestsForEpic(epicId) {
            return featureRequestsForEpic(repo, epicId);
        },

        async getUnlinkedPortfolioFeatureRequests() {
            const featureRequests = repo.findByTracker(TRACKER_KIND.FEATURE_REQUEST);
            return {
                projectId: Number(process.env.REDMINE_PORTFOLIO_PROJECT_ID || 381),
                projectName: 'Portfolio (mock)',
                featureRequests,
            };
        },

        async linkFeatureRequestsToEpic(epicId, frIds) {
            if (!isEpicCreateEnabled()) {
                return { success: false, error: 'WRITE_NOT_ALLOWED' };
            }
            return linkFeatureRequestsToEpic(repo, epicId, frIds);
        },

        async unlinkFeatureRequestsFromEpic(epicId) {
            if (!isEpicCreateEnabled()) {
                return { success: false, error: 'WRITE_NOT_ALLOWED' };
            }
            return unlinkFeatureRequestsFromEpic(repo, epicId);
        },

        /** @param {Array<number|string>} ids */
        async getBulkLabels(ids) {
            return (ids || []).map((id) => {
                const issue = repo.findById(id);
                const tags = issue?.tags || issue?.labels || [];
                return {
                    issueKey: String(id),
                    tags,
                    labels: tags,
                };
            });
        },

        /**
         * Resolve numeric id and tracker type from legacy issueKey.
         * @param {string|number} key
         */
        resolveByKey(key) {
            const issue = repo.findById(key);
            if (!issue) return null;
            if (issue.tracker === TRACKER_KIND.FEATURE_REQUEST) {
                return { type: 'featureRequest', id: issue.id };
            }
            if (issue.tracker === TRACKER_KIND.ISSUE) {
                return { type: 'issue', id: issue.id };
            }
            return null;
        },

        async updatePlanningItemValueByKey(issueKey, value) {
            const issue = repo.findById(issueKey);
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            const type =
                issue.tracker === TRACKER_KIND.FEATURE_REQUEST
                    ? 'featureRequest'
                    : issue.tracker === TRACKER_KIND.ISSUE
                      ? 'issue'
                      : null;
            if (!type) return { success: false, error: 'TRACKER_MISMATCH' };
            repo.updateIssue(issueKey, { businessValue: Number(value) });
            return { success: true };
        },

        async updateEpicMarketValue(epicId, total) {
            const issue = repo.findById(epicId);
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            if (issue.tracker !== TRACKER_KIND.EPIC) {
                return { success: false, error: 'NOT_EPIC' };
            }
            repo.updateIssue(epicId, { marketValue: Number(total) });
            return { success: true };
        },

        async updateEpicThemes(epicId, themeIds) {
            const issue = repo.findById(epicId);
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            if (issue.tracker !== TRACKER_KIND.EPIC) {
                return { success: false, error: 'NOT_EPIC' };
            }
            const themes = Array.isArray(themeIds)
                ? [...new Set(themeIds.map(String).filter(Boolean))]
                : [];
            repo.updateIssue(epicId, { themes });
            return { success: true };
        },

        async updateEpicPrograms(epicId, programIds) {
            const issue = repo.findById(epicId);
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            if (issue.tracker !== TRACKER_KIND.EPIC) {
                return { success: false, error: 'NOT_EPIC' };
            }
            const domains = Array.isArray(programIds)
                ? [...new Set(programIds.map(String).filter(Boolean))]
                : [];
            repo.updateIssue(epicId, { domains });
            return { success: true };
        },

        async createPortfolioFeatureRequest({ subject, descriptionHtml, epicId }) {
            if (!isEpicCreateEnabled()) {
                return { success: false, error: 'WRITE_NOT_ALLOWED' };
            }
            const title = String(subject || '').trim();
            const body = String(descriptionHtml || '').trim();
            if (!title) return { success: false, error: 'MISSING_TITLE' };
            if (!body) return { success: false, error: 'MISSING_DESCRIPTION' };

            const eid =
                epicId != null && Number.isFinite(Number(epicId)) ? Number(epicId) : null;
            if (eid != null) {
                const epic = repo.findById(eid);
                if (!epic || epic.tracker !== TRACKER_KIND.EPIC) {
                    return { success: false, error: 'EPIC_NOT_FOUND' };
                }
            }

            const id = repo.nextIssueId();
            repo.addIssue({
                id,
                tracker: TRACKER_KIND.FEATURE_REQUEST,
                subject: title,
                description: body,
                status: 'new',
                parentId: null,
                epicLinkId: eid,
                businessValue: null,
                labels: [],
                themes: [],
                domains: [],
                updatedOn: new Date().toISOString(),
            });

            return { success: true, id, epicLinked: eid != null };
        },

        async createPortfolioEpic({ title, description }) {
            if (!isEpicCreateEnabled()) {
                return { success: false, error: 'WRITE_NOT_ALLOWED' };
            }
            const subject = String(title || '').trim();
            const body = String(description || '').trim();
            if (!subject) return { success: false, error: 'MISSING_TITLE' };
            if (!body) return { success: false, error: 'MISSING_DESCRIPTION' };

            const id = repo.nextIssueId();
            repo.addIssue({
                id,
                tracker: TRACKER_KIND.EPIC,
                subject,
                description: wrapEpicDescription(body),
                status: 'new',
                parentId: null,
                businessValue: null,
                labels: [],
                themes: [],
                domains: [],
                updatedOn: new Date().toISOString(),
            });

            const epic = await createMockTracker(repo).getEpic(id);
            return { success: true, id, epic };
        },

        async updateFeatureRequestMilestone(issueKey, releaseTitle) {
            const issue = repo.findById(issueKey);
            if (!issue) return { success: false, error: 'NOT_FOUND' };
            if (issue.tracker !== TRACKER_KIND.FEATURE_REQUEST) {
                return { success: false, error: 'TRACKER_MISMATCH' };
            }
            const title = String(releaseTitle || '').trim();
            if (!title) return { success: false, error: 'MISSING_RELEASE_TITLE' };
            repo.updateIssue(issueKey, { fixedVersionName: title });
            return { success: true, releaseTitle: title };
        },

        async getUserByLogin(login) {
            const q = String(login || '').toLowerCase();
            return (
                MOCK_USERS.find((u) => u.login.toLowerCase() === q) ||
                MOCK_USERS.find((u) => String(u.id) === q) ||
                null
            );
        },

        async getTeamById(teamId) {
            const id = Number(teamId);
            return MOCK_TEAMS.find((t) => t.id === id) || null;
        },

        /** Portfolio project backlog (mock data = full portfolio seed). */
        async getPortfolioEpicsAndFeatureRequests() {
            const epics = repo.findByTracker(TRACKER_KIND.EPIC);
            const featureRequests = repo.findByTracker(TRACKER_KIND.FEATURE_REQUEST);
            return {
                projectId: Number(process.env.REDMINE_PORTFOLIO_PROJECT_ID || 381),
                projectName: 'Portfolio (mock)',
                epics,
                featureRequests,
            };
        },

        /** Exposed for tests */
        _repository: repo,
    };
}

const MOCK_USERS = [
    { id: 1, login: 'chr', displayName: 'Chris R', email: 'chr@example.com' },
    { id: 2, login: 'dev1', displayName: 'Dev One', email: 'dev1@example.com' },
];

const MOCK_TEAMS = [
    { id: 1, name: 'Hydra', abb: 'hyd' },
    { id: 2, name: 'Platform', abb: 'plt' },
];

module.exports = { createMockTracker };
