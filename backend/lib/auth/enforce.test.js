const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const config = require('../../config/auth');
const { setIdentity } = require('./session');
const { requireSession, requireRole, originCheck, sameOrigin } = require('./enforce');
const { createRefreshCoordinator } = require('./refreshCoordinator');

const { createAuthConfig } = config;

function oidcCfg(extra = {}) {
    return createAuthConfig({
        NODE_ENV: 'development',
        AUTH_PROVIDER: 'oidc',
        APP_BASE_URL: 'http://127.0.0.1',
        SESSION_SECRET: 'x'.repeat(32),
        SESSION_TTL_MS: '3600000',
        OIDC_ISSUER_URL: 'https://kc.example/realms/polaris',
        OIDC_CLIENT_ID: 'roadmap-planner',
        OIDC_CLIENT_SECRET: 's',
        ...extra,
    });
}
const fileCfg = createAuthConfig({ AUTH_PROVIDER: 'file', APP_BASE_URL: 'http://127.0.0.1' });

// express-session-like req stub with a store-backed destroy.
function mkReq({ sessionID = 'sid1' } = {}) {
    const session = {
        destroy(cb) {
            session.identity = undefined;
            session.tokens = undefined;
            cb(null);
        },
    };
    return { session, sessionID };
}
function mkRes() {
    const res = { statusCode: 200, body: undefined };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    return res;
}
async function run(mw, req) {
    const res = mkRes();
    let nexted = false;
    await mw(req, res, () => { nexted = true; });
    return { res, nexted };
}

const okRefresh = {
    refresh: async () => ({ claims: { groups: ['roadmap-planner:pm'] }, refreshToken: 'rt2', idToken: 'idt2', expiresAtMs: Date.now() + 3600_000 }),
};
const failRefresh = { refresh: async () => { throw new Error('revoked'); } };
const unmappedRefresh = {
    refresh: async () => ({ claims: { groups: [] }, refreshToken: 'rt2', idToken: null, expiresAtMs: Date.now() + 3600_000 }),
};

describe('enforce.requireSession', () => {
    it('is a pure passthrough when enforcement is inactive (file/ldap)', async () => {
        const { res, nexted } = await run(requireSession(fileCfg, null), mkReq());
        assert.equal(nexted, true);
        assert.equal(res.statusCode, 200);
    });

    it('401s when there is no identity', async () => {
        const { res, nexted } = await run(requireSession(oidcCfg(), null), mkReq());
        assert.equal(nexted, false);
        assert.equal(res.statusCode, 401);
        assert.equal(res.body.error, 'unauthenticated');
    });

    it('passes a valid session and attaches req.identity', async () => {
        const req = mkReq();
        setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: null });
        const { res, nexted } = await run(requireSession(oidcCfg(), null), req);
        assert.equal(nexted, true);
        assert.equal(res.statusCode, 200);
        assert.equal(req.identity.role, 'admin');
    });

    it('destroys + 401s past the absolute TTL (and closes the sid sockets)', async () => {
        const req = mkReq();
        setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: null });
        req.session.identity.loginAt = Date.now() - 3600_001; // just past 1h ttl
        const closed = [];
        const registry = { closeSession: (sid) => closed.push(sid) };
        const { res, nexted } = await run(requireSession(oidcCfg(), null, registry), req);
        assert.equal(nexted, false);
        assert.equal(res.statusCode, 401);
        assert.equal(res.body.error, 'session_expired');
        assert.deepEqual(closed, ['sid1']);
        assert.equal(req.session.identity, undefined);
    });

    it('destroys + 401s a non-OIDC identity with an expired token (no refresh)', async () => {
        const req = mkReq();
        setIdentity(req, { username: 'a', role: 'admin', authProvider: 'file', tokenExp: Date.now() - 1000 });
        const { res } = await run(requireSession(oidcCfg(), okRefresh), req);
        assert.equal(res.statusCode, 401);
        assert.equal(res.body.error, 'session_expired');
    });

    it('silently refreshes an expired access token and RECOMPUTES the role', async () => {
        const req = mkReq();
        setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: Date.now() - 1000, refreshToken: 'rt' });
        const loginAt = req.session.identity.loginAt;
        const { res, nexted } = await run(requireSession(oidcCfg(), okRefresh), req);
        assert.equal(nexted, true);
        assert.equal(res.statusCode, 200);
        assert.equal(req.identity.role, 'pm', 'role recomputed from refreshed claims');
        assert.equal(req.session.identity.loginAt, loginAt, 'loginAt preserved across refresh');
        assert.equal(req.session.tokens.refreshToken, 'rt2', 'refresh token rotated');
    });

    it('destroys + 401s when the refresh fails (revoked)', async () => {
        const req = mkReq();
        setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: Date.now() - 1000, refreshToken: 'rt' });
        const { res } = await run(requireSession(oidcCfg(), failRefresh), req);
        assert.equal(res.statusCode, 401);
        assert.equal(res.body.error, 'refresh_failed');
        assert.equal(req.session.identity, undefined);
    });

    it('destroys + 401s when the refreshed claims no longer map to a role', async () => {
        const req = mkReq();
        setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: Date.now() - 1000, refreshToken: 'rt' });
        const { res } = await run(requireSession(oidcCfg(), unmappedRefresh), req);
        assert.equal(res.statusCode, 401);
        assert.equal(res.body.error, 'role_unmapped');
        assert.equal(req.session.identity, undefined);
    });

    it('de-duplicates concurrent refreshes for the same session (one refresh, no destroy)', async () => {
        let calls = 0;
        const oidc = {
            refresh: async () => {
                calls += 1;
                return { claims: { groups: ['roadmap-planner:pm'] }, refreshToken: 'rt2', idToken: 'idt2', expiresAtMs: Date.now() + 3600_000 };
            },
        };
        const coordinator = createRefreshCoordinator();
        const closed = [];
        const registry = { closeSession: (sid) => closed.push(sid) };
        const mw = requireSession(oidcCfg(), oidc, registry, coordinator);

        const mkExpired = () => {
            const req = mkReq({ sessionID: 'shared-sid' });
            setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: Date.now() - 1000, refreshToken: 'rt' });
            return req;
        };
        const req1 = mkExpired();
        const req2 = mkExpired();

        const [r1, r2] = await Promise.all([run(mw, req1), run(mw, req2)]);
        assert.equal(calls, 1, 'concurrent same-sid requests must share ONE refresh call');
        assert.equal(r1.nexted, true);
        assert.equal(r2.nexted, true);
        assert.equal(req1.identity.role, 'pm');
        assert.equal(req2.identity.role, 'pm');
        assert.deepEqual(closed, [], 'a successful shared refresh must not destroy the session');
    });
});

