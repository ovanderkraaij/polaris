const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { collectExecutionIssuesForEpic } = require('./executionIssues');

function mapIssue(issue) {
    const name = (issue.tracker?.name || '').toLowerCase();
    let tracker = 'issue';
    if (name.includes('epic')) tracker = 'epic';
    else if (name.includes('feature')) tracker = 'featureRequest';
    return {
        id: issue.id,
        tracker,
        subject: issue.subject,
        status: 'open',
    };
}

describe('collectExecutionIssuesForEpic', () => {
    it('collects tasks under epic and under FRs, skipping duplicates', async () => {
        const listed = {
            100: [{ id: 201, subject: 'Epic task', tracker: { name: 'Task' } }],
            110: [{ id: 301, subject: 'FR task', tracker: { name: 'Bug' } }],
            111: [],
        };

        const client = {
            listIssues: async ({ parent_id }) => ({
                issues: listed[parent_id] || [],
                total_count: (listed[parent_id] || []).length,
            }),
        };

        const rows = await collectExecutionIssuesForEpic(
            client,
            381,
            100,
            [{ id: 110 }, { id: 111 }],
            mapIssue
        );

        assert.equal(rows.length, 2);
        assert.deepEqual(
            rows.map((r) => [r.id, r.effortBucket]),
            [
                [201, 'tasks'],
                [301, 'bugs'],
            ]
        );
    });

    it('ignores epic and feature request children', async () => {
        const client = {
            listIssues: async () => ({
                issues: [
                    { id: 1, subject: 'Epic child', tracker: { name: 'Epic' } },
                    {
                        id: 2,
                        subject: 'FR child',
                        tracker: { name: 'Feature request' },
                    },
                    { id: 3, subject: 'Real task', tracker: { name: 'Task' } },
                ],
                total_count: 3,
            }),
        };

        const rows = await collectExecutionIssuesForEpic(
            client,
            381,
            50,
            [],
            mapIssue
        );

        assert.equal(rows.length, 1);
        assert.equal(rows[0].id, 3);
        assert.equal(rows[0].effortBucket, 'tasks');
    });
});
