const fs = require('fs');
const { parseSecret } = require('../lib/auth/sessionMiddleware');

// Central auth configuration for Polaris. dotenv-flow has already populated
// process.env by the time this module loads; here we only read + validate.
//
// The module exports a single frozen config instance built from process.env,
// plus the `createAuthConfig(env)` factory so tests can build alternate
// configs (e.g. a production/OIDC env) without mutating the process.

const DEFAULTS = {
    // groups arrive via the client's dedicated-scope Group Membership mapper
    // (always applied), so no `groups` scope is requested — requesting one that
    // the realm doesn't define as a client scope makes Keycloak reject the auth
    // request with invalid_scope.
    OIDC_SCOPES: 'openid profile',
    OIDC_GROUPS_CLAIM: 'groups',
    // Groups are read from the validated ID token (openid-client v6 exposes
    // validated ID-token claims via tokens.claims(); there is no validated
    // access-token .claims()). Nonce protection is only meaningful with a
    // validated ID token, so the ID token is the default source.
    OIDC_GROUPS_TOKEN: 'id',
    OIDC_ROLE_PREFIX: 'roadmap-planner:',
    OIDC_NO_GROUP: 'deny',
    OIDC_INVALID_GROUP: 'deny',
    OIDC_MULTI_GROUP: 'deny',
    OIDC_DISCOVERY_TIMEOUT_MS: 10000,
    SESSION_TTL_MS: 43200000, // 12h absolute cap
    SESSION_COOKIE_NAME: 'polaris_sid',
};

function byteLength(value) {
    return Buffer.byteLength(String(value || ''), 'utf8');
}

