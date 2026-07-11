const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    themesFromRedmineCustomFields,
    roadmapThemeIdFromRedmineToken,
} = require('./redmineThemes');

describe('redmineThemes', () => {
    it('maps Theme enumeration value ids from Redmine API', () => {
        assert.equal(roadmapThemeIdFromRedmineToken('1'), 'in-cabin-experience');
        assert.equal(roadmapThemeIdFromRedmineToken('3'), 'market-launch');
        const themes = themesFromRedmineCustomFields([
            { id: 50, name: 'Theme', value: ['3'] },
        ]);
        assert.deepEqual(themes, ['market-launch']);
    });

    it('maps Theme custom field label to roadmap theme id', () => {
        const themes = themesFromRedmineCustomFields([
            { id: 50, name: 'Theme', value: 'In-cabin experience' },
        ]);
        assert.deepEqual(themes, ['in-cabin-experience']);
    });

    it('maps theme slug and engagement label variants', () => {
        assert.equal(roadmapThemeIdFromRedmineToken('vehicle-platform'), 'vehicle-platform');
        assert.equal(roadmapThemeIdFromRedmineToken('Customer engagement'), 'customer-engagement');
    });

    it('supports multi-value theme fields', () => {
        const themes = themesFromRedmineCustomFields([
            {
                id: 50,
                name: 'Theme',
                value: ['Vehicle platform', 'Market launch'],
            },
        ]);
        assert.deepEqual(themes, ['vehicle-platform', 'market-launch']);
    });

    it('ignores unrelated custom fields', () => {
        const themes = themesFromRedmineCustomFields([
            { id: 12, name: 'Business value', value: '8' },
        ]);
        assert.deepEqual(themes, []);
    });
});
