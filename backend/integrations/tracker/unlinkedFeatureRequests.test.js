const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    isUnlinkedPortfolioFr,
    buildUnlinkedFeatureRequestRows,
} = require('./unlinkedFeatureRequests');

describe('unlinkedFeatureRequests', () => {
    it('treats detached FR without Epic link as unlinked', () => {
        assert.equal(
            isUnlinkedPortfolioFr({
                tracker: 'featureRequest',
                parentId: null,
                epicLinkId: null,
            }),
            true
        );
    });

    it('excludes FRs with Epic link CF set', () => {
        assert.equal(
            isUnlinkedPortfolioFr({
                tracker: 'featureRequest',
                parentId: null,
                epicLinkId: 11262,
            }),
            false
        );
    });

    it('excludes legacy parent-child FRs (mock only)', () => {
        assert.equal(
            isUnlinkedPortfolioFr({
                tracker: 'featureRequest',
                parentId: 100,
                epicLinkId: null,
            }),
            false
        );
    });

    it('buildUnlinkedFeatureRequestRows sorts by business value desc', () => {
        const rows = buildUnlinkedFeatureRequestRows([
            {
                id: 2,
                tracker: 'featureRequest',
                parentId: null,
                subject: 'Low',
                status: 'new',
                businessValue: 3,
            },
            {
                id: 1,
                tracker: 'featureRequest',
                parentId: null,
                subject: 'High',
                status: 'new',
                businessValue: 9,
            },
        ]);
        assert.equal(rows.length, 2);
        assert.equal(rows[0].id, 1);
        assert.equal(rows[1].id, 2);
    });
});
