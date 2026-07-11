const http = require('http');
const app = require('./app');
const config = require('./config/auth');
const oidcClient = require('./lib/auth/oidcClient');
const { attachCollabWebSocket } = require('./collab/ws');
const { getRoom } = require('./collab/room');

const PORT = process.env.PORT || 3000;

const server = http.createServer(app);
// WS-upgrade auth uses the SAME session parser + store + registry as the HTTP
// app (via app.locals); dormant/open in file/ldap mode.
attachCollabWebSocket(server, {
    config,
    sessionParser: app.locals.sessionParser,
    socketRegistry: app.locals.socketRegistry,
});

// Warm up OIDC discovery (non-blocking) only when OIDC is the active provider.
// Kept out of app.js so requiring the app (e.g. in tests) has no network side
// effect; discovery also retries on demand at the first login.
if (config.isOidcEnabled()) {
    oidcClient.startInit().catch((err) => {
        console.warn('[oidc] initial discovery failed (will retry on demand):', err.message);
    });
}

getRoom();

// Persist the collab snapshot on shutdown. Kubernetes terminates pods with
// SIGTERM (Ctrl-C / local runs send SIGINT), so both must be handled or the
// snapshot is skipped on every rolling restart.
function shutdown(signal) {
    console.log(`[collab] Received ${signal}, persisting snapshot before exit`);
    try {
        getRoom().persistSnapshot();
    } catch (err) {
        console.error('[collab] Shutdown snapshot failed', err);
    }
    process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, () => {
    console.log(`✅ Backend running at http://localhost:${PORT}`);
    console.log(`✅ Collab WebSocket at ws://localhost:${PORT}/api/collab/ws`);
});
