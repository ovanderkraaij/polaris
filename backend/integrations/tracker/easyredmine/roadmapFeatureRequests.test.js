const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { resetCustomFieldIndex } = require('./customFields');
const {
    isFutureMilestoneDueDate,
    parseEpicLinkValue,
    issueFixedVersionId,
    buildRoadmapFrIndex,
    buildFrIndexes,
    getRoadmapFeatureRequestsForEpic,
    getEffortFeatureRequestsForEpic,
    getAllEffortFeatureRequests,
    resetRoadmapFrIndexCache,
} = require('./roadmapFeatureRequests');

function mapIssue(issue) {
    return {
        id: issue.id,
        tracker: 'featureRequest',
        subject: issue.subject || '',
        status: 'open',
    };
}

describe('easyredmine/roadmapFeatureRequests', () => {
    beforeEach(() => {
        resetCustomFieldIndex();
        resetRoadmapFrIndexCache();
    });

    it('parseEpicLinkValue accepts positive integers only', () => {
        assert.equal(parseEpicLinkValue('104'), 104);
        assert.equal(parseEpicLinkValue(381), 381);
        assert.equal(parseEpicLinkValue('11,262'), 11262);
        assert.equal(parseEpicLinkValue(''), null);
        assert.equal(parseEpicLinkValue('abc'), null);
        assert.equal(parseEpicLinkValue(0), null);
    });

    it('isFutureMilestoneDueDate excludes past and empty dates', () => {
        const ref = new Date('2026-06-02T00:00:00.000Z');
        assert.equal(isFutureMilestoneDueDate('2026-06-02', ref), true);
        assert.equal(isFutureMilestoneDueDate('2027-01-01', ref), true);
        assert.equal(isFutureMilestoneDueDate('2026-06-01', ref), false);
        assert.equal(isFutureMilestoneDueDate('', ref), false);
    });

    it('issueFixedVersionId reads fixed_version or fixed_version_id', () => {
        assert.equal(issueFixedVersionId({ fixed_version: { id: 9 } }), 9);
        assert.equal(issueFixedVersionId({ fixed_version_id: 11 }), 11);
        assert.equal(issueFixedVersionId({}), null);
    });

    it('indexes FRs by Epic link CF with future milestone only', async () => {
        const tomorrow = new Date();
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 30);
        const futureDue = tomorrow.toISOString().slice(0, 10);
        const pastDue = '2020-01-01';

        const client = {
            listProjectVersions: async () => [
                { id: 1, due_date: futureDue },
                { id: 2, due_date: pastDue },
            ],
            listIssues: async ({ offset }) => {
                if (offset > 0) return { issues: [], total_count: 4 };
                return {
                    total_count: 4,
                    issues: [
                        {
                            id: 201,
                            subject: 'Linked future',
                            tracker: { id: 10, name: 'Feature Request' },
                            fixed_version: { id: 1 },
                            custom_fields: [{ id: 99, value: '104' }],
                        },
                        {
                            id: 202,
                            subject: 'No epic link',
                            tracker: { id: 10, name: 'Feature Request' },
                            fixed_version: { id: 1 },
                            custom_fields: [{ id: 99, value: '' }],
                        },
                        {
                            id: 203,
                            subject: 'Past milestone',
                            tracker: { id: 10, name: 'Feature Request' },
                            fixed_version: { id: 2 },
                            custom_fields: [{ id: 99, value: '104' }],
                        },
                        {
                            id: 204,
                            subject: 'Other epic',
                            tracker: { id: 10, name: 'Feature Request' },
                            fixed_version: { id: 1 },
                            custom_fields: [{ id: 99, value: '105' }],
                        },
                    ],
                };
            },
            listCustomFields: async () => ({ custom_fields: [] }),
        };

        const index = await buildRoadmapFrIndex(client, {
            projectId: 381,
            trackerFrId: 10,
            epicLinkCfId: 99,
            mapIssue,
            ttlMs: 0,
        });

        assert.equal(index.all.length, 2);
        assert.deepEqual(
            index.all.map((r) => r.id).sort(),
            [201, 204]
        );
        assert.equal(index.byEpicId.get(104)?.length, 1);
        assert.equal(index.byEpicId.get(104)[0].id, 201);
        assert.equal(index.byEpicId.get(105)?.length, 1);

        process.env.REDMINE_CF_EPIC_LINK_ID = '99';
        const forEpic = await getRoadmapFeatureRequestsForEpic(client, 104, mapIssue, {
            projectId: 381,
            trackerFrId: 10,
            ttlMs: 60000,
        });
        assert.equal(forEpic.length, 1);
        assert.equal(forEpic[0].id, 201);
        delete process.env.REDMINE_CF_EPIC_LINK_ID;
    });

    it('effort index includes past-milestone FRs with Epic link', async () => {
        const futureDue = '2030-01-01';
        const pastDue = '2020-01-01';

        const client = {
            listProjectVersions: async () => [
                { id: 1, due_date: futureDue },
                { id: 2, due_date: pastDue },
            ],
            listIssues: async () => ({
                total_count: 2,
                issues: [
                    {
                        id: 301,
                        subject: 'Future FR',
                        fixed_version: { id: 1 },
                        custom_fields: [{ id: 99, value: '104' }],
                    },
                    {
                        id: 302,
                        subject: 'Past FR',
                        fixed_version: { id: 2 },
                        custom_fields: [{ id: 99, value: '104' }],
                    },
                ],
            }),
            listCustomFields: async () => ({ custom_fields: [] }),
        };

        const indexes = await buildFrIndexes(client, {
            projectId: 381,
            trackerFrId: 10,
            epicLinkCfId: 99,
            mapIssue,
            ttlMs: 0,
        });

        assert.equal(indexes.roadmap.all.length, 1);
        assert.equal(indexes.roadmap.all[0].id, 301);
        assert.equal(indexes.effort.all.length, 2);
        assert.deepEqual(
            indexes.effort.byEpicId.get(104).map((r) => r.id).sort(),
            [301, 302]
        );

        process.env.REDMINE_CF_EPIC_LINK_ID = '99';
        const effortFrs = await getEffortFeatureRequestsForEpic(client, 104, mapIssue, {
            projectId: 381,
            trackerFrId: 10,
            ttlMs: 60000,
        });
        assert.equal(effortFrs.length, 2);
        delete process.env.REDMINE_CF_EPIC_LINK_ID;
    });

    it('getAllEffortFeatureRequests returns all Epic-link FRs regardless of milestone', async () => {
        const futureDue = '2030-01-01';
        const pastDue = '2020-01-01';

        const client = {
            listProjectVersions: async () => [
                { id: 1, due_date: futureDue },
                { id: 2, due_date: pastDue },
            ],
            listIssues: async () => ({
                total_count: 3,
                issues: [
                    {
                        id: 401,
                        subject: 'Future FR',
                        fixed_version: { id: 1 },
                        custom_fields: [{ id: 99, value: '104' }],
                    },
                    {
                        id: 402,
                        subject: 'Past FR',
                        fixed_version: { id: 2 },
                        custom_fields: [{ id: 99, value: '104' }],
                    },
                    {
                        id: 403,
                        subject: 'No milestone',
                        custom_fields: [{ id: 99, value: '104' }],
                    },
                ],
            }),
            listCustomFields: async () => ({ custom_fields: [] }),
        };

        process.env.REDMINE_CF_EPIC_LINK_ID = '99';
        const all = await getAllEffortFeatureRequests(client, mapIssue, {
            projectId: 381,
            trackerFrId: 10,
            ttlMs: 0,
        });
        assert.deepEqual(all.map((r) => r.id).sort(), [401, 402, 403]);
        delete process.env.REDMINE_CF_EPIC_LINK_ID;
    });
});
