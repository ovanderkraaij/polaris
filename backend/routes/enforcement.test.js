const os = require('os');
const fs = require('fs');
const path = require('path');

// Configure OIDC + break-glass BEFORE requiring the REAL app, so the enforcement
// split is tested against app.js itself (the control that keeps it from rotting),
// not a hand-rolled harness. Fully offline: mock tracker, no discovery (that's
// index.js), sessions minted via the break-glass password path.
const BG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-k3-bg-'));
const BG_FILE = path.join(BG_DIR, 'break-glass-users.json');

process.env.TRACKER_PROVIDER = 'mock';
process.env.AUTH_PROVIDER = 'oidc';
process.env.APP_BASE_URL = 'http://127.0.0.1';
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef';
process.env.AUTH_BREAK_GLASS_FILE = 'true';
process.env.BREAK_GLASS_USERS_FILE = BG_FILE;

const { hashPassword } = require('../lib/auth/providers');
fs.writeFileSync(
    BG_FILE,
    JSON.stringify([
        { username: 'k3pm', passwordHash: hashPassword('pw-pm'), role: 'pm', name: 'K3 PM' },
        { username: 'k3viewer', passwordHash: hashPassword('pw-view'), role: 'other', name: 'K3 Viewer' },
    ]),
);

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const app = require('../app');
const DATA_ROUTES = require('./dataRouteInventory');

const ORIGIN = 'http://127.0.0.1';
const CREATED_FILTER_FILE = path.join(process.cwd(), 'data', 'json', 'filters', 'filters.user.k3pm.json');

function makeClient() {
    let cookie = '';
    function request(method, reqPath, { body, headers = {}, json = true } = {}) {
        return new Promise((resolve, reject) => {
            const server = app.listen(0, () => {
                const { port } = server.address();
                const h = { ...headers };
                if (body !== undefined && json) h['Content-Type'] = h['Content-Type'] || 'application/json';
                if (cookie) h.Cookie = cookie;
                const payload = body === undefined ? null : json ? JSON.stringify(body) : body;
                if (payload != null) h['Content-Length'] = Buffer.byteLength(payload);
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
                if (payload != null) req.write(payload);
                req.end();
            });
        });
    }
    return { request };
}

async function login(client, username, password) {
    const res = await client.request('POST', '/api/login', { headers: { Origin: ORIGIN }, body: { username, password } });
    assert.equal(res.status, 200, `login ${username} should succeed`);
    assert.ok(res.setCookie, 'login should set a session cookie');
    return res;
}

after(() => {
    fs.rmSync(BG_DIR, { recursive: true, force: true });
    fs.rmSync(CREATED_FILTER_FILE, { force: true });
});

describe('enforcement (OIDC mode) — public surface stays reachable', () => {
    it('GET /api/ health is public', async () => {
        const res = await makeClient().request('GET', '/api/');
        assert.equal(res.status, 200);
        assert.equal(res.body.oidc, 'degraded'); // enabled but discovery not warmed in-process
    });

    it('GET /api/auth/config is public', async () => {
        const res = await makeClient().request('GET', '/api/auth/config');
        assert.equal(res.status, 200);
        assert.deepEqual(res.body, { oidcEnabled: true, passwordLoginEnabled: true });
    });
});

describe('enforcement (OIDC mode) — route inventory: every data route is gated', () => {
    // The anti-rot control: a mis-mounted / newly-ungated data router trips this.
    for (const r of DATA_ROUTES) {
        it(`${r.method} ${r.path} (${r.router}) → 401 unauthenticated`, async () => {
            const opts = { headers: { Origin: ORIGIN } };
            if (r.method !== 'GET') opts.body = r.body || {};
            const res = await makeClient().request(r.method, r.path, opts);
            // Writes are blocked by requireSession BEFORE the handler runs (no side effect).
            assert.equal(res.status, 401, `${r.router} must require a session`);
        });
    }
});

describe('enforcement (OIDC mode) — data routes require a session', () => {
    it('unauthenticated data READ → 401', async () => {
        const res = await makeClient().request('GET', '/api/tracker/capabilities');
        assert.equal(res.status, 401);
    });

    it('unauthenticated /api/json static → 401', async () => {
        const res = await makeClient().request('GET', '/api/json/scenario-names.json');
        assert.equal(res.status, 401);
    });

    it('unauthenticated WRITE (same-origin) → 401', async () => {
        const res = await makeClient().request('POST', '/api/tracker/epics', { headers: { Origin: ORIGIN }, body: {} });
        assert.equal(res.status, 401);
    });

    it('spoofed x-roadmap-role WITHOUT a session → 401 (header ignored)', async () => {
        const res = await makeClient().request('POST', '/api/tracker/epics', {
            headers: { Origin: ORIGIN, 'x-roadmap-role': 'admin' },
            body: { title: 'x', description: 'y' },
        });
        assert.equal(res.status, 401);
    });

    it('authenticated data READ → 200; /api/json → 200', async () => {
        const client = makeClient();
        await login(client, 'k3pm', 'pw-pm');
        const caps = await client.request('GET', '/api/tracker/capabilities');
        assert.equal(caps.status, 200);
        assert.equal(caps.body.provider, 'mock');
        const json = await client.request('GET', '/api/json/scenario-names.json');
        assert.equal(json.status, 200);
    });
});

describe('enforcement (OIDC mode) — CSRF/Origin on writes', () => {
    it('Origin-mismatch write → 403 (even with a valid session)', async () => {
        const client = makeClient();
        await login(client, 'k3pm', 'pw-pm');
        const res = await client.request('POST', '/api/tracker/epics', {
            headers: { Origin: 'https://evil.example' },
            body: { title: 'x', description: 'y' },
        });
        assert.equal(res.status, 403);
    });

    it('non-JSON content-type write → 415', async () => {
        const client = makeClient();
        await login(client, 'k3pm', 'pw-pm');
        const res = await client.request('POST', '/api/tracker/epics', {
            headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' },
            body: 'title=x',
            json: false,
        });
        assert.equal(res.status, 415);
    });
});

describe('enforcement (OIDC mode) — role gating (epic create)', () => {
    it('a pm session passes requireRole (reaches body validation, no epic created)', async () => {
        const client = makeClient();
        await login(client, 'k3pm', 'pw-pm');
        const res = await client.request('POST', '/api/tracker/epics', { headers: { Origin: ORIGIN }, body: {} });
        assert.equal(res.status, 400); // MISSING_TITLE — past requireRole
        assert.equal(res.body.error, 'MISSING_TITLE');
    });

    it('a non-privileged (other) session is 403 by requireRole', async () => {
        const client = makeClient();
        await login(client, 'k3viewer', 'pw-view');
        const res = await client.request('POST', '/api/tracker/epics', { headers: { Origin: ORIGIN }, body: { title: 'x', description: 'y' } });
        assert.equal(res.status, 403);
    });
});

describe('enforcement (OIDC mode) — session identity wins over spoofed x-user', () => {
    it('POST /api/filters uses the SESSION username, ignoring x-user', async () => {
        const client = makeClient();
        await login(client, 'k3pm', 'pw-pm');
        const res = await client.request('POST', '/api/filters', {
            headers: { Origin: ORIGIN, 'x-user': 'eve' },
            body: { name: 'k3test', scope: 'personal', filters: {} },
        });
        assert.equal(res.status, 200);
        assert.equal(res.body.list[0].owner, 'k3pm', 'owner must be the session user, not the x-user header');
    });
});
