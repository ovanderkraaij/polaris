const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const session = require('express-session');
const WebSocket = require('ws');
const { createAuthConfig } = require('../config/auth');
const { createSessionMiddleware } = require('../lib/auth/sessionMiddleware');
const { createSocketRegistry } = require('../lib/auth/socketRegistry');
const { setIdentity } = require('../lib/auth/session');
const { attachCollabWebSocket, socketLifetimeMs } = require('./ws');

// Each test spins its own harness → its own server; they all attach listeners to
// the shared room singleton, so lift the listener cap for the test run.
const { getRoom } = require('./room');
const room = getRoom();
if (room.setMaxListeners) room.setMaxListeners(0);

function cfgOidc(extra = {}) {
    return createAuthConfig({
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
function cfgFile() {
    return createAuthConfig({ AUTH_PROVIDER: 'file', APP_BASE_URL: 'http://127.0.0.1', SESSION_SECRET: 'x'.repeat(32) });
}

async function startHarness(cfg) {
    const store = new session.MemoryStore();
    const sessionParser = createSessionMiddleware(cfg, { store });
    const socketRegistry = createSocketRegistry();
    const app = express();
    app.use(express.json());
    app.use(sessionParser);
    // Test-only route to mint an authenticated session.
    app.post('/_login', (req, res) => {
        req.session.regenerate((err) => {
            if (err) return res.status(500).end();
            setIdentity(req, {
                username: req.body.username || 'alice',
                role: req.body.role || 'admin',
                authProvider: 'oidc',
                tokenExp: req.body.tokenExp ?? null,
            });
            return res.json({ ok: true });
        });
    });
    const server = http.createServer(app);
    const wss = attachCollabWebSocket(server, { config: cfg, sessionParser, socketRegistry });
    await new Promise((r) => server.listen(0, r));
    const clients = new Set();
    return {
        port: server.address().port,
        wss,
        socketRegistry,
        track(ws) { clients.add(ws); return ws; },
        async close() {
            for (const ws of clients) {
                try { ws.terminate(); } catch { /* already closed */ }
            }
            await new Promise((r) => server.close(r));
        },
    };
}

function httpLogin(port, body = {}) {
    return new Promise((resolve, reject) => {
        const payload = JSON.stringify(body);
        const req = http.request(
            { hostname: '127.0.0.1', port, path: '/_login', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } },
            (res) => {
                const setCookie = res.headers['set-cookie'];
                const cookie = setCookie ? setCookie.map((c) => c.split(';')[0]).join('; ') : '';
                res.resume();
                res.on('end', () => resolve(cookie));
            },
        );
        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

function connect(h, { cookie, query = '', origin } = {}) {
    return new Promise((resolve) => {
        const headers = {};
        if (cookie) headers.Cookie = cookie;
        if (origin) headers.Origin = origin;
        const ws = new WebSocket(`ws://127.0.0.1:${h.port}/api/collab/ws${query}`, Object.keys(headers).length ? { headers } : {});
        h.track(ws);
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v); } };
        ws.on('open', () => done({ opened: true, ws }));
        ws.on('unexpected-response', (_req, res) => done({ opened: false, status: res.statusCode }));
        ws.on('error', () => done({ opened: false, status: 0 }));
    });
}

// The server sets ws._polaris and registers the socket BEFORE sending the welcome
// message, so the first client message is a deterministic sync point.
function firstMessage(ws) {
    return new Promise((res) => ws.once('message', res));
}

describe('collab WS upgrade auth', () => {
    it('file/ldap mode: upgrade is open with no cookie (exactly as today)', async () => {
        const h = await startHarness(cfgFile());
        try {
            const r = await connect(h, { query: '?username=someone' });
            assert.equal(r.opened, true);
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: an unauthenticated upgrade is rejected (401)', async () => {
        const h = await startHarness(cfgOidc());
        try {
            const r = await connect(h, {});
            assert.equal(r.opened, false);
            assert.equal(r.status, 401);
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: a cross-origin upgrade is rejected (CSWSH defense)', async () => {
        const h = await startHarness(cfgOidc());
        try {
            const cookie = await httpLogin(h.port, { username: 'alice' });
            const r = await connect(h, { cookie, origin: 'https://evil.example' });
            assert.equal(r.opened, false);
            assert.equal(r.status, 403);
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: a same-origin Origin header is accepted', async () => {
        const h = await startHarness(cfgOidc());
        try {
            const cookie = await httpLogin(h.port, { username: 'alice' });
            const r = await connect(h, { cookie, origin: 'http://127.0.0.1' });
            assert.equal(r.opened, true);
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: an authed upgrade binds identity from the session, ignoring a spoofed query username', async () => {
        const h = await startHarness(cfgOidc());
        try {
            const cookie = await httpLogin(h.port, { username: 'alice', role: 'admin' });
            const r = await connect(h, { cookie, query: '?username=eve' });
            assert.equal(r.opened, true);
            await firstMessage(r.ws);
            const serverWs = [...h.wss.clients][0];
            assert.equal(serverWs._polaris.username, 'alice', 'server-authoritative identity, not the spoofed query');
            assert.equal(serverWs._polaris.role, 'admin');
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: a session with an expired access token is rejected at upgrade', async () => {
        const h = await startHarness(cfgOidc());
        try {
            const cookie = await httpLogin(h.port, { username: 'alice', tokenExp: Date.now() - 1000 });
            const r = await connect(h, { cookie });
            assert.equal(r.opened, false);
            assert.equal(r.status, 401);
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: closeSession (logout) closes the session sockets server-side', async () => {
        const h = await startHarness(cfgOidc());
        try {
            const cookie = await httpLogin(h.port, { username: 'alice' });
            const r = await connect(h, { cookie });
            assert.equal(r.opened, true);
            await firstMessage(r.ws);
            const sid = [...h.wss.clients][0]._polaris.sid;
            const closed = new Promise((res) => r.ws.on('close', (code) => res(code)));
            h.socketRegistry.closeSession(sid);
            assert.equal(await closed, 4001);
        } finally {
            await h.close();
        }
    });

    it('OIDC mode: the socket is closed when the absolute TTL elapses', async () => {
        const h = await startHarness(cfgOidc({ SESSION_TTL_MS: '500' }));
        try {
            const cookie = await httpLogin(h.port, { username: 'alice' });
            const r = await connect(h, { cookie });
            assert.equal(r.opened, true);
            const code = await new Promise((res) => r.ws.on('close', (c) => res(c)));
            assert.equal(code, 4002);
        } finally {
            await h.close();
        }
    });
});

describe('socketLifetimeMs (TTL cap guard)', () => {
    it('returns null (no cap) when ttlMs is falsy — consistent with requireSession', () => {
        assert.equal(socketLifetimeMs(Date.now(), 0), null);
        assert.equal(socketLifetimeMs(Date.now(), undefined), null);
    });

    it('caps at loginAt + ttlMs (anchored, never sliding)', () => {
        const now = 10_000;
        assert.equal(socketLifetimeMs(now, 500, now), 500);
        assert.ok(socketLifetimeMs(now - 1000, 500, now) <= 0, 'already-elapsed cap is non-positive');
    });
});
