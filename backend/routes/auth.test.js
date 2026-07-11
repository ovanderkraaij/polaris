const os = require('os');
const fs = require('fs');
const path = require('path');

// Set env BEFORE requiring anything that reads it at module load.
process.env.TRACKER_PROVIDER = 'mock';
const TMP_USERS = path.join(os.tmpdir(), `polaris-users-${process.pid}.json`);
fs.writeFileSync(
    TMP_USERS,
    JSON.stringify([{ username: 'olaf', password: 'polaris', role: 'admin', name: 'Olaf' }]),
);
process.env.USERS_FILE = TMP_USERS;

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const session = require('express-session');
const { rateLimit } = require('express-rate-limit');

const authConfig = require('../config/auth');
const { createAuthConfig } = authConfig;
const { createSessionMiddleware } = require('../lib/auth/sessionMiddleware');
const { createAuthRouter, passthrough } = require('../routes/auth');
const { createLoginRouter } = require('../routes/login');
const { createHealthRouter } = require('../routes/health');
const { hashPassword } = require('../lib/auth/providers');

const SESSION_SECRET = 'test-session-secret-0123456789abcdef';
const BASE = 'http://127.0.0.1';

function oidcConfig(extra = {}) {
    return createAuthConfig({
        NODE_ENV: 'development',
        AUTH_PROVIDER: 'oidc',
        APP_BASE_URL: BASE,
        SESSION_SECRET,
        OIDC_CLIENT_ID: 'roadmap-planner',
        OIDC_ISSUER_URL: 'https://kc.example/realms/polaris',
        OIDC_CLIENT_SECRET: 'secret',
        ...extra,
    });
}

function fileConfig(extra = {}) {
    return createAuthConfig({
        NODE_ENV: 'development',
        AUTH_PROVIDER: 'file',
        APP_BASE_URL: BASE,
        SESSION_SECRET,
        ...extra,
    });
}

function makeFake() {
    const state = {
        ready: true,
        claims: { sub: 'u1', preferred_username: 'alice', name: 'Alice Admin', groups: ['roadmap-planner:admin'] },
        exchangeError: null,
        exchangeExpiresAtMs: null, // null => 1h in the future
        refreshError: null,
        seq: 0,
    };
    return {
        _state: state,
        oidcReady: () => state.ready,
        buildAuthorizationUrl: async () => {
            state.seq += 1;
            const s = `st-${state.seq}`;
            return { url: `https://kc.example/realms/polaris/auth?state=${s}`, codeVerifier: `cv-${state.seq}`, state: s, nonce: `nc-${state.seq}` };
        },
        exchangeCallback: async () => {
            if (state.exchangeError) throw new Error(state.exchangeError);
            return {
                claims: state.claims,
                refreshToken: 'rt',
                idToken: 'idt',
                expiresAtMs: state.exchangeExpiresAtMs ?? Date.now() + 3600_000,
            };
        },
        refresh: async () => {
            if (state.refreshError) throw new Error(state.refreshError);
            return { claims: state.claims, refreshToken: 'rt2', idToken: 'idt2', expiresAtMs: Date.now() + 3600_000 };
        },
        buildEndSessionUrl: async (idToken) => `https://kc.example/realms/polaris/logout?id_token_hint=${idToken}`,
    };
}

function buildApp(config, fake, loginLimiters = {}) {
    const app = express();
    app.use(express.json());
    app.use(createSessionMiddleware(config, { store: new session.MemoryStore() }));
    app.use('/api', createHealthRouter({ config, oidcClient: fake }));
    app.use('/api', createAuthRouter({ config, oidcClient: fake, loginRateLimiter: passthrough, callbackRateLimiter: passthrough }));
    app.use('/api', createLoginRouter({ config, ...loginLimiters }));
    return app;
}

// Cookie-jar HTTP client bound to one app (shared in-memory store across calls).
function makeClient(app) {
    let cookie = '';
    function request(method, reqPath, { body, headers = {} } = {}) {
        return new Promise((resolve, reject) => {
            const server = app.listen(0, () => {
                const { port } = server.address();
                const h = { ...headers };
                if (body) h['Content-Type'] = 'application/json';
                if (cookie) h.Cookie = cookie;
                const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers: h }, async (res) => {
                    const setCookie = res.headers['set-cookie'];
                    if (setCookie) cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
                    const chunks = [];
                    for await (const c of res) chunks.push(c);
                    server.close();
                    const text = Buffer.concat(chunks).toString('utf8');
                    let parsed;
                    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
                    resolve({ status: res.statusCode, headers: res.headers, body: parsed, setCookie });
                });
                req.on('error', (e) => { server.close(); reject(e); });
                if (body) req.write(JSON.stringify(body));
                req.end();
            });
        });
    }
    return { request };
}

