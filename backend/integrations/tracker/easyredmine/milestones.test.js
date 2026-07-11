const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
    ensureVersionIndex,
    resolveVersionIdByReleaseTitle,
    resetVersionIndexCache,
} = require('./milestones');

describe('easyredmine/milestones', () => {
    beforeEach(() => resetVersionIndexCache());

    it('resolves release title to version id case-insensitively', async () => {
        const client = {
            listProjectVersions: async () => [
                { id: 150, name: '2.7', due_date: '2026-08-09' },
                { id: 154, name: '3.0', due_date: '2027-03-12' },
            ],
        };
        const index = await ensureVersionIndex(client, 381, 0);
        assert.equal(resolveVersionIdByReleaseTitle(index, '2.7'), 150);
        assert.equal(resolveVersionIdByReleaseTitle(index, ' 3.0 '), 154);
        assert.equal(resolveVersionIdByReleaseTitle(index, '9.9'), null);
    });
});
