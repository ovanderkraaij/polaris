const config = require('../../config/auth');

// The ONLY place `openid-client` (an ESM-only, type:module package) is touched.
// It is loaded via dynamic import() and every v6 call is isolated here so the
// rest of the CommonJS backend never imports ESM. Discovery is a singleton init
// promise: success is cached indefinitely; failure is cached briefly with
// exponential backoff + jitter so a down IdP doesn't hammer discovery, and
// callers fail closed until it recovers.

const MAX_BACKOFF_MS = 30_000;

let _mod = null; // cached real openid-client module
let _moduleOverride = null; // test seam (see __setModuleForTests)
let _configuration = null; // cached v6 Configuration (success)
let _initPromise = null; // in-flight discovery (shared by concurrent callers)
let _failUntil = 0; // backoff deadline: refuse discovery before this ts
let _backoffMs = 1_000;

async function loadModule() {
    if (_moduleOverride) return _moduleOverride;
    if (!_mod) _mod = await import('openid-client');
    return _mod;
}

function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        if (timer.unref) timer.unref();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** True once discovery has succeeded and a Configuration is cached. Never triggers I/O. */
function oidcReady() {
    return _configuration != null;
}

async function init() {
    if (_configuration) return _configuration;
    if (_initPromise) return _initPromise;
    if (Date.now() < _failUntil) {
        throw new Error('OIDC discovery is in backoff after a recent failure');
    }
    _initPromise = (async () => {
        const oc = await loadModule();
        // openid-client `timeout` is in SECONDS and also propagates to the
        // resolved Configuration (bounding token/refresh HTTP calls too). The
        // Promise.race adds a hard wall-clock ms bound on discovery itself.
        const timeoutSec = Math.max(1, Math.ceil(config.oidc.discoveryTimeoutMs / 1000));
        const discovering = oc.discovery(
            new URL(config.oidc.issuerUrl),
            config.oidc.clientId,
            config.oidc.clientSecret,
            undefined,
            { timeout: timeoutSec },
        );
        return withTimeout(discovering, config.oidc.discoveryTimeoutMs, 'OIDC discovery');
    })();

    try {
        _configuration = await _initPromise;
        _backoffMs = 1_000; // reset backoff on success
        return _configuration;
    } catch (err) {
        const jitter = Math.floor(Math.random() * 500);
        _failUntil = Date.now() + Math.min(_backoffMs, MAX_BACKOFF_MS) + jitter;
        _backoffMs = Math.min(_backoffMs * 2, MAX_BACKOFF_MS);
        _configuration = null;
        throw err;
    } finally {
        _initPromise = null;
    }
}

/** Fire-and-forget discovery warm-up (called from index.js in OIDC mode). */
function startInit() {
    return init();
}

/**
 * PKCE(S256) + state + nonce authorization URL.
 * @returns {Promise<{url:string, codeVerifier:string, state:string, nonce:string}>}
 */
async function buildAuthorizationUrl() {
    const oc = await loadModule();
    const cfg = await init();
    const codeVerifier = oc.randomPKCECodeVerifier();
    const codeChallenge = await oc.calculatePKCECodeChallenge(codeVerifier);
    const state = oc.randomState();
    const nonce = oc.randomNonce();
    // new URL(path, base) so a trailing slash on APP_BASE_URL can't yield //api.
    const redirectUri = new URL('/api/auth/callback', config.appBaseUrl).href;
    const url = oc.buildAuthorizationUrl(cfg, {
        redirect_uri: redirectUri,
        scope: config.oidc.scopes,
        response_type: 'code',
        response_mode: 'query', // GET callback only; reject form_post
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        state,
        nonce,
    });
    return { url: url.href, codeVerifier, state, nonce };
}

function tokenExpiryMs(tokens) {
    const expiresInSec = tokens.expiresIn();
    return typeof expiresInSec === 'number' ? Date.now() + expiresInSec * 1000 : null;
}

/**
 * Exchange the authorization code. Fail-closed: an ID token MUST be present and
 * validated (nonce protection is only meaningful with a validated ID token), so
 * a callback that yields no `claims()` is rejected.
 * @returns {Promise<{claims:object, refreshToken:string|null, idToken:string|null, expiresAtMs:number|null}>}
 */
async function exchangeCallback(currentUrl, { codeVerifier, expectedState, expectedNonce }) {
    const oc = await loadModule();
    const cfg = await init();
    const tokens = await oc.authorizationCodeGrant(cfg, currentUrl, {
        pkceCodeVerifier: codeVerifier,
        expectedState,
        expectedNonce,
    });
    const claims = tokens.claims();
    if (!claims) {
        throw new Error('OIDC callback returned no validated ID token');
    }
    return {
        claims,
        refreshToken: tokens.refresh_token || null,
        idToken: tokens.id_token || null,
        expiresAtMs: tokenExpiryMs(tokens),
    };
}

/**
 * Refresh-token rotation. Claims may be absent on refresh (id_token optional);
 * the caller RECOMPUTES the role from whatever verified claims come back.
 */
async function refresh(refreshToken) {
    const oc = await loadModule();
    const cfg = await init();
    // Hard wall-clock bound so a hung Keycloak refresh becomes a refresh FAILURE
    // (caller destroys the session -> 401) rather than hanging requireSession /
    // resolveSession / GET /api/me. The library also applies its own per-request
    // timeout from discovery; this is the belt-and-suspenders ms cap.
    const tokens = await withTimeout(
        oc.refreshTokenGrant(cfg, refreshToken),
        config.oidc.discoveryTimeoutMs,
        'OIDC token refresh',
    );
    return {
        claims: tokens.claims() || null,
        refreshToken: tokens.refresh_token || refreshToken,
        idToken: tokens.id_token || null,
        expiresAtMs: tokenExpiryMs(tokens),
    };
}

/** Keycloak end-session URL with id_token_hint + server-configured post-logout redirect. */
async function buildEndSessionUrl(idToken) {
    const oc = await loadModule();
    const cfg = await init();
    const params = {};
    if (idToken) params.id_token_hint = idToken;
    if (config.oidc.postLogoutRedirectUri) {
        params.post_logout_redirect_uri = config.oidc.postLogoutRedirectUri;
    }
    return oc.buildEndSessionUrl(cfg, params).href;
}

// --- test seams (unit-test the wrapper's own logic against a fake ESM module) ---
// CONTRACT: production code never calls these; they exist so the fail-closed and
// backoff/timeout branches are exercisable without a live IdP or network.
function __setModuleForTests(fakeModule) {
    _moduleOverride = fakeModule;
    __resetForTests();
}
function __resetForTests() {
    _configuration = null;
    _initPromise = null;
    _failUntil = 0;
    _backoffMs = 1_000;
}

module.exports = {
    oidcReady,
    startInit,
    buildAuthorizationUrl,
    exchangeCallback,
    refresh,
    buildEndSessionUrl,
    __setModuleForTests,
    __resetForTests,
};