async function login(client) {
    const res = await client.request('GET', '/api/auth/login');
    assert.equal(res.status, 302);
    return new URL(res.headers.location).searchParams.get('state');
}

describe('auth routes — OIDC flow', () => {
    it('GET /api/auth/config reports oidc enabled, password login off (no break-glass)', async () => {
        const { request } = makeClient(buildApp(oidcConfig(), makeFake()));
        const res = await request('GET', '/api/auth/config');
        assert.deepEqual(res.body, { oidcEnabled: true, passwordLoginEnabled: false });
    });

    it('GET /api/auth/login → 302 to the authorization URL and sets a session cookie', async () => {
        const { request } = makeClient(buildApp(oidcConfig(), makeFake()));
        const res = await request('GET', '/api/auth/login');
        assert.equal(res.status, 302);
        assert.match(res.headers.location, /kc\.example\/realms\/polaris\/auth\?state=st-1/);
        assert.ok(res.setCookie, 'pending flow must set a session cookie');
    });

    it('GET /api/auth/login → 503 when discovery is not ready', async () => {
        const fake = makeFake();
        fake._state.ready = false;
        const { request } = makeClient(buildApp(oidcConfig(), fake));
        const res = await request('GET', '/api/auth/login');
        assert.equal(res.status, 503);
    });

    it('callback happy path sets identity; /api/me returns projected user only', async () => {
        const client = makeClient(buildApp(oidcConfig(), makeFake()));
        const state = await login(client);
        const cb = await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);
        assert.equal(cb.status, 302);
        assert.equal(new URL(cb.headers.location, BASE).pathname, '/');

        const me = await client.request('GET', '/api/me');
        assert.equal(me.status, 200);
        assert.deepEqual(me.body, { authenticated: true, user: { username: 'alice', role: 'admin', name: 'Alice Admin' } });
        // Auth source-of-truth must never be cached.
        assert.equal(me.headers['cache-control'], 'no-store');
        // No token / internal fields leak.
        assert.equal(me.body.user.tokenExp, undefined);
        assert.equal(me.body.user.authProvider, undefined);
        assert.equal(me.body.user.idToken, undefined);
    });

    it('/api/me silently refreshes an expired-but-refreshable session and recomputes the role', async () => {
        const fake = makeFake();
        fake._state.exchangeExpiresAtMs = Date.now() - 1000; // callback yields an already-expired access token
        fake._state.claims = { sub: 'u1', preferred_username: 'alice', name: 'Alice', groups: ['roadmap-planner:pm'] };
        const client = makeClient(buildApp(oidcConfig(), fake));
        const state = await login(client);
        await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);

        const me = await client.request('GET', '/api/me');
        assert.equal(me.status, 200);
        assert.equal(me.body.authenticated, true);
        assert.equal(me.body.user.role, 'pm'); // recomputed from the refreshed claims
    });

    it('/api/me returns {authenticated:false} when the refresh fails (unrefreshable)', async () => {
        const fake = makeFake();
        fake._state.exchangeExpiresAtMs = Date.now() - 1000;
        const client = makeClient(buildApp(oidcConfig(), fake));
        const state = await login(client);
        await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);

        fake._state.refreshError = 'invalid_grant';
        const me = await client.request('GET', '/api/me');
        assert.equal(me.status, 401);
        assert.deepEqual(me.body, { authenticated: false });
    });

    it('wrong/foreign state is rejected WITHOUT burning a legitimate pending entry', async () => {
        const client = makeClient(buildApp(oidcConfig(), makeFake()));
        const state = await login(client);

        const bogus = await client.request('GET', '/api/auth/callback?state=st-999&code=abc');
        assert.equal(bogus.status, 302);
        assert.match(bogus.headers.location, /authError=1/);

        // The real pending entry survived → the correct callback still succeeds.
        const ok = await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);
        assert.equal(ok.status, 302);
        assert.equal(new URL(ok.headers.location, BASE).pathname, '/');
    });

    it('token exchange failure (e.g. nonce mismatch) → authError=1 and pending cleared', async () => {
        const fake = makeFake();
        const client = makeClient(buildApp(oidcConfig(), fake));
        const state = await login(client);
        fake._state.exchangeError = 'nonce mismatch';
        const cb = await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);
        assert.equal(cb.status, 302);
        assert.match(cb.headers.location, /authError=1/);

        // Pending was cleared → retrying the same state now fails as unknown.
        fake._state.exchangeError = null;
        const retry = await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);
        assert.match(retry.headers.location, /authError=1/);
    });

    it('group mapping denials (absent / unrelated / invalid) → authError=denied', async () => {
        for (const groups of [undefined, ['some-other-app:admin'], ['roadmap-planner:bogus']]) {
            const fake = makeFake();
            fake._state.claims = { sub: 'u2', preferred_username: 'bob', name: 'Bob', groups };
            const client = makeClient(buildApp(oidcConfig(), fake));
            const state = await login(client);
            const cb = await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);
            assert.equal(cb.status, 302, JSON.stringify(groups));
            assert.match(cb.headers.location, /authError=denied/, JSON.stringify(groups));
            const me = await client.request('GET', '/api/me');
            assert.equal(me.status, 401);
        }
    });

    it('POST /api/logout destroys the session, is idempotent, and returns endSessionUrl', async () => {
        const client = makeClient(buildApp(oidcConfig(), makeFake()));
        const state = await login(client);
        await client.request('GET', `/api/auth/callback?state=${state}&code=abc`);

        const out = await client.request('POST', '/api/logout', { headers: { Origin: BASE } });
        assert.equal(out.status, 200);
        assert.match(out.body.endSessionUrl, /id_token_hint=idt/);

        const me = await client.request('GET', '/api/me');
        assert.equal(me.status, 401);

        // Idempotent — logging out again is still 200.
        const again = await client.request('POST', '/api/logout', { headers: { Origin: BASE } });
        assert.equal(again.status, 200);
    });

    it('POST /api/logout rejects a cross-origin request under enforcement', async () => {
        const client = makeClient(buildApp(oidcConfig(), makeFake()));
        const res = await client.request('POST', '/api/logout', { headers: { Origin: 'https://evil.example' } });
        assert.equal(res.status, 403);
    });
});

