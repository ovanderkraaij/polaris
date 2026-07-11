const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { effortToLegacySpend } = require('./mappers');

describe('effortToLegacySpend', () => {
    it('splits epic own time from feature requests', () => {
        const legacy = effortToLegacySpend('11262', {
            epicId: 11262,
            epicSubject: 'Page layout promotion',
            totalHours: 0.75,
            byIssue: [
                {
                    id: 11262,
                    subject: 'Page layout promotion',
                    status: 'new',
                    hours: 0.35,
                    tracker: 'epic',
                },
                {
                    id: 11263,
                    subject: 'Cross-env page layout promotion',
                    status: 'new',
                    hours: 0.4,
                    tracker: 'featureRequest',
                },
            ],
            meta: { provider: 'easyredmine' },
        });

        assert.equal(legacy.totalSeconds, 2700);
        assert.equal(legacy.spendSeconds.pi, 1260);
        assert.equal(legacy.spendSeconds.nfr, 1440);
        assert.equal(legacy.spendSeconds.epics, 0);
        assert.equal(legacy.included.pi.seconds, 1260);
        assert.equal(legacy.included.featureRequests.length, 1);
        assert.equal(legacy.included.featureRequests[0].key, '11263');
        assert.equal(legacy.included.epics.length, 0);
    });

    it('routes execution issues into child buckets by effortBucket', () => {
        const legacy = effortToLegacySpend('101', {
            epicId: 101,
            epicSubject: 'Epic',
            totalHours: 3,
            byIssue: [
                {
                    id: 5001,
                    subject: 'Fix login',
                    status: 'open',
                    hours: 1,
                    tracker: 'issue',
                    effortBucket: 'bugs',
                    trackerName: 'Bug',
                },
                {
                    id: 5002,
                    subject: 'Implement API',
                    status: 'open',
                    hours: 2,
                    tracker: 'issue',
                    effortBucket: 'tasks',
                    trackerName: 'Task',
                },
            ],
        });

        assert.equal(legacy.spendSeconds.bugs, 3600);
        assert.equal(legacy.spendSeconds.tasks, 7200);
        assert.equal(legacy.spendSeconds.epics, 0);
        assert.equal(legacy.included.children.bugs.length, 1);
        assert.equal(legacy.included.children.tasks.length, 1);
        assert.equal(legacy.included.children.bugs[0].type, 'Bug');
        assert.equal(legacy.meta.nodeCounts.epicChildren, 2);
    });
});
