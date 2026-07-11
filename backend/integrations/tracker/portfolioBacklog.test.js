const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    buildPortfolioBacklogRows,
    resolveFrEpicLinkId,
    compareEpics,
    compareFeatureRequests,
} = require('./portfolioBacklog');

describe('buildPortfolioBacklogRows', () => {
    it('groups detached FRs by epicLinkId custom field', () => {
        const epics = [{ id: 11262, subject: 'Cross-env', status: 'open', labels: [] }];
        const featureRequests = [
            {
                id: 11263,
                parentId: null,
                epicLinkId: 11262,
                subject: 'Cross-env FR',
                status: 'new',
                businessValue: 8,
            },
        ];
        const inventory = {
            epicLinks: new Set(),
            frKeysByEpic: new Map(),
            themesByEpic: new Map(),
        };

        const rows = buildPortfolioBacklogRows(epics, featureRequests, inventory);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].id, 11262);
        assert.equal(rows[0].featureRequests.length, 1);
        assert.equal(rows[0].featureRequests[0].id, 11263);
        assert.equal(resolveFrEpicLinkId(featureRequests[0]), '11262');
    });

    it('lists new epics and epics with new FRs only', () => {
        const epics = [
            { id: 100, subject: 'Alpha', status: 'open', labels: ['page-builder'] },
            { id: 2, subject: 'Beta', status: 'open', labels: [] },
        ];
        const featureRequests = [
            { id: 10, parentId: 100, subject: 'FR-A', status: 'new', businessValue: 5 },
            { id: 11, parentId: 100, subject: 'FR-B', status: 'new', businessValue: 3 },
            { id: 20, parentId: 2, subject: 'FR-C', status: 'new', businessValue: 1 },
            { id: 21, parentId: 2, subject: 'FR-D', status: 'new', businessValue: 2 },
        ];
        const inventory = {
            epicLinks: new Set(['2']),
            frKeysByEpic: new Map([['2', new Set(['20'])]]),
            themesByEpic: new Map([['2', ['in-cabin-experience']]]),
        };

        const rows = buildPortfolioBacklogRows(epics, featureRequests, inventory);
        assert.equal(rows.length, 2);

        const alpha = rows.find((r) => r.id === 100);
        assert.equal(alpha.importMode, 'initial');
        assert.equal(alpha.featureRequests.every((fr) => !fr.onRoadmap), true);
        assert.ok(alpha.themes.includes('in-cabin-experience'));

        const beta = rows.find((r) => r.id === 2);
        assert.equal(beta.importMode, 'reimport');
        assert.equal(beta.hasNewFeatureRequests, true);
        assert.equal(beta.featureRequests.find((fr) => fr.id === 20).onRoadmap, true);
        assert.deepEqual(beta.themes, ['in-cabin-experience']);
    });

    it('omits epics fully in sync', () => {
        const epics = [{ id: 9, subject: 'Done', status: 'open', labels: [] }];
        const featureRequests = [
            { id: 99, parentId: 9, subject: 'FR', status: 'new', businessValue: 1 },
        ];
        const inventory = {
            epicLinks: new Set(['9']),
            frKeysByEpic: new Map([['9', new Set(['99'])]]),
            themesByEpic: new Map(),
        };
        const rows = buildPortfolioBacklogRows(epics, featureRequests, inventory);
        assert.equal(rows.length, 0);
    });

    it('sorts epics by theme ASC then updatedOn DESC', () => {
        const epics = [
            {
                id: 1,
                subject: 'Z',
                status: 'open',
                labels: [],
                updatedOn: '2026-01-01T00:00:00.000Z',
            },
            {
                id: 2,
                subject: 'A',
                status: 'open',
                labels: [],
                updatedOn: '2026-06-01T00:00:00.000Z',
            },
            {
                id: 3,
                subject: 'B',
                status: 'open',
                labels: [],
                updatedOn: '2026-03-01T00:00:00.000Z',
            },
        ];
        epics[0].themes = ['customer-engagement'];
        epics[1].themes = ['customer-engagement'];
        epics[2].themes = ['in-cabin-experience'];

        const inventory = {
            epicLinks: new Set(),
            frKeysByEpic: new Map(),
            themesByEpic: new Map(),
        };

        const rows = buildPortfolioBacklogRows(epics, [], inventory);
        assert.deepEqual(
            rows.map((r) => r.id),
            [3, 2, 1]
        );
    });

    it('sorts FRs by business value DESC then updatedOn DESC', () => {
        const frs = [
            { businessValue: 5, updatedOn: '2026-01-01T00:00:00.000Z' },
            { businessValue: 8, updatedOn: '2026-01-01T00:00:00.000Z' },
            { businessValue: 8, updatedOn: '2026-06-01T00:00:00.000Z' },
            { businessValue: null, updatedOn: '2026-12-01T00:00:00.000Z' },
        ];
        const sorted = [...frs].sort(compareFeatureRequests);
        assert.equal(sorted[0].businessValue, 8);
        assert.equal(sorted[0].updatedOn, '2026-06-01T00:00:00.000Z');
        assert.equal(sorted[1].businessValue, 8);
        assert.equal(sorted[2].businessValue, 5);
        assert.equal(sorted[3].businessValue, null);
    });
});
