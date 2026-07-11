/**
 * Commercial theme ids (see frontend/src/constants/themes.ts) per Portfolio epic.
 * Used when epic is not yet in roadmaps.json or has no themes set on the roadmap.
 */
const EPIC_THEMES_BY_ID = {
    801: ['vehicle-platform'],
    802: ['in-cabin-experience'],
    803: ['customer-engagement'],
};

/**
 * @param {number|string} epicId
 * @param {{ themes?: string[], labels?: string[] }} [epic]
 * @param {string[]|undefined} roadmapThemes from roadmaps.json if present
 * @returns {string[]}
 */
function resolveEpicThemes(epicId, epic = {}, roadmapThemes) {
    if (Array.isArray(epic.themes)) {
        return [...new Set(epic.themes.map(String))];
    }
    if (Array.isArray(roadmapThemes) && roadmapThemes.length > 0) {
        return [...new Set(roadmapThemes.map(String))];
    }
    const mapped = EPIC_THEMES_BY_ID[Number(epicId)];
    if (mapped?.length) return [...mapped];
    return inferThemesFromLabels(epic.tags || epic.labels);
}

/** @param {string[]|undefined} labels */
function inferThemesFromLabels(labels) {
    const set = new Set();
    const L = (labels || []).map((x) => String(x).toLowerCase());
    if (
        L.some((l) =>
            ['infotainment', 'in-cabin-experience', 'connected-car', 'head-unit'].includes(l),
        )
    ) {
        set.add('in-cabin-experience');
    }
    if (L.some((l) => ['dealer', 'mobile-apps', 'customer-engagement'].includes(l))) {
        set.add('customer-engagement');
    }
    if (L.some((l) => ['ev', 'telematics', 'vehicle-platform', 'connected-car'].includes(l))) {
        set.add('vehicle-platform');
    }
    if (L.some((l) => ['market-launch', 'go-to-market'].includes(l))) {
        set.add('market-launch');
    }
    return [...set];
}

module.exports = { EPIC_THEMES_BY_ID, resolveEpicThemes, inferThemesFromLabels };
