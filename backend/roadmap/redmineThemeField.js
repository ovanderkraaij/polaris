/**
 * Map roadmap commercial theme ids → Easy Redmine Theme enumeration (custom field on Epic).
 * Labels must match values configured in Redmine admin (see themes.ts).
 */

/** @type {Record<string, string>} */
const ROADMAP_THEME_LABELS = {
    'vehicle-platform': 'Vehicle platform',
    'in-cabin-experience': 'In-cabin experience',
    'customer-engagement': 'Customer engagement',
    'market-launch': 'Market launch',
};

/** Redmine Theme CF enumeration value → roadmap id (custom field #50 on Portfolio epics). */
const REDMINE_THEME_VALUE_TO_ROADMAP = {
    '1': 'in-cabin-experience',
    '2': 'customer-engagement',
    '3': 'market-launch',
    '4': 'vehicle-platform',
};

const THEME_CF_ID = Number(process.env.REDMINE_CF_THEME_ID || 50);

/**
 * @param {string} label
 */
function normalizeThemeLabel(label) {
    return String(label)
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .replace(/\s*&\s*/g, ' & ');
}

/**
 * @param {{ possible_values?: { value: string, label: string }[] }} fieldDef
 * @param {string} roadmapThemeId
 * @returns {{ value: string, label: string } | null}
 */
function resolveThemeEnumeration(fieldDef, roadmapThemeId) {
    const wantedLabel = ROADMAP_THEME_LABELS[roadmapThemeId];
    if (!wantedLabel) return null;
    const wanted = normalizeThemeLabel(wantedLabel);
    for (const pv of fieldDef.possible_values || []) {
        if (normalizeThemeLabel(pv.label) === wanted) {
            return { value: String(pv.value), label: pv.label };
        }
    }
    return null;
}

/**
 * @param {{ possible_values?: { value: string, label: string }[] }} themeFieldDef
 * @param {string} roadmapThemeId
 * @returns {{ id: number, value: string[] } | null}
 */
function buildThemeCustomField(themeFieldDef, roadmapThemeId) {
    const match = resolveThemeEnumeration(themeFieldDef, roadmapThemeId);
    if (!match) return null;
    return {
        id: THEME_CF_ID,
        value: [match.value],
    };
}

/**
 * @param {{ possible_values?: { value: string, label: string }[] }} themeFieldDef
 * @param {string[]} roadmapThemeIds
 * @returns {{ id: number, value: string[] } | null}
 */
function buildThemesCustomField(themeFieldDef, roadmapThemeIds) {
    const values = [];
    for (const themeId of roadmapThemeIds || []) {
        const match = resolveThemeEnumeration(themeFieldDef, themeId);
        if (match) values.push(String(match.value));
    }
    return {
        id: THEME_CF_ID,
        value: values,
    };
}

/**
 * @param {string} roadmapThemeId
 * @returns {string}
 */
function expectedThemeLabel(roadmapThemeId) {
    return ROADMAP_THEME_LABELS[roadmapThemeId] || roadmapThemeId;
}

module.exports = {
    ROADMAP_THEME_LABELS,
    REDMINE_THEME_VALUE_TO_ROADMAP,
    THEME_CF_ID,
    normalizeThemeLabel,
    resolveThemeEnumeration,
    buildThemeCustomField,
    buildThemesCustomField,
    expectedThemeLabel,
};
