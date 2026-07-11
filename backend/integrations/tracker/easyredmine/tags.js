/**
 * Redmine / Easy Redmine issue tags (Jira "labels" equivalent).
 * Sources (first match wins): redmine_tags plugin API, issue.tags / tag_list,
 * optional Tags custom field (REDMINE_CF_TAGS_ID or name "Tags").
 */

/** @param {unknown} raw */
function normalizeTagList(raw) {
    if (raw == null) return [];
    if (Array.isArray(raw)) {
        return raw
            .map((t) => {
                if (typeof t === 'string') return t.trim();
                if (t && typeof t === 'object') {
                    return String(t.name || t.value || t.tag || '').trim();
                }
                return '';
            })
            .filter(Boolean);
    }
    if (typeof raw === 'string') {
        return raw
            .split(/[,;]/)
            .map((s) => s.trim())
            .filter(Boolean);
    }
    return [];
}

/**
 * @param {Array<{ id?: number|string, name?: string, value?: unknown }>|undefined} customFields
 * @param {string|undefined} envCfId
 */
function tagsFromCustomFields(customFields, envCfId) {
    const cfs = customFields || [];
    let cf = null;
    if (envCfId) {
        cf = cfs.find((c) => String(c.id) === String(envCfId));
    }
    if (!cf) {
        cf = cfs.find((c) => /^tags?$/i.test(String(c.name || '').trim()));
    }
    if (!cf) return [];

    const v = cf.value;
    if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
    if (typeof v === 'string' && v.trim()) return normalizeTagList(v);
    return [];
}

/**
 * @param {object} [issue] Raw Redmine issue from REST
 * @param {object} [pluginPayload] Body from GET /issues/:id/tags.json when plugin is installed
 */
function extractTagsFromRedmineIssue(issue = {}, pluginPayload = null) {
    const fromPlugin = normalizeTagList(
        pluginPayload?.tags ||
            pluginPayload?.issue_tags ||
            pluginPayload?.tag_list
    );
    if (fromPlugin.length) return fromPlugin;

    const fromIssue = normalizeTagList(
        issue.tags || issue.tag_list || issue.tag_names
    );
    if (fromIssue.length) return fromIssue;

    return tagsFromCustomFields(
        issue.custom_fields,
        process.env.REDMINE_CF_TAGS_ID
    );
}

/** Tags on a normalized tracker record (mock may still use `labels`). */
function tagsFromTrackerRecord(record) {
    if (!record) return [];
    const tags = record.tags ?? record.labels;
    return normalizeTagList(tags);
}

module.exports = {
    normalizeTagList,
    extractTagsFromRedmineIssue,
    tagsFromTrackerRecord,
};
