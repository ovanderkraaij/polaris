const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createMockTracker } = require('./adapter');

describe('mock tracker value writes', () => {
    it('updateEpicMarketValue sets marketValue on epic', async () => {
        const t = createMockTracker();
        const epic = (await t.getPortfolioEpicsAndFeatureRequests()).epics[0];
        assert.ok(epic?.id);

        const r = await t.updateEpicMarketValue(epic.id, 420);
        assert.equal(r.success, true);

        const again = await t.getEpic(epic.id);
        assert.equal(again.marketValue, 420);
    });

    it('updatePlanningItemValueByKey rejects epic tracker', async () => {
        const t = createMockTracker();
        const epic = (await t.getPortfolioEpicsAndFeatureRequests()).epics[0];
        const r = await t.updatePlanningItemValueByKey(epic.id, 5);
        assert.equal(r.success, false);
        assert.equal(r.error, 'TRACKER_MISMATCH');
    });
});