describe('enforce.requireRole', () => {
    it('passes through when enforcement is inactive (dormant)', async () => {
        const { nexted } = await run(requireRole(fileCfg, ['admin']), {});
        assert.equal(nexted, true);
    });

    it('fails CLOSED under enforcement with no identity (401)', async () => {
        const { res, nexted } = await run(requireRole(oidcCfg(), ['admin']), { session: {} });
        assert.equal(nexted, false);
        assert.equal(res.statusCode, 401);
    });

    it('403s a wrong role and passes an allowed role', async () => {
        const wrong = await run(requireRole(oidcCfg(), ['admin', 'pm']), { identity: { role: 'other' } });
        assert.equal(wrong.res.statusCode, 403);
        const ok = await run(requireRole(oidcCfg(), ['admin', 'pm']), { identity: { role: 'pm' } });
        assert.equal(ok.nexted, true);
    });
});

describe('enforce.originCheck', () => {
    function mkOriginReq({ method = 'POST', path = '/roadmap', headers = {} } = {}) {
        const h = {};
        for (const k of Object.keys(headers)) h[k.toLowerCase()] = headers[k];
        return { method, path, headers: h, protocol: 'http', get(n) { return h[String(n).toLowerCase()]; } };
    }

    it('passes through when enforcement is inactive', async () => {
        const { nexted } = await run(originCheck(fileCfg), mkOriginReq({ headers: { origin: 'https://evil.example' } }));
        assert.equal(nexted, true);
    });

    it('ignores safe methods (GET)', async () => {
        const { nexted } = await run(originCheck(oidcCfg()), mkOriginReq({ method: 'GET' }));
        assert.equal(nexted, true);
    });

    it('allowlists the OIDC redirect endpoints', async () => {
        const { nexted } = await run(originCheck(oidcCfg()), mkOriginReq({ method: 'POST', path: '/auth/callback' }));
        assert.equal(nexted, true);
    });

    it('403s a cross-origin write', async () => {
        const { res } = await run(originCheck(oidcCfg()), mkOriginReq({ headers: { origin: 'https://evil.example', 'content-type': 'application/json', 'content-length': '2' } }));
        assert.equal(res.statusCode, 403);
        assert.equal(res.body.error, 'bad_origin');
    });

    it('403s a write with neither Origin nor Referer', async () => {
        const { res } = await run(originCheck(oidcCfg()), mkOriginReq({ headers: {} }));
        assert.equal(res.statusCode, 403);
    });

    it('accepts a same-origin JSON write via Origin', async () => {
        const { nexted } = await run(originCheck(oidcCfg()), mkOriginReq({ headers: { origin: 'http://127.0.0.1', 'content-type': 'application/json', 'content-length': '2' } }));
        assert.equal(nexted, true);
    });

    it('falls back to Referer when Origin is absent', async () => {
        const { nexted } = await run(originCheck(oidcCfg()), mkOriginReq({ headers: { referer: 'http://127.0.0.1/board', 'content-type': 'application/json', 'content-length': '2' } }));
        assert.equal(nexted, true);
    });

    it('415s a same-origin write with a non-JSON body', async () => {
        const { res } = await run(originCheck(oidcCfg()), mkOriginReq({ headers: { origin: 'http://127.0.0.1', 'content-type': 'text/plain', 'content-length': '5' } }));
        assert.equal(res.statusCode, 415);
    });

    it('allows a same-origin bodyless DELETE (no media-type gate)', async () => {
        const { nexted } = await run(originCheck(oidcCfg()), mkOriginReq({ method: 'DELETE', path: '/filters/personal/x', headers: { origin: 'http://127.0.0.1' } }));
        assert.equal(nexted, true);
    });
});

describe('enforce.sameOrigin', () => {
    const cfg = oidcCfg();
    it('matches host+protocol against APP_BASE_URL', () => {
        assert.equal(sameOrigin('http://127.0.0.1', cfg, {}), true);
        assert.equal(sameOrigin('https://127.0.0.1', cfg, {}), false); // protocol differs
        assert.equal(sameOrigin('http://evil.example', cfg, {}), false);
        assert.equal(sameOrigin('', cfg, {}), false);
        assert.equal(sameOrigin('not a url', cfg, {}), false);
    });
});
