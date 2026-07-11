// Session identity helpers. Deliberately decoupled from express-session wiring
// (a later step): every function takes a `req`-like object exposing a
// `req.session`, so these are unit-testable against a plain stub.
//
// Secrets (refresh token, ID token) live under req.session.tokens and are NEVER
// returned by getIdentity(), so the client-facing identity can't leak them.

/** Promisified express-session regenerate() — new sid, fresh empty session. */
function regenerateSession(req) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
    });
}

/** Promisified express-session destroy(). */
function destroySession(req) {
    return new Promise((resolve, reject) => {
        req.session.destroy((err) => (err ? reject(err) : resolve()));
    });
}

/**
 * Write the canonical server-side identity after a successful auth.
 * MUST be called only AFTER regenerateSession() resolves (fixation guard).
 *
 * @param identity.tokenExp epoch MILLISECONDS of access-token expiry (the OIDC
 *        callback converts the token `exp` seconds -> ms at the boundary), or null.
 * @param identity.refreshToken server-only; stored under session.tokens, never returned.
 * @param identity.idToken server-only (id_token_hint for logout); never returned.
 */
function setIdentity(req, identity) {
    const { username, role, name, authProvider, tokenExp, refreshToken, idToken } = identity || {};
    req.session.identity = {
        username,
        role,
        name: name || null,
        authProvider: authProvider || null,
        tokenExp: tokenExp == null ? null : tokenExp,
        loginAt: Date.now(),
    };
    req.session.tokens = {
        refreshToken: refreshToken == null ? null : refreshToken,
        idToken: idToken == null ? null : idToken,
    };
    return req.session.identity;
}

/** Client-safe identity subset (no tokens), or null when unauthenticated. */
function getIdentity(req) {
    if (!req || !req.session || !req.session.identity) return null;
    return req.session.identity;
}

/** Server-only token bundle ({refreshToken, idToken}) or null. */
function getServerTokens(req) {
    if (!req || !req.session || !req.session.tokens) return null;
    return req.session.tokens;
}

/**
 * Validity = has identity AND not past access-token exp AND (optionally) within
 * the absolute TTL measured from loginAt.
 *
 * @param now epoch ms (defaults to Date.now()).
 * @param ttlMs optional absolute session cap in ms. It is a 3rd param (rather
 *        than part of the (req, now) contract) because the cap comes from config,
 *        not the session object; omit it to check token-exp only.
 */
function isSessionValid(req, now = Date.now(), ttlMs) {
    const id = getIdentity(req);
    if (!id) return false;
    if (ttlMs && id.loginAt && now - id.loginAt > ttlMs) return false;
    if (id.tokenExp != null && now >= id.tokenExp) return false;
    return true;
}

/**
 * Update an existing identity after a silent token refresh — recompute role,
 * rotate tokens/exp — WITHOUT resetting loginAt.
 *
 * CONTRACT: loginAt is the absolute-TTL anchor and MUST stay at the original
 * login. setIdentity() re-stamps loginAt=now (correct for a fresh auth); using
 * it on refresh would turn the absolute cap into a sliding window. username,
 * name and authProvider are also preserved.
 */
function refreshIdentity(req, { role, tokenExp, refreshToken, idToken }) {
    if (!req || !req.session || !req.session.identity) return null;
    const id = req.session.identity;
    id.role = role;
    id.tokenExp = tokenExp == null ? null : tokenExp;
    const prev = req.session.tokens || {};
    req.session.tokens = {
        refreshToken: refreshToken == null ? prev.refreshToken || null : refreshToken,
        idToken: idToken == null ? prev.idToken || null : idToken,
    };
    return id;
}

module.exports = {
    regenerateSession,
    destroySession,
    setIdentity,
    getIdentity,
    getServerTokens,
    isSessionValid,
    refreshIdentity,
};
