const {
    ROADMAP_PROGRAM_LABELS,
    PROGRAM_CF_ID,
    normalizeProgramLabel,
} = require('../../roadmap/redmineProgramField');

/** @type {Map<string, string>} */
const LABEL_TO_ROADMAP_ID = new Map(
    Object.entries(ROADMAP_PROGRAM_LABELS).map(([programId, label]) => [
        normalizeProgramLabel(label),
        programId,
    ])
);

/**
 * @param {string} raw
 * @returns {string|null}
 */
function roadmapProgramIdFromRedmineToken(raw) {
    const token = String(raw ?? '').trim();
    if (!token) return null;

    if (Object.prototype.hasOwnProperty.call(ROADMAP_PROGRAM_LABELS, token)) {
        return token;
    }

    const byLabel = LABEL_TO_ROADMAP_ID.get(normalizeProgramLabel(token));
    if (byLabel) return byLabel;

    const slug = token.toLowerCase().replace(/\s+/g, '-');
    if (Object.prototype.hasOwnProperty.call(ROADMAP_PROGRAM_LABELS, slug)) {
        return slug;
    }

    return null;
}

/**
 * Read Program custom field values from a Redmine issue → Polaris domain ids.
 *
 * @param {Array<{ id?: number, name?: string, value?: string|string[] }>} [customFields]
 * @returns {string[]}
 */
function programsFromRedmineCustomFields(customFields) {
    const out = new Set();

    for (const cf of customFields || []) {
        const name = String(cf.name || '').toLowerCase();
        const isProgram =
            (PROGRAM_CF_ID && Number(cf.id) === PROGRAM_CF_ID) ||
            name === 'program' ||
            name.includes('program');
        if (!isProgram) continue;

        const rawValues = Array.isArray(cf.value)
            ? cf.value
            : cf.value != null && cf.value !== ''
              ? [cf.value]
              : [];

        for (const raw of rawValues) {
            const programId = roadmapProgramIdFromRedmineToken(raw);
            if (programId) out.add(programId);
        }
    }

    return [...out];
}

module.exports = {
    programsFromRedmineCustomFields,
    roadmapProgramIdFromRedmineToken,
};
