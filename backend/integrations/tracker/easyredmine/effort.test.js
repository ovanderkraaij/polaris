const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { listAllTimeEntriesForIssue, sumHoursForIssue } = require('./effort');

describe('easyredmine/effort', () => {
    it('sumHoursForIssue paginates and sums hours', async () => {
        const calls = [];
        const client = {
            async listTimeEntries(params) {
                calls.push(params);
                if (params.offset === 0) {
                    return {
                        total_count: 3,
                        time_entries: [
                            { id: 1, hours: 1.5 },
                            { id: 2, hours: 2 },
                        ],
                    };
                }
                return {
                    total_count: 3,
                    time_entries: [{ id: 3, hours: 0.5 }],
                };
            },
        };

        const hours = await sumHoursForIssue(client, 11262);
        assert.equal(hours, 4);
        assert.equal(calls.length, 2);
        assert.deepEqual(calls[0], { issue_id: 11262, limit: 100, offset: 0 });
        assert.deepEqual(calls[1], { issue_id: 11262, limit: 100, offset: 2 });
    });

    it('listAllTimeEntriesForIssue returns empty when none', async () => {
        const client = {
            listTimeEntries: async () => ({ total_count: 0, time_entries: [] }),
        };
        const entries = await listAllTimeEntriesForIssue(client, 1);
        assert.deepEqual(entries, []);
    });
});
