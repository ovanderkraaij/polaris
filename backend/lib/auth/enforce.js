const { getIdentity, isSessionValid, destroySession, refreshIdentity } = require('./session');
const { mapGroupsToRole } = require('./roleFromGroups');
const { createRefreshCoordinator } = require('./refreshCoordinator');

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// The OIDC redirect endpoints (GET, so not unsafe anyway) are allowlisted per
// the plan as belt-and-suspenders. Paths are mount-relative to /api.
const ORIGIN_ALLOWLIST = new Set(['/auth/login', '/auth/callback']);

async function safeDestroy(req, socketRegistry) {
    const sid = req.sessionID;
    try {
        await destroySession(req);
    } catch (err) {
        console.error('[enforce] session destroy failed:', err.message);
    }
    if (socketRegistry && sid) socketRegistry.closeSession(sid);
}

/**
 * Gate a request group on a valid server-side session.
 *
 * Enforcement is COUPLED to the active provider: when !enforcementActive() this
 * is a pure passthrough (file/ldap behave exactly as today). Under OIDC it:
 *   - 401s when there is no identity,
 *   - destroys + 401s past the absolute TTL (anchored at loginAt),
 *   - silently refreshes an expired access token (OIDC + refresh token),
 *     RECOMPUTING the role from the fresh claims (destroy + 401 if the refresh
 *     fails or the role no longer maps),
 *   - attaches the resolved identity to req.identity for downstream handlers.
 *
 * @param {object} config      frozen auth config
 * @param {object} oidcClient  wrapper exposing refresh() (may be a fake in tests)
 * @param {object} [socketRegistry]  closes the session's WS sockets on destroy
 * @param {object} [refreshCoordinator]  de-dupes concurrent refreshes per sid
 */
/**
 * Resolve + validate + (silently) refresh a session. Shared by requireSession
 * (which turns a failure into 401 + short-circuits the request) and GET /api/me
 * (which turns a failure into {authenticated:false} gracefully). Does NOT check
 * enforcementActive — callers decide when to run it. On an invalid/expired
 * session it destroys the session (and closes its WS sockets) before returning.
 *
 * @returns {Promise<{ok:true, identity:object} |
 *   {ok:false, reason:'unauthenticated'|'session_expired'|'refresh_failed'|'role_unmapped'}>}
 */
async function resolveSession(req, config, oidcClient, socketRegistry, refreshCoordinator) {
    const coordinator = refreshCoordinator || createRefreshCoordinator();

    const id = getIdentity(req);
    if (!id) return { ok: false, reason: 'unauthenticated' };

    const now = Date.now();

    // Absolute TTL, checked explicitly BEFORE refresh so a refresh cannot slide
    // the cap (loginAt is preserved by refreshIdentity). A falsy ttlMs
    // (0/undefined) means "no absolute cap" — kept consistent with the WS
    // socket-lifetime guard in collab/ws.js.
    if (config.session.ttlMs && id.loginAt && now - id.loginAt > config.session.ttlMs) {
        await safeDestroy(req, socketRegistry);
        return { ok: false, reason: 'session_expired' };
    }

    // Silent refresh when the access token has expired but the session is still
    // within the absolute TTL.
    if (id.tokenExp != null && now >= id.tokenExp) {
        const tokens = req.session.tokens || {};
        if (id.authProvider !== 'oidc' || !tokens.refreshToken || !oidcClient) {
            await safeDestroy(req, socketRegistry);
            return { ok: false, reason: 'session_expired' };
        }
        let refreshed;
        try {
            // De-dupe: concurrent requests for this sid share ONE refresh call,
            // so the "loser" can't invalidate a just-rotated token and tear down
            // the session/WS the winner refreshed successfully.
            refreshed = await coordinator.run(req.sessionID, () => oidcClient.refresh(tokens.refreshToken));
        } catch (err) {
            console.warn('[enforce] token refresh failed:', err.message);
            await safeDestroy(req, socketRegistry);
            return { ok: false, reason: 'refresh_failed' };
        }
        const groups = refreshed.claims && refreshed.claims[config.oidc.groupsClaim];
        const mapped = mapGroupsToRole(groups, config);
        if (mapped.denied) {
            console.warn(`[enforce] refreshed identity no longer maps to a role (${mapped.denied})`);
            await safeDestroy(req, socketRegistry);
            return { ok: false, reason: 'role_unmapped' };
        }
        refreshIdentity(req, {
            role: mapped.role,
            tokenExp: refreshed.expiresAtMs,
            refreshToken: refreshed.refreshToken,
            idToken: refreshed.idToken,
        });
    }

    // Final gate — MUST pass config.session.ttlMs (the TTL check is opt-in on
    // that 3rd arg; omitting it silently disables the absolute cap).
    if (!isSessionValid(req, Date.now(), config.session.ttlMs)) {
        await safeDestroy(req, socketRegistry);
        return { ok: false, reason: 'session_expired' };
    }

    return { ok: true, identity: getIdentity(req) };
}