function toInt(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function createAuthConfig(env) {
    env = env || {};

    const nodeEnv = String(env.NODE_ENV || 'development').toLowerCase();
    const authProvider = String(env.AUTH_PROVIDER || 'file').toLowerCase();
    if (authProvider === 'ldap') {
        throw new Error(
            '[auth-config] AUTH_PROVIDER=ldap is no longer supported; use file or oidc',
        );
    }
    const oidcEnabled = authProvider === 'oidc';

    // Enforcement is coupled to the active provider; ENFORCE_SESSION overrides
    // (test-only). Computed once so the startup guards and enforcementActive()
    // can't disagree.
    const enforcementActiveValue =
        env.ENFORCE_SESSION === 'true'
            ? true
            : env.ENFORCE_SESSION === 'false'
              ? false
              : oidcEnabled;

    const cookieSecure = env.SESSION_COOKIE_SECURE === 'true';
    const appBaseUrl = env.APP_BASE_URL || '';
    const trustProxyHopsRaw = env.TRUST_PROXY_HOPS;
    const trustProxyHopsSet = trustProxyHopsRaw !== undefined && trustProxyHopsRaw !== '';
    const sessionSecret = env.SESSION_SECRET || '';

    const oidc = Object.freeze({
        issuerUrl: env.OIDC_ISSUER_URL || '',
        clientId: env.OIDC_CLIENT_ID || '',
        clientSecret: env.OIDC_CLIENT_SECRET || '',
        scopes: env.OIDC_SCOPES || DEFAULTS.OIDC_SCOPES,
        groupsClaim: env.OIDC_GROUPS_CLAIM || DEFAULTS.OIDC_GROUPS_CLAIM,
        groupsToken: (env.OIDC_GROUPS_TOKEN || DEFAULTS.OIDC_GROUPS_TOKEN).toLowerCase(),
        rolePrefix: env.OIDC_ROLE_PREFIX || DEFAULTS.OIDC_ROLE_PREFIX,
        noGroup: (env.OIDC_NO_GROUP || DEFAULTS.OIDC_NO_GROUP).toLowerCase(),
        invalidGroup: (env.OIDC_INVALID_GROUP || DEFAULTS.OIDC_INVALID_GROUP).toLowerCase(),
        multiGroup: (env.OIDC_MULTI_GROUP || DEFAULTS.OIDC_MULTI_GROUP).toLowerCase(),
        postLogoutRedirectUri: env.OIDC_POST_LOGOUT_REDIRECT_URI || '',
        discoveryTimeoutMs: toInt(env.OIDC_DISCOVERY_TIMEOUT_MS, DEFAULTS.OIDC_DISCOVERY_TIMEOUT_MS),
    });

    const session = Object.freeze({
        secret: sessionSecret,
        ttlMs: toInt(env.SESSION_TTL_MS, DEFAULTS.SESSION_TTL_MS),
        cookieName: env.SESSION_COOKIE_NAME || DEFAULTS.SESSION_COOKIE_NAME,
        cookieSecure,
    });

    const breakGlass = Object.freeze({
        flag: env.AUTH_BREAK_GLASS_FILE === 'true',
        usersFile: env.BREAK_GLASS_USERS_FILE || '',
    });

    // --- Production fail-fast (secure-by-default; only fires in prod + OIDC) ---
    if (nodeEnv === 'production' && oidcEnabled) {
        const problems = [];
        if (!cookieSecure) problems.push('SESSION_COOKIE_SECURE must be "true"');
        if (!/^https:\/\//i.test(appBaseUrl)) problems.push('APP_BASE_URL must be an https URL');
        if (!trustProxyHopsSet) problems.push('TRUST_PROXY_HOPS must be set');
        // Validate the PARSED secret (array rotation form signs with each element,
        // so every element — not just the raw string's total length — must be >=32B).
        const parsed = parseSecret(sessionSecret);
        const secretKeys = Array.isArray(parsed) ? parsed : [parsed];
        if (!secretKeys.length || secretKeys.some((k) => byteLength(k) < 32)) {
            problems.push('SESSION_SECRET must be >= 32 bytes (each element when using the array rotation form)');
        }
        // Plan "Secrets" invariant: OIDC client secret required when OIDC enabled.
        if (!oidc.clientSecret) problems.push('OIDC_CLIENT_SECRET must be set');
        // NOTE: OIDC_MULTI_GROUP=highest is a SUPPORTED prod value (product
        // decision) — users in multiple roadmap-planner:<role> groups resolve to
        // the highest-privilege role via roleFromGroups' precedence, not denied.
        if (problems.length) {
            throw new Error(`[auth-config] production OIDC misconfiguration: ${problems.join('; ')}`);
        }
    }

    // Runtime single-replica guardrail. The in-memory session store (memorystore)
    // is only correct at ONE replica — with >1 replica a user's requests land on
    // different in-memory stores and lose their session. Under enforcement, refuse
    // to boot with REPLICA_COUNT>1 (K5 pins it to "1"). Fires in any env (a broken
    // session store isn't only a prod concern); dormant file mode ignores it.
    const replicaCount = parseInt(env.REPLICA_COUNT, 10);
    if (enforcementActiveValue && Number.isFinite(replicaCount) && replicaCount > 1) {
        throw new Error(
            `[auth-config] OIDC in-memory sessions are incompatible with REPLICA_COUNT=${replicaCount} (>1). ` +
                'Run a single replica, or switch to a shared session store before scaling.',
        );
    }

    const cfg = {
        nodeEnv,
        authProvider,
        appBaseUrl,
        // Number of trusted proxy hops for `app.set('trust proxy', …)`; null when unset.
        trustProxyHops: trustProxyHopsSet ? toInt(trustProxyHopsRaw, 1) : null,
        oidc,
        session,
        breakGlass,

        isOidcEnabled() {
            return oidcEnabled;
        },

        // Break-glass file login requires BOTH the app flag AND the secret file
        // actually being present (absent by default in prod). Checked at call
        // time so provisioning the secret takes effect without a config rebuild.
        isBreakGlassFileEnabled() {
            return breakGlass.flag && Boolean(breakGlass.usersFile) && fs.existsSync(breakGlass.usersFile);
        },

        // Enforcement (session/role gating, WS-upgrade auth) is COUPLED to the
        // active provider: on by default only under OIDC. ENFORCE_SESSION is a
        // test-only override ('true' forces on, 'false' forces off).
        enforcementActive() {
            return enforcementActiveValue;
        },

        // Single source of truth for cookie attributes, reused everywhere
        // (session middleware, logout clearing, tests).
        cookieOptions() {
            const secure = cookieSecure;
            // __Host- prefix hardens the cookie in prod; the dev name is used
            // when not secure (browsers reject __Host- without Secure).
            const name = secure ? '__Host-polaris_sid' : session.cookieName;
            const opts = { name, httpOnly: true, sameSite: 'lax', path: '/', secure };
            // CONTRACT: __Host- cookies are ONLY valid with Secure + Path=/ + no Domain (RFC 6265bis).
            if (name.startsWith('__Host-') && (!opts.secure || opts.path !== '/' || opts.domain)) {
                throw new Error('[auth-config] __Host- cookie requires secure + path="/" + no domain');
            }
            return opts;
        },

        // Factory reference so tests can build alternate configs. Attached to the
        // instance (before freeze) because `module.exports = frozen; exports.x = fn`
        // silently no-ops in CommonJS sloppy mode against a frozen object.
        createAuthConfig,
    };

    // Startup consistency warning: break-glass left enabled under OIDC.
    if (oidcEnabled && cfg.isBreakGlassFileEnabled()) {
        console.warn('[auth-config] WARN: break-glass file login is ENABLED under OIDC — disable for normal operation');
    }

    // Transparency: highest-privilege resolution for multi-group members.
    if (oidcEnabled && oidc.multiGroup === 'highest') {
        console.warn('[auth-config] OIDC_MULTI_GROUP=highest — users in multiple roadmap-planner groups resolve to the highest-privilege role (each mapping is audit-logged)');
    }

    return Object.freeze(cfg);
}

module.exports = createAuthConfig(process.env);
