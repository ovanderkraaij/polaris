// routes/filters.js
const express = require('express');
const path = require('path');
const { readJson, writeJson } = require('./_jsonStore');
const config = require('../config/auth');

const router = express.Router();

const DATA_DIR = path.join(process.cwd(), 'data', 'json');
const FILTERS_DIR = path.join(DATA_DIR, 'filters');

const SCOPE = { PERSONAL: 'personal', GLOBAL: 'global' };
const LIMIT_PER_SCOPE = 50;

/** Resolve the acting username.
 *  Under enforcement the session identity is authoritative (the x-user header is
 *  IGNORED). Dormant (file/ldap) keeps today's dev-only header shortcut. */
function getUsername(req) {
    if (config.enforcementActive()) {
        return (req.identity && req.identity.username) || 'anonymous';
    }
    return (
        req.user?.username ||
        req.user?.name ||
        req.headers['x-user'] || // handy for local dev/testing
        'anonymous'
    );
}

function globalFile() {
    return path.join(FILTERS_DIR, 'filters.global.json');
}
function personalFile(username) {
    return path.join(FILTERS_DIR, `filters.user.${username}.json`);
}

/** Normalizes a filter record */
function normalizeRecord(rec) {
    return {
        name: String(rec.name || '').trim(),
        scope: rec.scope === SCOPE.GLOBAL ? SCOPE.GLOBAL : SCOPE.PERSONAL,
        owner: rec.owner || null, // set for personal
        filters: rec.filters || {},
        createdAt: rec.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
}

/** GET /api/filters?scope=personal|global
 *  For personal, returns the current user's list.
 *  For global, returns shared list. */
router.get('/filters', async (req, res) => {
    try {
        const raw = Array.isArray(req.query.scope)
            ? req.query.scope[0]
            : req.query.scope;
        const scope = String(raw || SCOPE.PERSONAL).toLowerCase();

        if (![SCOPE.PERSONAL, SCOPE.GLOBAL].includes(scope)) {
            return res.status(400).json({ error: 'Invalid scope' });
        }

        if (scope === SCOPE.GLOBAL) {
            const list = await readJson(globalFile(), []);
            return res.json(list);
        } else {
            const username = getUsername(req);
            const list = await readJson(personalFile(username), []);
            return res.json(list);
        }
    } catch (err) {
        console.error('[filters] GET failed', err?.stack || err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** POST /api/filters
 *  Body: { name: string, scope: 'personal'|'global', filters: FilterState }
 *  - Overwrites by (name+scope) (and owner for personal)
 *  - Enforces max 50 when creating NEW (not overwrite) */
router.post('/filters', async (req, res) => {
    try {
        const { name, scope, filters } = req.body || {};
        const cleanName = String(name || '').trim();
        const cleanScope =
            scope === SCOPE.GLOBAL ? SCOPE.GLOBAL : SCOPE.PERSONAL;

        if (!cleanName) {
            return res.status(400).json({ error: 'Name is required' });
        }
        if (![SCOPE.PERSONAL, SCOPE.GLOBAL].includes(cleanScope)) {
            return res.status(400).json({ error: 'Invalid scope' });
        }

        if (cleanScope === SCOPE.GLOBAL) {
            const file = globalFile();
            const list = await readJson(file, []);
            const idx = list.findIndex((r) => r.name === cleanName);
            if (idx === -1 && list.length >= LIMIT_PER_SCOPE) {
                return res
                    .status(409)
                    .json({ error: `Limit of ${LIMIT_PER_SCOPE} global filters reached` });
            }

            if (idx >= 0) {
                // overwrite
                const prev = list[idx];
                list[idx] = normalizeRecord({
                    ...prev,
                    name: cleanName,
                    scope: SCOPE.GLOBAL,
                    filters,
                    createdAt: prev.createdAt
                });
            } else {
                list.push(
                    normalizeRecord({
                        name: cleanName,
                        scope: SCOPE.GLOBAL,
                        owner: null,
                        filters
                    })
                );
            }
            await writeJson(file, list);
            // Return the updated list to avoid an immediate follow-up GET
            return res.status(200).json({ ok: true, list });
        } else {
            const username = getUsername(req);
            const file = personalFile(username);
            const list = await readJson(file, []);
            const idx = list.findIndex((r) => r.name === cleanName);
            if (idx === -1 && list.length >= LIMIT_PER_SCOPE) {
                return res
                    .status(409)
                    .json({ error: `Limit of ${LIMIT_PER_SCOPE} personal filters reached` });
            }

            if (idx >= 0) {
                const prev = list[idx];
                list[idx] = normalizeRecord({
                    ...prev,
                    name: cleanName,
                    scope: SCOPE.PERSONAL,
                    owner: username,
                    filters,
                    createdAt: prev.createdAt
                });
            } else {
                list.push(
                    normalizeRecord({
                        name: cleanName,
                        scope: SCOPE.PERSONAL,
                        owner: username,
                        filters
                    })
                );
            }
            await writeJson(file, list);
            // Return the updated list to avoid an immediate follow-up GET
            return res.status(200).json({ ok: true, list });
        }
    } catch (err) {
        console.error('[filters] POST failed', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** DELETE /api/filters/:scope/:name
 *  - For personal, deletes from current user’s list
 *  - For global, deletes from global list
 *  - Anyone can delete (per your rule) */
router.delete('/filters/:scope/:name', async (req, res) => {
    try {
        const scopeParam = String(req.params.scope || '').toLowerCase();
        const nameParam = decodeURIComponent(req.params.name || '').trim();
        if (!nameParam) return res.status(400).json({ error: 'Name is required' });

        if (![SCOPE.PERSONAL, SCOPE.GLOBAL].includes(scopeParam)) {
            return res.status(400).json({ error: 'Invalid scope' });
        }

        if (scopeParam === SCOPE.GLOBAL) {
            const file = globalFile();
            const list = await readJson(file, []);
            const next = list.filter((r) => r.name !== nameParam);
            if (next.length === list.length) return res.status(404).json({ error: 'Not found' });
            await writeJson(file, next);
            // Return the updated list so the client doesn’t need to refetch immediately
            return res.status(200).json({ ok: true, list: next });
        } else {
            const username = getUsername(req);
            const file = personalFile(username);
            const list = await readJson(file, []);
            const next = list.filter((r) => r.name !== nameParam);
            if (next.length === list.length) return res.status(404).json({ error: 'Not found' });
            await writeJson(file, next);
            // Return the updated list so the client doesn’t need to refetch immediately
            return res.status(200).json({ ok: true, list: next });
        }
    } catch (err) {
        console.error('[filters] DELETE failed', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** (Optional) GET /api/filters/all
 *  Returns { personal: [...], global: [...] } for convenience */
router.get('/filters/all', async (req, res) => {
    try {
        const username = getUsername(req);
        const personal = await readJson(personalFile(username), []);
        const global = await readJson(globalFile(), []);
        res.json({ personal, global });
    } catch (err) {
        console.error('[filters] GET all failed', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

module.exports = router;