const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    STORY_POINT_VALUES,
    normalizeStoryPoints,
    storyPointsFromIssue,
    storyPointsFromCustomFields,
} = require('./storyPoints');

describe('storyPoints', () => {
    it('normalizes allowed values and defaults empty to 0', () => {
        assert.equal(normalizeStoryPoints(null), 0);
        assert.equal(normalizeStoryPoints(''), 0);
        assert.equal(normalizeStoryPoints(8), 8);
        assert.equal(normalizeStoryPoints(4), 0);
        assert.deepEqual(STORY_POINT_VALUES, [0, 1, 2, 3, 5, 8, 13, 21]);
    });

    it('reads easy_story_points from Redmine issue', () => {
        assert.equal(storyPointsFromIssue({ easy_story_points: 5 }), 5);
        assert.equal(storyPointsFromIssue({ easy_story_points: 0 }), 0);
        assert.equal(storyPointsFromIssue({}), 0);
    });

    it('reads Story points custom field by name', () => {
        assert.equal(
            storyPointsFromCustomFields([{ id: 99, name: 'Story points', value: '13' }]),
            13,
        );
        assert.equal(
            storyPointsFromCustomFields([{ id: 12, name: 'Other', value: '5' }]),
            0,
        );
    });
});
