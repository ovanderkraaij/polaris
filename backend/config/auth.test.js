const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./auth');

const { createAuthConfig } = config;

// A production+OIDC env that satisfies every fail-fast requirement.
function prodEnv(overrides = {}) {
    return {
        NODE_ENV: 'production',
        AUTH_PROVIDER: 'oidc',
        SESSION_COOKIE_SECURE: 'true',
        APP_BASE_URL: 'https://roadmap.example.com',
        TRUST_PROXY_HOPS: '1',
        SESSION_SECRET: 'x'.repeat(32),
        OIDC_CLIENT_SECRET: 'client-secret-value',
        ...overrides,
    };
}

describe('config/auth', () => {
    const tmpFiles = [];
    after(() => tmpFiles.forEach((f) => fs.existsSync(f) && fs.unlinkSync(f)));

    it('exposes the singleton plus the createAuthConfig factory', () => {
        assert.equal(typeof config.createAuthConfig, 'function');
        assert.equal(typeof config.isOidcEnabled, 'function');
        assert.ok(Object.isFrozen(config));
    });

    it('defaults are correct in file mode', () => {
        const c = createAuthConfig({ AUTH_PROVIDER: 'file' });
        assert.equal(c.authProvider, 'file');
        assert.equal(c.isOidcEnabled(), false);
        assert.equal(c.oidc.scopes, 'openid profile');
        assert.equal(c.oidc.groupsToken, 'id');
        assert.equal(c.oidc.groupsClaim, 'groups');
        assert.equal(c.oidc.rolePrefix, 'roadmap-planner:');
        assert.equal(c.oidc.noGroup, 'deny');
        assert.equal(c.oidc.invalidGroup, 'deny');
        assert.equal(c.oidc.multiGroup, 'deny');
        assert.equal(c.oidc.discoveryTimeoutMs, 10000);
        assert.equal(c.session.ttlMs, 43200000);
        assert.equal(c.session.cookieName, 'polaris_sid');
        assert.equal(c.trustProxyHops, null);
    });

    it('non-numeric numeric envs fall back to their defaults', () => {
        const c = createAuthConfig({ SESSION_TTL_MS: 'abc', OIDC_DISCOVERY_TIMEOUT_MS: 'xyz' });
        assert.equal(c.session.ttlMs, 43200000);
        assert.equal(c.oidc.discoveryTimeoutMs, 10000);
    });

    describe('production fail-fast (OIDC)', () => {
        it('throws on a weak SESSION_SECRET (<32 bytes)', () => {
            assert.throws(
                () => createAuthConfig(prodEnv({ SESSION_SECRET: 'short' })),
                /SESSION_SECRET must be >= 32 bytes/,
            );
        });

        it('throws on a non-https APP_BASE_URL', () => {
            assert.throws(
                () => createAuthConfig(prodEnv({ APP_BASE_URL: 'http://roadmap.example.com' })),
                /APP_BASE_URL must be an https URL/,
            );
        });

        it('throws when TRUST_PROXY_HOPS is missing', () => {
            const env = prodEnv();
            delete env.TRUST_PROXY_HOPS;
            assert.throws(() => createAuthConfig(env), /TRUST_PROXY_HOPS must be set/);
        });

        it('throws when SESSION_COOKIE_SECURE is not true', () => {
            assert.throws(
                () => createAuthConfig(prodEnv({ SESSION_COOKIE_SECURE: 'false' })),
                /SESSION_COOKIE_SECURE must be "true"/,
            );
        });

        it('throws when OIDC_CLIENT_SECRET is missing', () => {
            const env = prodEnv();
            delete env.OIDC_CLIENT_SECRET;
            assert.throws(() => createAuthConfig(env), /OIDC_CLIENT_SECRET must be set/);
        });

        it('throws on a SESSION_SECRET array whose per-element key is weak (even if raw >=32 bytes)', () => {
            // 36 raw bytes but 2 bytes/key — the raw-length check alone would miss this.
            const weakArray = '["aa","bb","cc","dd","ee","ff","gg"]';
            assert.ok(Buffer.byteLength(weakArray) >= 32, 'premise: raw string clears the 32-byte bar');
            assert.throws(
                () => createAuthConfig(prodEnv({ SESSION_SECRET: weakArray })),
                /SESSION_SECRET must be >= 32 bytes/,
            );
        });

        it('accepts a SESSION_SECRET array when every element is >=32 bytes', () => {
            const strong = JSON.stringify(['a'.repeat(32), 'b'.repeat(40)]);
            assert.doesNotThrow(() => createAuthConfig(prodEnv({ SESSION_SECRET: strong })));
        });

        it('ACCEPTS OIDC_MULTI_GROUP=highest in prod (supported product decision)', () => {
            assert.doesNotThrow(() => createAuthConfig(prodEnv({ OIDC_MULTI_GROUP: 'highest' })));
        });

        it('does NOT throw when every requirement is met', () => {
            const c = createAuthConfig(prodEnv());
            assert.equal(c.isOidcEnabled(), true);
            assert.equal(c.trustProxyHops, 1);
        });

        it('does NOT fail-fast in non-production even with a weak OIDC config', () => {
            assert.doesNotThrow(() =>
                createAuthConfig({ NODE_ENV: 'development', AUTH_PROVIDER: 'oidc', SESSION_SECRET: 'short' }),
            );
        });

        it('does NOT fail-fast under file auth even in production', () => {
            assert.doesNotThrow(() =>
                createAuthConfig({ NODE_ENV: 'production', AUTH_PROVIDER: 'file' }),
            );
        });

        it('rejects AUTH_PROVIDER=ldap', () => {
            assert.throws(
                () => createAuthConfig({ AUTH_PROVIDER: 'ldap' }),
                /ldap is no longer supported/,
            );
        });
    });

    describe('single-replica guardrail (in-memory session store)', () => {
        it('throws under enforcement when REPLICA_COUNT > 1', () => {
            assert.throws(
                () => createAuthConfig({ AUTH_PROVIDER: 'oidc', REPLICA_COUNT: '2' }),
                /REPLICA_COUNT=2 \(>1\)/,
            );
        });

        it('boots normally when REPLICA_COUNT is "1" or unset', () => {
            assert.doesNotThrow(() => createAuthConfig({ AUTH_PROVIDER: 'oidc', REPLICA_COUNT: '1' }));
            assert.doesNotThrow(() => createAuthConfig({ AUTH_PROVIDER: 'oidc' }));
        });

        it('does NOT gate file auth (dormant) even with REPLICA_COUNT > 1', () => {
            assert.doesNotThrow(() => createAuthConfig({ AUTH_PROVIDER: 'file', REPLICA_COUNT: '5' }));
        });

        it('honours the ENFORCE_SESSION override (file mode + forced enforcement + >1 → throws)', () => {
            assert.throws(
                () => createAuthConfig({ AUTH_PROVIDER: 'file', ENFORCE_SESSION: 'true', REPLICA_COUNT: '3' }),
                /REPLICA_COUNT=3 \(>1\)/,
            );
        });
    });

    describe('cookieOptions()', () => {
        it('derives __Host-polaris_sid with hardened attrs when secure', () => {
            const c = createAuthConfig(prodEnv());
            const opts = c.cookieOptions();
            assert.equal(opts.name, '__Host-polaris_sid');
            assert.equal(opts.secure, true);
            assert.equal(opts.httpOnly, true);
            assert.equal(opts.sameSite, 'lax');
            assert.equal(opts.path, '/');
            assert.equal(opts.domain, undefined);
        });

        it('uses the dev cookie name when not secure', () => {
            const named = createAuthConfig({ SESSION_COOKIE_SECURE: 'false', SESSION_COOKIE_NAME: 'myname' });
            assert.equal(named.cookieOptions().name, 'myname');
            const dflt = createAuthConfig({});
            assert.equal(dflt.cookieOptions().name, 'polaris_sid');
            assert.equal(dflt.cookieOptions().secure, false);
        });
    });

    describe('enforcementActive()', () => {
        it('follows the active provider by default', () => {
            assert.equal(createAuthConfig({ AUTH_PROVIDER: 'file' }).enforcementActive(), false);
            assert.equal(createAuthConfig({ AUTH_PROVIDER: 'oidc' }).enforcementActive(), true);
        });

        it('ENFORCE_SESSION overrides in both directions', () => {
            assert.equal(
                createAuthConfig({ AUTH_PROVIDER: 'file', ENFORCE_SESSION: 'true' }).enforcementActive(),
                true,
            );
            assert.equal(
                createAuthConfig({ AUTH_PROVIDER: 'oidc', ENFORCE_SESSION: 'false' }).enforcementActive(),
                false,
            );
        });
    });

    describe('isBreakGlassFileEnabled()', () => {
        it('false without the flag', () => {
            assert.equal(createAuthConfig({}).isBreakGlassFileEnabled(), false);
        });

        it('false when flag set but the users file is absent', () => {
            const missing = path.join(os.tmpdir(), 'polaris-nope-' + Date.now() + '.json');
            const c = createAuthConfig({ AUTH_BREAK_GLASS_FILE: 'true', BREAK_GLASS_USERS_FILE: missing });
            assert.equal(c.isBreakGlassFileEnabled(), false);
        });

        it('true when flag set and the users file exists', () => {
            const f = path.join(os.tmpdir(), 'polaris-bg-' + Date.now() + '.json');
            fs.writeFileSync(f, '[]');
            tmpFiles.push(f);
            const c = createAuthConfig({ AUTH_BREAK_GLASS_FILE: 'true', BREAK_GLASS_USERS_FILE: f });
            assert.equal(c.isBreakGlassFileEnabled(), true);
        });
    });
});
