const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    normalizeTagList,
    extractTagsFromRedmineIssue,
    tagsFromTrackerRecord,
} = require('./tags');

describe('easyredmine/tags', () => {
    it('normalizes string and array tag shapes', () => {
        assert.deepEqual(normalizeTagList('a, b;c'), ['a', 'b', 'c']);
        assert.deepEqual(normalizeTagList([{ name: 'powertrain' }, 'connected-car']), [
            'powertrain',
            'connected-car',
        ]);
    });

    it('reads tags from redmine_tags plugin payload', () => {
        const tags = extractTagsFromRedmineIssue(
            {},
            { tags: [{ name: 'on-roadmap' }, { name: 'powertrain' }] }
        );
        assert.deepEqual(tags, ['on-roadmap', 'powertrain']);
    });

    it('reads tags from Tags custom field by name', () => {
        const tags = extractTagsFromRedmineIssue({
            custom_fields: [
                { id: 99, name: 'Tags', value: 'page-builder, xp-layer' },
            ],
        });
        assert.deepEqual(tags, ['page-builder', 'xp-layer']);
    });

    it('tagsFromTrackerRecord prefers tags over labels', () => {
        assert.deepEqual(
            tagsFromTrackerRecord({ tags: ['a'], labels: ['b'] }),
            ['a']
        );
        assert.deepEqual(tagsFromTrackerRecord({ labels: ['legacy'] }), ['legacy']);
    });
});
