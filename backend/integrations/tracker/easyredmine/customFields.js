/**
 * Resolve Easy Redmine custom field ids by name (name-only PUT often returns 204 without updating).
 */

/** @type {Map<string, { id: number, name: string, field_format: string, trackers: string[] }> | null} */
let indexByNormalizedName = null;

function normalizeCfName(name) {
    return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 */
async function ensureCustomFieldIndex(client) {
    if (indexByNormalizedName) return indexByNormalizedName;
    const data = await client.listCustomFields();
    indexByNormalizedName = new Map();
    for (const f of data?.custom_fields || []) {
        const id = Number(f.id);
        if (!Number.isFinite(id)) continue;
        const entry = {
            id,
            name: f.name || '',
            field_format: f.field_format || '',
            trackers: (f.trackers || []).map((t) => String(t.name || '').toLowerCase()),
        };
        indexByNormalizedName.set(normalizeCfName(f.name), entry);
    }
    return indexByNormalizedName;
}

/**
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {{ envId?: string|number, names: string[], tracker?: 'epic'|'featureRequest'|'issue' }} opts
 */
async function resolveCustomFieldPayload(client, opts) {
    const envNum = Number(opts.envId);
    if (Number.isFinite(envNum) && envNum > 0) {
        return [{ id: envNum, value: opts.value }];
    }

    const index = await ensureCustomFieldIndex(client);
    for (const name of opts.names) {
        const hit = index.get(normalizeCfName(name));
        if (!hit) continue;
        if (opts.tracker) {
            const want = opts.tracker === 'featureRequest' ? 'feature request' : opts.tracker;
            if (hit.trackers.length && !hit.trackers.some((t) => t.includes(want))) {
                continue;
            }
        }
        return [{ id: hit.id, value: opts.value }];
    }

    return [{ name: opts.names[0], value: opts.value }];
}

/**
 * Resolve a custom field id by env override or name (read path).
 * @param {import('./client').createReadonlyRedmineClient extends (...args: any) => infer R ? R : never} client
 * @param {{ envId?: string|number, names: string[], tracker?: 'epic'|'featureRequest'|'issue' }} opts
 * @returns {Promise<number|null>}
 */
async function resolveCustomFieldId(client, opts) {
    const envNum = Number(opts.envId);
    if (Number.isFinite(envNum) && envNum > 0) {
        return envNum;
    }

    const index = await ensureCustomFieldIndex(client);
    for (const name of opts.names) {
        const hit = index.get(normalizeCfName(name));
        if (!hit) continue;
        if (opts.tracker) {
            const want = opts.tracker === 'featureRequest' ? 'feature request' : opts.tracker;
            if (hit.trackers.length && !hit.trackers.some((t) => t.includes(want))) {
                continue;
            }
        }
        return hit.id;
    }

    return null;
}

/** Clear cache (tests). */
function resetCustomFieldIndex() {
    indexByNormalizedName = null;
}

module.exports = {
    ensureCustomFieldIndex,
    resolveCustomFieldPayload,
    resolveCustomFieldId,
    resetCustomFieldIndex,
    normalizeCfName,
};
