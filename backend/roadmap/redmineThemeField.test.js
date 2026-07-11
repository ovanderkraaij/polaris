const test = require('node:test');
const assert = require('node:assert/strict');
const {
    resolveThemeEnumeration,
    buildThemeCustomField,
    buildThemesCustomField,
} = require('./redmineThemeField');

const mockField = {
    possible_values: [
        { value: '1', label: 'In-cabin experience' },
        { value: '2', label: 'Customer engagement' },
        { value: '4', label: 'Vehicle platform' },
    ],
};

test('resolveThemeEnumeration matches roadmap theme id to Redmine value', () => {
    const m = resolveThemeEnumeration(mockField, 'vehicle-platform');
    assert.equal(m?.value, '4');
    assert.equal(m?.label, 'Vehicle platform');
});

test('buildThemeCustomField returns custom_fields payload', () => {
    const cf = buildThemeCustomField(mockField, 'in-cabin-experience');
    assert.deepEqual(cf, { id: 50, value: ['1'] });
});

test('missing Redmine label returns null', () => {
    assert.equal(resolveThemeEnumeration(mockField, 'market-launch'), null);
});

test('buildThemesCustomField writes multiple enumeration values', () => {
    const cf = buildThemesCustomField(mockField, ['in-cabin-experience', 'vehicle-platform']);
    assert.deepEqual(cf, { id: 50, value: ['1', '4'] });
});
