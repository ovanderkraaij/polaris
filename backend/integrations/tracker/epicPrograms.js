/**
 * Polaris program ids (domains.ts) per Portfolio epic.
 */

/**
 * @param {number|string} epicId
 * @param {{ domains?: string[] }} [epic]
 * @param {string[]|undefined} roadmapDomains from roadmaps.json if present
 * @returns {string[]}
 */
function resolveEpicPrograms(epicId, epic = {}, roadmapDomains) {
    if (Array.isArray(epic.domains)) {
        return [...new Set(epic.domains.map(String))];
    }
    if (Array.isArray(roadmapDomains) && roadmapDomains.length > 0) {
        return [...new Set(roadmapDomains.map(String))];
    }
    return [];
}

module.exports = { resolveEpicPrograms };
