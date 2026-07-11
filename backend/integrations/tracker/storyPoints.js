/** Allowed Fibonacci-style story point values for Feature Requests. */
const STORY_POINT_VALUES = [0, 1, 2, 3, 5, 8, 13, 21];

/** Legacy custom-field names (mock / older setups). Easy Redmine uses issue.easy_story_points. */
const STORY_POINTS_CF_NAMES = ['Story points', 'story_points'];

/**
 * @param {unknown} raw
 * @returns {number}
 */
function normalizeStoryPoints(raw) {
    if (raw == null || raw === '') return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return STORY_POINT_VALUES.includes(n) ? n : 0;
}

/**
 * Read story points from a Redmine issue (Easy Redmine native field) or custom fields.
 * @param {{ easy_story_points?: unknown, custom_fields?: Array<{ id?: number, name?: string, value?: unknown }> }} issue
 * @param {number|null} [cfId]
 * @returns {number}
 */
function storyPointsFromIssue(issue, cfId) {
    if (!issue) return 0;
    if (issue.easy_story_points != null && issue.easy_story_points !== '') {
        return normalizeStoryPoints(issue.easy_story_points);
    }
    return storyPointsFromCustomFields(issue.custom_fields, cfId);
}

/**
 * @param {Array<{ id?: number, name?: string, value?: unknown }>} customFields
 * @param {number|null} [cfId]
 * @returns {number}
 */
function storyPointsFromCustomFields(customFields, cfId) {
    const fields = customFields || [];
    for (const cf of fields) {
        if (cfId != null && Number(cf.id) === Number(cfId)) {
            return normalizeStoryPoints(cf.value);
        }
    }
    for (const cf of fields) {
        const name = String(cf.name || '').trim().toLowerCase();
        if (name === 'story points' || name === 'story_points') {
            return normalizeStoryPoints(cf.value);
        }
    }
    return 0;
}

module.exports = {
    STORY_POINT_VALUES,
    STORY_POINTS_CF_NAMES,
    normalizeStoryPoints,
    storyPointsFromIssue,
    storyPointsFromCustomFields,
};
