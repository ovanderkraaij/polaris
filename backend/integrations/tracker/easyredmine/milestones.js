/**
 * Resolve Portfolio release titles (e.g. "2.7") to Redmine version (milestone) ids.
 */

const DEFAULT_CACHE_TTL_MS = Number(process.env.REDMINE_VERSION_INDEX_TTL_MS || 300000);

/** @type {{ builtAt: number, byName: Map<string, number> } | null} */
let versionIndexCache = null;

function resetVersionIndexCache() {
    versionIndexCache = null;
}

function normalizeVersionName(name) {
    return String(name || '').trim().toLowerCase();
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {number} projectId
 * @param {number} [ttlMs]
 */
async function ensureVersionIndex(client, projectId, ttlMs = DEFAULT_CACHE_TTL_MS) {
    if (versionIndexCache && Date.now() - versionIndexCache.builtAt < ttlMs) {
        return versionIndexCache;
    }

    const versions = await client.listProjectVersions(projectId);
    const byName = new Map();
    for (const v of versions) {
        const id = Number(v.id);
        const name = normalizeVersionName(v.name);
        if (Number.isFinite(id) && id > 0 && name) {
            byName.set(name, id);
        }
    }

    versionIndexCache = { builtAt: Date.now(), byName };
    return versionIndexCache;
}

/**
 * @param {{ byName: Map<string, number> }} index
 * @param {string} releaseTitle roadmap release column title
 * @returns {number|null}
 */
function resolveVersionIdByReleaseTitle(index, releaseTitle) {
    const key = normalizeVersionName(releaseTitle);
    if (!key) return null;
    const id = index.byName.get(key);
    return Number.isFinite(id) && id > 0 ? id : null;
}

module.exports = {
    ensureVersionIndex,
    resolveVersionIdByReleaseTitle,
    normalizeVersionName,
    resetVersionIndexCache,
};