function requireSession(config, oidcClient, socketRegistry, refreshCoordinator) {
    // One coordinator per mount (app.js injects a shared one via app.locals);
    // falls back to a per-instance coordinator so unit tests need not wire it.
    const coordinator = refreshCoordinator || createRefreshCoordinator();
    return async (req, res, next) => {
        // Dormant passthrough in file/ldap mode — kept OUT of resolveSession so
        // /api/me can still resolve a session regardless of the active provider.
        if (!config.enforcementActive()) return next();

        const result = await resolveSession(req, config, oidcClient, socketRegistry, coordinator);
        if (!result.ok) return res.status(401).json({ error: result.reason });

        req.identity = result.identity;
        return next();
    };
}

/**
 * Require the session role ∈ roles. Fails CLOSED under enforcement.
 *
 * CONTRACT: must be mounted BEHIND requireSession. Dormant (!enforcementActive)
 * → passthrough so the route keeps today's own check. Under enforcement a
 * missing identity (requireSession absent / no session) → 401, NOT open.
 */
function requireRole(config, roles) {
    const allowed = new Set(roles);
    return (req, res, next) => {
        if (!config.enforcementActive()) return next();
        const id = req.identity || getIdentity(req);
        if (!id) return res.status(401).json({ error: 'unauthenticated' });
        if (!allowed.has(id.role)) return res.status(403).json({ error: 'forbidden' });
        return next();
    };
}

function sameOrigin(originValue, config, req) {
    if (!originValue) return false;
    try {
        const got = new URL(originValue);
        const base = new URL(config.appBaseUrl || `${req.protocol}://${req.get('host')}`);
        return got.protocol === base.protocol && got.host === base.host;
    } catch {
        return false;
    }
}

/**
 * CSRF/Origin guard for ALL unsafe methods under /api. Enforcement-coupled
 * (dormant passthrough in file/ldap). Requires a same-origin Origin (falling
 * back to Referer when Origin is absent) and rejects non-JSON bodies on writes.
 * Allowlists the OIDC redirect endpoints only; /api/logout is NOT exempt.
 */
function originCheck(config) {
    return (req, res, next) => {
        if (!config.enforcementActive()) return next();
        if (!UNSAFE_METHODS.has(req.method)) return next();
        if (ORIGIN_ALLOWLIST.has(req.path)) return next();

        const origin = req.get('origin') || req.get('referer') || null;
        if (!sameOrigin(origin, config, req)) {
            return res.status(403).json({ error: 'bad_origin' });
        }

        // A write carrying a body must be JSON (blocks HTML-form auto-submission:
        // application/x-www-form-urlencoded, multipart/form-data, text/plain).
        const hasBody =
            Number(req.headers['content-length'] || 0) > 0 || Boolean(req.headers['transfer-encoding']);
        const contentType = req.headers['content-type'] || '';
        if (hasBody && !/^application\/json\b/i.test(contentType)) {
            return res.status(415).json({ error: 'unsupported_media_type' });
        }

        return next();
    };
}

module.exports = { resolveSession, requireSession, requireRole, originCheck, sameOrigin };
