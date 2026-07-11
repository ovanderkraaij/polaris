const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
    resolveCustomFieldPayload,
    resolveCustomFieldId,
    resetCustomFieldIndex,
    normalizeCfName,
} = require('./customFields');

describe('easyredmine/customFields', () => {
    beforeEach(() => resetCustomFieldIndex());

    it('normalizeCfName lowercases and trims', () => {
        assert.equal(normalizeCfName('  Business Value '), 'business value');
    });

    it('prefers env id when set', async () => {
        const client = { listCustomFields: async () => ({ custom_fields: [] }) };
        const payload = await resolveCustomFieldPayload(client, {
            envId: 46,
            names: ['Business value'],
            value: '8',
        });
        assert.deepEqual(payload, [{ id: 46, value: '8' }]);
    });

    it('resolveCustomFieldId returns null when name missing', async () => {
        const client = { listCustomFields: async () => ({ custom_fields: [] }) };
        const id = await resolveCustomFieldId(client, {
            names: ['Epic link'],
            tracker: 'featureRequest',
        });
        assert.equal(id, null);
    });

    it('resolveCustomFieldId resolves Epic link by name', async () => {
        const client = {
            listCustomFields: async () => ({
                custom_fields: [
                    {
                        id: 51,
                        name: 'Epic link',
                        field_format: 'int',
                        trackers: [{ name: 'Feature Request' }],
                    },
                ],
            }),
        };
        const id = await resolveCustomFieldId(client, {
            names: ['Epic link'],
            tracker: 'featureRequest',
        });
        assert.equal(id, 51);
    });

    it('resolves id by name for Feature Request tracker', async () => {
        const client = {
            listCustomFields: async () => ({
                custom_fields: [
                    {
                        id: 46,
                        name: 'Business value',
                        field_format: 'int',
                        trackers: [{ name: 'Feature Request' }],
                    },
                ],
            }),
        };
        const payload = await resolveCustomFieldPayload(client, {
            names: ['Business value'],
            value: '7',
            tracker: 'featureRequest',
        });
        assert.deepEqual(payload, [{ id: 46, value: '7' }]);
    });
});
