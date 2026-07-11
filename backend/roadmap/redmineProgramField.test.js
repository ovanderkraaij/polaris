const test = require('node:test');
const assert = require('node:assert/strict');
const {
    resolveProgramEnumeration,
    buildProgramsCustomField,
} = require('./redmineProgramField');

const mockField = {
    id: 51,
    possible_values: [
        { value: '1', label: 'Powertrain' },
        { value: '2', label: 'Infotainment' },
        { value: '3', label: 'Mobile apps' },
    ],
};

test('resolveProgramEnumeration matches roadmap program id to Redmine value', () => {
    const m = resolveProgramEnumeration(mockField, 'mobile-apps');
    assert.equal(m?.value, '3');
    assert.equal(m?.label, 'Mobile apps');
});

test('buildProgramsCustomField returns multi-value custom_fields payload', () => {
    const cf = buildProgramsCustomField(mockField, ['powertrain', 'mobile-apps']);
    assert.deepEqual(cf, { id: 51, value: ['1', '3'] });
});

test('unknown program id is skipped in buildProgramsCustomField', () => {
    const cf = buildProgramsCustomField(mockField, ['unknown-program', 'mobile-apps']);
    assert.deepEqual(cf, { id: 51, value: ['3'] });
});
