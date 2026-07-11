const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { mapGroupsToRole } = require('../lib/auth/roleFromGroups');
const {
    regenerateSession,
    destroySession,
    setIdentity,
    getIdentity,
    getServerTokens,
} = require('../lib/auth/session');
const { resolveSession } = require('../lib/auth/enforce');

// Pending OIDC flows live in the session keyed by `state` (multi-tab safe).
const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 10;

function defaultAuthLimiter() {
    return rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 60,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: 'rate_limited' },
    });
}

function passthrough(req, res, next) {
    next();
}

// Same-origin guard for /api/logout. Tolerates an absent Origin (non-browser
// clients / browsers that omit it), rejects a mismatched one. Full CSRF for all
// unsafe methods is a later enforcement step.
function isSameOrigin(req, config) {
    const origin = req.get('origin');
    if (!origin) return true;
    try {
        const got = new URL(origin);
        const base = new URL(config.appBaseUrl || `${req.protocol}://${req.get('host')}`);
        return got.protocol === base.protocol && got.host === base.host;
    } catch {
        return false;
    }
}

function prunePending(pending, now) {
    for (const [key, entry] of Object.entries(pending)) {
        if (!entry || entry.exp < now) delete pending[key];
    }
    const keys = Object.keys(pending);
    if (keys.length >= MAX_PENDING) {
        keys.sort((a, b) => pending[a].exp - pending[b].exp);
        delete pending[keys[0]];
    }
}

/**
 * OIDC login/session routes, mounted under /api. Dependencies are injected so
 * the ESM `oidcClient` wrapper can be faked in tests and both provider modes can
 * be exercised with different configs.
 *
 * @param {object} deps.config       frozen auth config
 * @param {object} deps.oidcClient   the oidcClient wrapper (or a fake)
 * @param {Function} [deps.loginRateLimiter]    override (tests pass passthrough)
 * @param {Function} [deps.callbackRateLimiter] override (tests pass passthrough)
 */
