const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    regenerateSession,
    destroySession,
    setIdentity,
    getIdentity,
    getServerTokens,
    isSessionValid,
    refreshIdentity,
} = require('./session');

// Minimal express-session-like stub.
function makeReq(opts = {}) {
    const session = {
        regenerate(cb) {
            if (opts.regenerateErr) return cb(opts.regenerateErr);
            session.identity = undefined;
            session.tokens = undefined;
            return cb(null);
        },
        destroy(cb) {
            if (opts.destroyErr) return cb(opts.destroyErr);
            return cb(null);
        },
    };
    return { session };
}

describe('session helpers', () => {
    it('setIdentity stores the canonical identity; getIdentity returns it', () => {
        const req = makeReq();
        setIdentity(req, {
            username: 'alice',
            role: 'admin',
            name: 'Alice',
            authProvider: 'oidc',
            tokenExp: 1000,
        });
        const id = getIdentity(req);
        assert.equal(id.username, 'alice');
        assert.equal(id.role, 'admin');
        assert.equal(id.name, 'Alice');
        assert.equal(id.authProvider, 'oidc');
        assert.equal(id.tokenExp, 1000);
        assert.ok(typeof id.loginAt === 'number');
    });

    it('getIdentity NEVER exposes refresh/id tokens; getServerTokens does', () => {
        const req = makeReq();
        setIdentity(req, {
            username: 'bob',
            role: 'pm',
            refreshToken: 'r-secret',
            idToken: 'id-secret',
        });
        const id = getIdentity(req);
        assert.equal(id.refreshToken, undefined);
        assert.equal(id.idToken, undefined);
        const tokens = getServerTokens(req);
        assert.equal(tokens.refreshToken, 'r-secret');
        assert.equal(tokens.idToken, 'id-secret');
    });

    it('getIdentity returns null when unauthenticated', () => {
        assert.equal(getIdentity(makeReq()), null);
        assert.equal(getIdentity({}), null);
        assert.equal(getIdentity(null), null);
    });

    it('regenerateSession resolves and clears prior identity', async () => {
        const req = makeReq();
        setIdentity(req, { username: 'a', role: 'admin' });
        await regenerateSession(req);
        assert.equal(getIdentity(req), null);
    });

    it('regenerateSession rejects on store error (no half-authed session)', async () => {
        const req = makeReq({ regenerateErr: new Error('store down') });
        await assert.rejects(() => regenerateSession(req), /store down/);
    });

    it('destroySession resolves, and rejects on error', async () => {
        await assert.doesNotReject(() => destroySession(makeReq()));
        await assert.rejects(
            () => destroySession(makeReq({ destroyErr: new Error('boom') })),
            /boom/,
        );
    });

    describe('isSessionValid', () => {
        it('false without identity', () => {
            assert.equal(isSessionValid(makeReq(), Date.now()), false);
        });

        it('true when token not expired (tokenExp is epoch ms)', () => {
            const req = makeReq();
            const now = 10_000;
            setIdentity(req, { username: 'a', role: 'admin', tokenExp: now + 1000 });
            assert.equal(isSessionValid(req, now), true);
        });

        it('false once now >= tokenExp', () => {
            const req = makeReq();
            const now = 10_000;
            setIdentity(req, { username: 'a', role: 'admin', tokenExp: now });
            assert.equal(isSessionValid(req, now), false);
            assert.equal(isSessionValid(req, now + 1), false);
        });

        it('null tokenExp skips the token-exp check', () => {
            const req = makeReq();
            setIdentity(req, { username: 'a', role: 'admin', tokenExp: null });
            assert.equal(isSessionValid(req, Date.now()), true);
        });

        it('absolute TTL (3rd arg) invalidates past loginAt + ttl', () => {
            const req = makeReq();
            setIdentity(req, { username: 'a', role: 'admin' });
            const loginAt = req.session.identity.loginAt;
            const ttl = 1000;
            assert.equal(isSessionValid(req, loginAt + 500, ttl), true);
            assert.equal(isSessionValid(req, loginAt + 1500, ttl), false);
        });
    });

    describe('refreshIdentity', () => {
        it('updates role + tokens but PRESERVES loginAt (absolute-TTL anchor)', () => {
            const req = makeReq();
            setIdentity(req, {
                username: 'a',
                role: 'admin',
                name: 'A',
                authProvider: 'oidc',
                tokenExp: 1000,
                refreshToken: 'rt',
                idToken: 'idt',
            });
            const loginAt = req.session.identity.loginAt;

            refreshIdentity(req, { role: 'pm', tokenExp: 5000, refreshToken: 'rt2', idToken: 'idt2' });

            const id = getIdentity(req);
            assert.equal(id.role, 'pm');
            assert.equal(id.tokenExp, 5000);
            assert.equal(id.username, 'a');
            assert.equal(id.name, 'A');
            assert.equal(id.authProvider, 'oidc');
            assert.equal(id.loginAt, loginAt, 'loginAt must not slide on refresh');
            const tokens = getServerTokens(req);
            assert.equal(tokens.refreshToken, 'rt2');
            assert.equal(tokens.idToken, 'idt2');
        });

        it('keeps previous tokens when a rotated value is omitted', () => {
            const req = makeReq();
            setIdentity(req, { username: 'a', role: 'admin', tokenExp: 1000, refreshToken: 'rt', idToken: 'idt' });
            refreshIdentity(req, { role: 'pm', tokenExp: 2000 });
            const tokens = getServerTokens(req);
            assert.equal(tokens.refreshToken, 'rt');
            assert.equal(tokens.idToken, 'idt');
        });

        it('a session past loginAt+ttl stays invalid even after a fresh token exp', () => {
            const req = makeReq();
            setIdentity(req, { username: 'a', role: 'admin', authProvider: 'oidc', tokenExp: 1000 });
            const loginAt = req.session.identity.loginAt;
            refreshIdentity(req, { role: 'admin', tokenExp: loginAt + 10 * 60 * 1000 });
            const ttl = 1000;
            // Fresh access-token exp, but absolute cap (loginAt+ttl) already passed.
            assert.equal(isSessionValid(req, loginAt + 2000, ttl), false);
        });

        it('returns null when no identity is present', () => {
            assert.equal(refreshIdentity(makeReq(), { role: 'pm' }), null);
        });
    });
});
