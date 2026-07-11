const {
    ROADMAP_THEME_LABELS,
    REDMINE_THEME_VALUE_TO_ROADMAP,
    THEME_CF_ID,
    normalizeThemeLabel,
} = require('../../roadmap/redmineThemeField');

/** @type {Map<string, string>} normalized Redmine label → Polaris theme id */
const LABEL_TO_ROADMAP_ID = new Map(
    Object.entries(ROADMAP_THEME_LABELS).map(([themeId, label]) => [
        normalizeThemeLabel(label),
        themeId,
    ])
);

/**
 * @param {string} raw
 * @returns {string|null}
 */
function roadmapThemeIdFromRedmineToken(raw) {
    const token = String(raw ?? '').trim();
    if (!token) return null;

    if (Object.prototype.hasOwnProperty.call(ROADMAP_THEME_LABELS, token)) {
        return token;
    }

    if (Object.prototype.hasOwnProperty.call(REDMINE_THEME_VALUE_TO_ROADMAP, token)) {
        return REDMINE_THEME_VALUE_TO_ROADMAP[token];
    }

    const byLabel = LABEL_TO_ROADMAP_ID.get(normalizeThemeLabel(token));
    if (byLabel) return byLabel;

    const slug = token.toLowerCase().replace(/\s+/g, '-');
    if (Object.prototype.hasOwnProperty.call(ROADMAP_THEME_LABELS, slug)) {
        return slug;
    }

    return null;
}

/**
 * Read Theme custom field values from a Redmine issue → Polaris theme ids.
 *
 * @param {Array<{ id?: number, name?: string, value?: string|string[] }>} [customFields]
 * @returns {string[]}
 */
function themesFromRedmineCustomFields(customFields) {
    const out = new Set();

    for (const cf of customFields || []) {
        const name = String(cf.name || '').toLowerCase();
        const isTheme =
            Number(cf.id) === THEME_CF_ID || (name.includes('theme') && !name.includes('sub'));
        if (!isTheme) continue;

        const rawValues = Array.isArray(cf.value)
            ? cf.value
            : cf.value != null && cf.value !== ''
              ? [cf.value]
              : [];

        for (const raw of rawValues) {
            const themeId = roadmapThemeIdFromRedmineToken(raw);
            if (themeId) out.add(themeId);
        }
    }

    return [...out];
}

module.exports = {
    themesFromRedmineCustomFields,
    roadmapThemeIdFromRedmineToken,
};
