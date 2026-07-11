const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { resolvePasswordProvider } = require('../lib/auth/providers');
const { regenerateSession, setIdentity } = require('../lib/auth/session');

const WINDOW_MS = 15 * 60 * 1000;

// Per-IP limit on POST /api/login (brute-force / DoS guard).
function defaultLoginLimiter() {
    return rateLimit({
        windowMs: WINDOW_MS,
        limit: 60,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { error: 'rate_limited' },
    });
}

// Tighter USERNAME-keyed limit for the break-glass password path (plan
// "Rate limiting"). Keyed on the submitted username (not IP), so the generator
// does not touch req.ip and needs no ipKeyGenerator/IPv6 handling.
function defaultBreakGlassLimiter() {
    return rateLimit({
        windowMs: WINDOW_MS,
        limit: 20,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        keyGenerator: (req) => `bg:${String((req.body && req.body.username) || '').trim().toLowerCase()}`,
        message: { error: 'rate_limited' },
    });
}

/**
 * POST /api/login (password login), mounted under /api.
 *
 * Behaviour is COUPLED to the active provider:
 *  - !enforcementActive() (file today): authenticate and return
 *    {success, user} with NO session and NO cookie — exactly as before.
 *  - enforcementActive() (OIDC break-glass, or ENFORCE_SESSION): regenerate the
 *    session and write the canonical identity, then return the same body.
 *
 * Under OIDC, password login is break-glass only — permitted solely when the
 * flag AND the break-glass secret are present. Every break-glass attempt is
 * audit-logged (success AND failure, username-tagged).
 *
 * @param {object} deps.config  frozen auth config
 * @param {Function} [deps.loginRateLimiter]       override (tests pass passthrough)
 * @param {Function} [deps.breakGlassRateLimiter]  override (tests pass passthrough)
 */
function createLoginRouter({ config, loginRateLimiter, breakGlassRateLimiter }) {
    const router = express.Router();
    const chain = [loginRateLimiter || defaultLoginLimiter()];
    // The username-keyed break-glass limiter only applies while OIDC is active
    // (password login = break-glass); file mode keeps just the per-IP limit.
    if (config.isOidcEnabled()) {
        chain.push(breakGlassRateLimiter || defaultBreakGlassLimiter());
    }

    router.post('/login', ...chain, async (req, res) => {
        const { username, password } = req.body || {};
        const breakGlass = config.isOidcEnabled(); // password login under OIDC = break-glass
        const provider = resolvePasswordProvider(config); // null => disabled under OIDC

        try {
            if (!provider) {
                console.warn(`[LOGIN] break-glass DENIED (password login disabled) user=${username}`);
                return res.status(401).json({ error: 'Password login is disabled' });
            }

            if (breakGlass) {
                console.warn(`[LOGIN] break-glass ATTEMPT user=${username} provider=${provider.name}`);
            } else {
                console.log(`[LOGIN] ${username} via ${provider.name}`);
            }

            const result = await provider.authenticate(username, password);
            const user = {
                username: result.username,
                role: result.role,
                name: result.fullName || result.name,
            };

            if (config.enforcementActive()) {
                await regenerateSession(req);
                setIdentity(req, {
                    username: user.username,
                    role: user.role,
                    name: user.name,
                    authProvider: provider.name,
                });
            }

            if (breakGlass) {
                console.warn(`[LOGIN] break-glass SUCCESS user=${user.username} role=${user.role}`);
            }
            return res.json({ success: true, user });
        } catch (err) {
            if (breakGlass) {
                console.warn(`[LOGIN] break-glass FAILURE user=${username}: ${err.message}`);
            } else {
                console.error('[LOGIN] Authentication failed:', err.message);
            }
            return res.status(401).json({ error: err.message });
        }
    });

    return router;
}

module.exports = { createLoginRouter };
