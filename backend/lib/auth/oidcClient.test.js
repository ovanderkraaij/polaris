// Must set OIDC env BEFORE requiring config/oidcClient (frozen at load).
process.env.AUTH_PROVIDER = 'oidc';
process.env.APP_BASE_URL = 'https://roadmap.example.com';
process.env.OIDC_ISSUER_URL = 'https://kc.example/realms/polaris';
process.env.OIDC_CLIENT_ID = 'roadmap-planner';
process.env.OIDC_CLIENT_SECRET = 'client-secret';
process.env.OIDC_DISCOVERY_TIMEOUT_MS = '80';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const oidcClient = require('./oidcClient');

function makeTokens(claimsValue, expiresIn = 3600) {
    return {
        claims: () => claimsValue,
        expiresIn: () => expiresIn,
        refresh_token: 'rt',
        id_token: 'idt',
    };
}

function fakeModule(overrides = {}) {
    return {
        discovery: overrides.discovery || (async () => ({ __fakeConfig: true })),
        randomPKCECodeVerifier: () => 'the-verifier',
        calculatePKCECodeChallenge: async (v) => `challenge(${v})`,
        randomState: () => 'the-state',
        randomNonce: () => 'the-nonce',
        buildAuthorizationUrl: (cfg, params) =>
            new URL(`https://kc.example/realms/polaris/auth?state=${params.state}&scope=${encodeURIComponent(params.scope)}`),
        authorizationCodeGrant:
            overrides.authorizationCodeGrant ||
            (async () => makeTokens({ sub: 'u1', preferred_username: 'alice', groups: ['roadmap-planner:admin'] })),
        refreshTokenGrant:
            overrides.refreshTokenGrant ||
            (async () => makeTokens({ sub: 'u1', preferred_username: 'alice', groups: ['roadmap-planner:pm'] })),
        buildEndSessionUrl: (cfg, params) =>
            new URL(`https://kc.example/realms/polaris/logout?id_token_hint=${params.id_token_hint || ''}`),
    };
}

describe('oidcClient — real openid-client v6 API shape (no network)', () => {
    it('exposes the v6 functions the wrapper depends on', async () => {
        const oc = await import('openid-client');
        for (const fn of [
            'discovery',
            'randomPKCECodeVerifier',
            'calculatePKCECodeChallenge',
            'randomState',
            'randomNonce',
            'buildAuthorizationUrl',
            'authorizationCodeGrant',
            'refreshTokenGrant',
            'buildEndSessionUrl',
        ]) {
            assert.equal(typeof oc[fn], 'function', `openid-client.${fn} should be a function`);
        }
    });
});

describe('oidcClient — wrapper logic (fake ESM module)', () => {
    afterEach(() => oidcClient.__resetForTests());

    it('buildAuthorizationUrl returns url + PKCE verifier + state + nonce', async () => {
        oidcClient.__setModuleForTests(fakeModule());
        const out = await oidcClient.buildAuthorizationUrl();
        assert.equal(out.codeVerifier, 'the-verifier');
        assert.equal(out.state, 'the-state');
        assert.equal(out.nonce, 'the-nonce');
        assert.match(out.url, /state=the-state/);
        assert.equal(oidcClient.oidcReady(), true);
    });

    it('exchangeCallback returns claims/tokens and computes expiresAtMs from expiresIn', async () => {
        oidcClient.__setModuleForTests(fakeModule());
        const before = Date.now();
        const out = await oidcClient.exchangeCallback('https://roadmap.example.com/api/auth/callback?code=x&state=the-state', {
            codeVerifier: 'v',
            expectedState: 'the-state',
            expectedNonce: 'the-nonce',
        });
        assert.equal(out.claims.preferred_username, 'alice');
        assert.deepEqual(out.claims.groups, ['roadmap-planner:admin']);
        assert.equal(out.refreshToken, 'rt');
        assert.equal(out.idToken, 'idt');
        assert.ok(out.expiresAtMs >= before + 3600 * 1000 - 50);
        assert.ok(out.expiresAtMs <= Date.now() + 3600 * 1000 + 50);
    });

    it('exchangeCallback FAILS CLOSED when no validated ID token (claims() undefined)', async () => {
        oidcClient.__setModuleForTests(
            fakeModule({ authorizationCodeGrant: async () => makeTokens(undefined) }),
        );
        await assert.rejects(
            () =>
                oidcClient.exchangeCallback('https://roadmap.example.com/api/auth/callback?code=x', {
                    codeVerifier: 'v',
                    expectedState: 's',
                    expectedNonce: 'n',
                }),
            /no validated ID token/,
        );
    });

    it('discovery is bounded by OIDC_DISCOVERY_TIMEOUT_MS', async () => {
        oidcClient.__setModuleForTests(fakeModule({ discovery: () => new Promise(() => {}) }));
        await assert.rejects(() => oidcClient.buildAuthorizationUrl(), /timed out after 80ms/);
        assert.equal(oidcClient.oidcReady(), false);
    });

    it('a discovery failure is cached with backoff (fail-closed on immediate retry)', async () => {
        oidcClient.__setModuleForTests(
            fakeModule({ discovery: async () => { throw new Error('discovery boom'); } }),
        );
        await assert.rejects(() => oidcClient.buildAuthorizationUrl(), /discovery boom/);
        await assert.rejects(() => oidcClient.buildAuthorizationUrl(), /backoff/);
        assert.equal(oidcClient.oidcReady(), false);
    });

    it('refresh recomputes fresh claims/tokens', async () => {
        oidcClient.__setModuleForTests(fakeModule());
        const out = await oidcClient.refresh('old-rt');
        assert.deepEqual(out.claims.groups, ['roadmap-planner:pm']);
        assert.equal(out.refreshToken, 'rt');
    });

    it('refresh() is bounded by the timeout — a hung refresh rejects (treated as failure upstream)', async () => {
        oidcClient.__setModuleForTests(fakeModule({ refreshTokenGrant: () => new Promise(() => {}) }));
        await assert.rejects(() => oidcClient.refresh('old-rt'), /OIDC token refresh timed out/);
    });

    it('buildEndSessionUrl includes the id_token_hint', async () => {
        oidcClient.__setModuleForTests(fakeModule());
        const url = await oidcClient.buildEndSessionUrl('idt-123');
        assert.match(url, /id_token_hint=idt-123/);
    });
});