function createAuthRouter({ config, oidcClient, socketRegistry, refreshCoordinator, loginRateLimiter, callbackRateLimiter }) {
    const router = express.Router();
    const loginLimiter = loginRateLimiter || defaultAuthLimiter();
    const callbackLimiter = callbackRateLimiter || defaultAuthLimiter();

    router.get('/auth/login', loginLimiter, async (req, res) => {
        try {
            if (!oidcClient.oidcReady()) {
                return res.status(503).json({ error: 'oidc_unavailable' });
            }
            const { url, codeVerifier, state, nonce } = await oidcClient.buildAuthorizationUrl();
            const now = Date.now();
            const pending = req.session.oidc || {};
            prunePending(pending, now);
            pending[state] = { nonce, codeVerifier, exp: now + PENDING_TTL_MS };
            req.session.oidc = pending;
            return res.redirect(302, url);
        } catch (err) {
            console.error('[auth] login init failed:', err.message);
            return res.status(503).json({ error: 'oidc_unavailable' });
        }
    });

    router.get('/auth/callback', callbackLimiter, async (req, res) => {
        const fail = (code) => res.redirect(302, `/?authError=${code}`);

        let currentUrl;
        try {
            currentUrl = new URL(req.originalUrl, config.appBaseUrl);
        } catch {
            return fail('1');
        }

        const state = currentUrl.searchParams.get('state');
        const pendingMap = req.session.oidc || {};
        const pending = state ? pendingMap[state] : null;

        // Read + validate the pending entry by returned state FIRST. An unknown,
        // foreign or expired state must NOT burn any legitimate pending entry.
        if (!pending || pending.exp < Date.now()) {
            return fail('1');
        }

        let result;
        try {
            result = await oidcClient.exchangeCallback(currentUrl, {
                codeVerifier: pending.codeVerifier,
                expectedState: state,
                expectedNonce: pending.nonce,
            });
        } catch (err) {
            console.warn('[auth] callback exchange failed:', err.message);
            delete pendingMap[state]; // clear only the matching entry
            return fail('1');
        }

        const groups = result.claims && result.claims[config.oidc.groupsClaim];
        const mapped = mapGroupsToRole(groups, config);
        if (mapped.denied) {
            console.warn(
                `[auth] group mapping denied (${mapped.denied}) user=${result.claims && result.claims.preferred_username}`,
            );
            delete pendingMap[state];
            return fail('denied');
        }

        // Fixation guard: regenerate (new sid) BEFORE writing canonical identity.
        // This also destroys the pre-auth session holding the pending map.
        try {
            await regenerateSession(req);
        } catch (err) {
            console.error('[auth] session regenerate failed:', err.message);
            return res.status(500).json({ error: 'session_error' });
        }

        setIdentity(req, {
            username: result.claims.preferred_username || result.claims.sub,
            name: result.claims.name || null,
            role: mapped.role,
            authProvider: 'oidc',
            tokenExp: result.expiresAtMs,
            refreshToken: result.refreshToken,
            idToken: result.idToken,
        });

        return res.redirect(302, '/');
    });

    router.get('/me', async (req, res) => {
        // Source of truth for auth state — must never be cached, or an
        // intermediate / bfcache could resurrect a stale {authenticated:true}
        // body after logout.
        res.set('Cache-Control', 'no-store');
        // Same validity + silent-refresh + role-recompute path as requireSession,
        // but a failure is reported gracefully as {authenticated:false} (401)
        // rather than a generic error — this is the frontend's source of truth
        // under OIDC. Shares the refresh coordinator so a refresh here de-dupes
        // against concurrent data-route refreshes for the same session.
        const result = await resolveSession(req, config, oidcClient, socketRegistry, refreshCoordinator);
        if (!result.ok) {
            return res.status(401).json({ authenticated: false });
        }
        const id = result.identity;
        // Project to the client-safe subset ONLY — never leak tokens/tokenExp/authProvider.
        return res.json({
            authenticated: true,
            user: { username: id.username, role: id.role, name: id.name },
        });
    });

    router.post('/logout', async (req, res) => {
        if (config.enforcementActive() && !isSameOrigin(req, config)) {
            return res.status(403).json({ error: 'cross_origin' });
        }

        // Read the ID token BEFORE destroying the session (for id_token_hint).
        const id = getIdentity(req);
        const tokens = getServerTokens(req);
        let endSessionUrl = null;
        if (
            config.isOidcEnabled() &&
            id &&
            id.authProvider === 'oidc' &&
            tokens &&
            tokens.idToken &&
            oidcClient.oidcReady()
        ) {
            try {
                endSessionUrl = await oidcClient.buildEndSessionUrl(tokens.idToken);
            } catch (err) {
                console.warn('[auth] end-session url build failed:', err.message);
            }
        }

        // Capture the sid BEFORE destroy so we can close this session's sockets.
        const sid = req.sessionID;
        try {
            await destroySession(req);
        } catch (err) {
            // Idempotent: still clear the cookie even if the store errored.
            console.error('[auth] logout destroy failed:', err.message);
        }
        if (socketRegistry && sid) socketRegistry.closeSession(sid);

        const cookie = config.cookieOptions();
        res.clearCookie(cookie.name, {
            path: cookie.path,
            httpOnly: cookie.httpOnly,
            sameSite: cookie.sameSite,
            secure: cookie.secure,
        });
        return res.json(endSessionUrl ? { ok: true, endSessionUrl } : { ok: true });
    });

    router.get('/auth/config', (req, res) => {
        res.json({
            oidcEnabled: config.isOidcEnabled(),
            passwordLoginEnabled: !config.isOidcEnabled() || config.isBreakGlassFileEnabled(),
        });
    });

    return router;
}

module.exports = { createAuthRouter, isSameOrigin, passthrough };
