const { normalizeCfName } = require('./customFields');
const {
    THEME_CF_ID,
    buildThemesCustomField,
} = require('../../../roadmap/redmineThemeField');
const {
    PROGRAM_CF_ID,
    buildProgramsCustomField,
} = require('../../../roadmap/redmineProgramField');

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {{ envId?: number|null, names: string[], trackerName: string }} opts
 */
async function loadEnumerationFieldDef(client, opts) {
    const data = await client.listCustomFields();
    const envId = Number(opts.envId);
    const fields = data?.custom_fields || [];

    let field = null;
    if (Number.isFinite(envId) && envId > 0) {
        field = fields.find((f) => Number(f.id) === envId) || null;
    }
    if (!field) {
        for (const name of opts.names) {
            const hit = fields.find(
                (f) => normalizeCfName(f.name) === normalizeCfName(name)
            );
            if (hit) {
                field = hit;
                break;
            }
        }
    }
    if (!field) return null;

    const onEpic = (field.trackers || []).some((t) =>
        /epic/i.test(String(t.name || ''))
    );
    if (!onEpic) return null;
    return field;
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {string[]} roadmapThemeIds
 */
async function themesCustomFieldsForWrite(client, roadmapThemeIds) {
    const fieldDef = await loadEnumerationFieldDef(client, {
        envId: THEME_CF_ID,
        names: ['Theme'],
        trackerName: 'epic',
    });
    if (!fieldDef) {
        return { ok: false, error: 'THEME_CF_NOT_FOUND' };
    }
    const cf = buildThemesCustomField(fieldDef, roadmapThemeIds);
    if (!cf) {
        return { ok: false, error: 'THEME_MAP_FAILED' };
    }
    return { ok: true, fields: [cf] };
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {string[]} roadmapProgramIds
 */
async function programsCustomFieldsForWrite(client, roadmapProgramIds) {
    const fieldDef = await loadEnumerationFieldDef(client, {
        envId: PROGRAM_CF_ID,
        names: ['Program'],
        trackerName: 'epic',
    });
    if (!fieldDef) {
        return { ok: false, error: 'PROGRAM_CF_NOT_FOUND' };
    }
    const cf = buildProgramsCustomField(fieldDef, roadmapProgramIds);
    if (!cf) {
        return { ok: false, error: 'PROGRAM_MAP_FAILED' };
    }
    return { ok: true, fields: [cf] };
}

module.exports = {
    loadEnumerationFieldDef,
    themesCustomFieldsForWrite,
    programsCustomFieldsForWrite,
};
