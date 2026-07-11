/**
 * Map Polaris program ids (domains.ts) → Easy Redmine Program enumeration on Epic.
 */

/** @type {Record<string, string>} */
const ROADMAP_PROGRAM_LABELS = {
    powertrain: 'Powertrain',
    infotainment: 'Infotainment',
    'mobile-apps': 'Mobile apps',
    telematics: 'Telematics',
    'shared-services': 'Shared services',
};

const PROGRAM_CF_ID = Number(process.env.REDMINE_CF_PROGRAM_ID) || null;

/**
 * @param {string} label
 */
function normalizeProgramLabel(label) {
    return String(label)
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

/** @type {Map<string, string>} */
const LABEL_TO_ROADMAP_ID = new Map(
    Object.entries(ROADMAP_PROGRAM_LABELS).map(([programId, label]) => [
        normalizeProgramLabel(label),
        programId,
    ])
);

/**
 * @param {{ possible_values?: { value: string, label: string }[] }} fieldDef
 * @param {string} roadmapProgramId
 */
function resolveProgramEnumeration(fieldDef, roadmapProgramId) {
    const wantedLabel = ROADMAP_PROGRAM_LABELS[roadmapProgramId];
    if (!wantedLabel) return null;
    const wanted = normalizeProgramLabel(wantedLabel);
    for (const pv of fieldDef.possible_values || []) {
        if (normalizeProgramLabel(pv.label) === wanted) {
            return { value: String(pv.value), label: pv.label };
        }
    }
    return null;
}

/**
 * @param {{ possible_values?: { value: string, label: string }[] }} programFieldDef
 * @param {string[]} roadmapProgramIds
 * @returns {{ id: number, value: string[] } | null}
 */
function buildProgramsCustomField(programFieldDef, roadmapProgramIds) {
    const cfId = PROGRAM_CF_ID || programFieldDef?.id;
    if (!cfId) return null;

    const values = [];
    for (const programId of roadmapProgramIds || []) {
        const match = resolveProgramEnumeration(programFieldDef, programId);
        if (match) values.push(match.value);
    }

    return {
        id: Number(cfId),
        value: values,
    };
}

module.exports = {
    ROADMAP_PROGRAM_LABELS,
    PROGRAM_CF_ID,
    normalizeProgramLabel,
    resolveProgramEnumeration,
    buildProgramsCustomField,
};
