const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    effortBucketFromTrackerName,
    effortBucketForMockIssue,
} = require('./effortBuckets');

describe('effortBuckets', () => {
    it('maps Redmine tracker names to spend buckets', () => {
        assert.equal(effortBucketFromTrackerName('Task'), 'tasks');
        assert.equal(effortBucketFromTrackerName('Bug'), 'bugs');
        assert.equal(effortBucketFromTrackerName('User Story'), 'stories');
        assert.equal(effortBucketFromTrackerName('Incident'), 'incidents');
        assert.equal(effortBucketFromTrackerName('Support'), 'misc');
    });

    it('uses mock labels when present', () => {
        assert.equal(
            effortBucketForMockIssue({ labels: ['bug', 'regression'] }),
            'bugs'
        );
        assert.equal(
            effortBucketForMockIssue({ labels: ['task'] }),
            'tasks'
        );
        assert.equal(effortBucketForMockIssue({ labels: [] }), 'misc');
    });
});
