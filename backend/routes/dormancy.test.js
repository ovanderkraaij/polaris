// file/ldap mode: enforcement is dormant and the app must behave EXACTLY as
// today — open data routes, no session required, no cookie. Set the provider
// BEFORE requiring the REAL app (separate process from the OIDC tests).
process.env.TRACKER_PROVIDER = 'mock';
process.env.AUTH_PROVIDER = 'file';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const app = require('../app');
const DATA_ROUTES = require('./dataRouteInventory');

function request(method, reqPath) {
    return new Promise((resolve, reject) => {
        const server = app.listen(0, () => {
            const { port } = server.address();
            const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method }, async (res) => {
                const setCookie = res.headers['set-cookie'];
                for await (const _c of res) { void _c; }
                server.close();
                resolve({ status: res.statusCode, setCookie });
            });
            req.on('error', (e) => { server.close(); reject(e); });
            req.end();
        });
    });
}

describe('dormancy (file/ldap mode) — data routes open, no session/cookie', () => {
    // Probe every inventoried router with a safe GET (no body → no write side
    // effect even on the write-only routers). None may be blocked by auth.
    for (const r of DATA_ROUTES) {
        it(`GET ${r.path} (${r.router}) is reachable without a session (not 401/403)`, async () => {
            const res = await request('GET', r.path);
            assert.notEqual(res.status, 401, `${r.router} must not require a session in file mode`);
            assert.notEqual(res.status, 403, `${r.router} must not be Origin-blocked in file mode`);
        });
    }

    it('a data read sets NO cookie (dormant session middleware)', async () => {
        const res = await request('GET', '/api/scenario-names');
        assert.equal(res.setCookie, undefined);
    });

    it('public health stays reachable', async () => {
        const res = await request('GET', '/api/');
        assert.equal(res.status, 200);
    });
});