describe('auth routes — break-glass (OIDC mode)', () => {
    let dir;
    let bgFile;

    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-bg-routes-'));
        bgFile = path.join(dir, 'break-glass-users.json');
        fs.writeFileSync(
            bgFile,
            JSON.stringify([{ username: 'rescuer', passwordHash: hashPassword('rescue-pw'), role: 'admin', name: 'Rescuer' }]),
        );
    });

    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('allows a break-glass login (flag + secret), sets a session, and audit path returns a cookie', async () => {
        const config = oidcConfig({ AUTH_BREAK_GLASS_FILE: 'true', BREAK_GLASS_USERS_FILE: bgFile });
        const client = makeClient(buildApp(config, makeFake()));

        const cfgRes = await client.request('GET', '/api/auth/config');
        assert.deepEqual(cfgRes.body, { oidcEnabled: true, passwordLoginEnabled: true });

        const res = await client.request('POST', '/api/login', { body: { username: 'rescuer', password: 'rescue-pw' } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body, { success: true, user: { username: 'rescuer', role: 'admin', name: 'Rescuer' } });
        assert.ok(res.setCookie, 'break-glass login under OIDC must create a session');

        const me = await client.request('GET', '/api/me');
        assert.equal(me.status, 200);
        assert.equal(me.body.user.username, 'rescuer');
    });

    it('emits a username-tagged audit log on break-glass success AND failure', async (t) => {
        const config = oidcConfig({ AUTH_BREAK_GLASS_FILE: 'true', BREAK_GLASS_USERS_FILE: bgFile });
        const client = makeClient(buildApp(config, makeFake()));
        const warn = t.mock.method(console, 'warn');

        await client.request('POST', '/api/login', { body: { username: 'rescuer', password: 'rescue-pw' } });
        let lines = warn.mock.calls.map((c) => c.arguments.join(' '));
        assert.ok(lines.some((l) => /break-glass SUCCESS/.test(l) && /rescuer/.test(l)), 'success must be audited');

        warn.mock.resetCalls();
        await client.request('POST', '/api/login', { body: { username: 'rescuer', password: 'wrong' } });
        lines = warn.mock.calls.map((c) => c.arguments.join(' '));
        assert.ok(lines.some((l) => /break-glass FAILURE/.test(l) && /rescuer/.test(l)), 'failure must be audited');
    });

    it('rejects a wrong break-glass password', async () => {
        const config = oidcConfig({ AUTH_BREAK_GLASS_FILE: 'true', BREAK_GLASS_USERS_FILE: bgFile });
        const client = makeClient(buildApp(config, makeFake()));
        const res = await client.request('POST', '/api/login', { body: { username: 'rescuer', password: 'nope' } });
        assert.equal(res.status, 401);
    });

    it('throttles repeated break-glass attempts (username-keyed limiter is wired)', async () => {
        const tight = rateLimit({
            windowMs: 60_000,
            limit: 2,
            standardHeaders: 'draft-8',
            legacyHeaders: false,
            keyGenerator: (req) => `bg:${String((req.body && req.body.username) || '').toLowerCase()}`,
            message: { error: 'rate_limited' },
        });
        const config = oidcConfig({ AUTH_BREAK_GLASS_FILE: 'true', BREAK_GLASS_USERS_FILE: bgFile });
        const client = makeClient(buildApp(config, makeFake(), { breakGlassRateLimiter: tight }));
        const bad = { username: 'rescuer', password: 'wrong' };
        assert.equal((await client.request('POST', '/api/login', { body: bad })).status, 401);
        assert.equal((await client.request('POST', '/api/login', { body: bad })).status, 401);
        const third = await client.request('POST', '/api/login', { body: bad });
        assert.equal(third.status, 429);
    });

    it('disables password login under OIDC when break-glass is not provisioned', async () => {
        const client = makeClient(buildApp(oidcConfig(), makeFake()));
        const res = await client.request('POST', '/api/login', { body: { username: 'rescuer', password: 'rescue-pw' } });
        assert.equal(res.status, 401);
        assert.match(res.body.error, /disabled/);
    });
});

