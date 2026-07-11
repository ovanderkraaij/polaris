const crypto = require('crypto');
const session = require('express-session');
const createMemoryStore = require('memorystore');

// Per-boot random fallback so file/ldap mode (which never writes a session and
// therefore never signs a cookie) can still mount the middleware without a
// configured secret. Prod+OIDC is guaranteed a real >=32B SESSION_SECRET by the
// config fail-fast, so this fallback is never used to sign anything real.
const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

// SESSION_SECRET may be a JSON array string "[\"new\",\"old\"]" for graceful
// signing-key rotation (express-session accepts an array; index 0 signs, the
// rest verify). A plain string is passed through unchanged.
//
// Exported and reused by config/auth.js so the prod fail-fast validates the SAME
// parsed shape it will actually sign with — otherwise a raw string that is >=32
// bytes overall could pass while every per-key element is far weaker.
function parseSecret(raw) {
    if (typeof raw === 'string' && raw.trim().startsWith('[')) {
        try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr) && arr.length && arr.every((s) => typeof s === 'string')) {
                return arr;
            }
        } catch {
            /* fall through to raw string */
        }
    }
    return raw;
}

function buildDefaultStore(config) {
    const MemoryStore = createMemoryStore(session);
    // checkPeriod reaps expired sessions; its timer is unref'd by memorystore.
    return new MemoryStore({
        ttl: config.session.ttlMs,
        checkPeriod: Math.min(config.session.ttlMs, 60 * 60 * 1000),
        max: 5000,
    });
}

/**
 * express-session middleware wired from the auth config.
 *
 * saveUninitialized:false is load-bearing: no session is persisted and NO cookie
 * is set until an identity (or pending OIDC flow) is written. This keeps the app
 * dormant in file/ldap mode — behaviourally identical to today.
 *
 * @param {object} config  the frozen auth config (config/auth.js)
 * @param {{store?: object}} [opts]  inject a store (tests pass a fresh MemoryStore)
 */
function createSessionMiddleware(config, opts = {}) {
    const cookie = config.cookieOptions();
    return session({
        name: cookie.name,
        secret: parseSecret(config.session.secret) || FALLBACK_SECRET,
        resave: false,
        saveUninitialized: false,
        store: opts.store || buildDefaultStore(config),
        cookie: {
            httpOnly: cookie.httpOnly,
            sameSite: cookie.sameSite,
            path: cookie.path,
            secure: cookie.secure,
            maxAge: config.session.ttlMs,
        },
    });
}

module.exports = { createSessionMiddleware, parseSecret };