describe('auth routes — file mode behaves exactly as today (dormant)', () => {
    it('POST /api/login returns {success,user} with NO cookie', async () => {
        const client = makeClient(buildApp(fileConfig(), makeFake()));
        const res = await client.request('POST', '/api/login', { body: { username: 'olaf', password: 'polaris' } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body, { success: true, user: { username: 'olaf', role: 'admin', name: 'Olaf' } });
        assert.equal(res.setCookie, undefined, 'file mode must not set a session cookie');
    });

    it('POST /api/login with a WRONG password → 401, error body, and NO cookie', async () => {
        const client = makeClient(buildApp(fileConfig(), makeFake()));
        const res = await client.request('POST', '/api/login', { body: { username: 'olaf', password: 'nope' } });
        assert.equal(res.status, 401);
        assert.ok(res.body && res.body.error, 'expected an error body');
        assert.equal(res.setCookie, undefined, 'a failed file-mode login must not set a cookie');
    });

    it('GET /api/me is 401 and /api/auth/config reports password login on', async () => {
        const client = makeClient(buildApp(fileConfig(), makeFake()));
        const me = await client.request('GET', '/api/me');
        assert.equal(me.status, 401);
        assert.deepEqual(me.body, { authenticated: false });
        const cfg = await client.request('GET', '/api/auth/config');
        assert.deepEqual(cfg.body, { oidcEnabled: false, passwordLoginEnabled: true });
    });
});

describe('health — oidc status field', () => {
    it('is "disabled" in file mode', async () => {
        const client = makeClient(buildApp(fileConfig(), makeFake()));
        const res = await client.request('GET', '/api/');
        assert.equal(res.status, 200);
        assert.equal(res.body.oidc, 'disabled');
    });

    it('is "ready" when OIDC discovery is ready, "degraded" otherwise', async () => {
        const ready = makeFake();
        const c1 = makeClient(buildApp(oidcConfig(), ready));
        assert.equal((await c1.request('GET', '/api/')).body.oidc, 'ready');

        const notReady = makeFake();
        notReady._state.ready = false;
        const c2 = makeClient(buildApp(oidcConfig(), notReady));
        assert.equal((await c2.request('GET', '/api/')).body.oidc, 'degraded');
    });
});
