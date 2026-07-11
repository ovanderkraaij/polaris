const { WebSocketServer } = require('ws');
const { randomUUID } = require('crypto');
const { getRoom } = require('./room');
const { getIdentity, isSessionValid } = require('../lib/auth/session');
const { sameOrigin } = require('../lib/auth/enforce');

const WS_PATH = '/api/collab/ws';

function rejectUpgrade(socket, statusLine) {
    socket.write(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
}

// Remaining socket lifetime in ms, or null when there is no absolute cap.
// CONTRACT: a falsy ttlMs (0/undefined) => no cap, consistent with
// requireSession (which treats a falsy ttlMs as "no absolute cap"). Otherwise
// the cap is anchored at loginAt so it never slides on refresh.
function socketLifetimeMs(loginAt, ttlMs, now = Date.now()) {
    if (!ttlMs) return null;
    return loginAt + ttlMs - now;
}

/**
 * Attach the collab WebSocket server.
 *
 * Enforcement is COUPLED to the active provider. With deps.config +
 * enforcementActive() true, the session cookie is validated at UPGRADE (against
 * the same express-session parser/store app.js uses), unauthenticated upgrades
 * are rejected, and the socket identity is bound server-side from the session
 * (any client-claimed username in the handshake is ignored). Without deps (or
 * in file/ldap mode) the WS stays open exactly as today.
 *
 * @param server                 the http.Server
 * @param deps.config            frozen auth config (optional)
 * @param deps.sessionParser     the SAME express-session middleware from app.js
 * @param deps.socketRegistry    closes a session's sockets on logout/expiry
 */
function attachCollabWebSocket(server, deps = {}) {
    const { config, sessionParser, socketRegistry } = deps;
    const room = getRoom();
    const wss = new WebSocketServer({ noServer: true });

    const clients = new Map();

    function broadcast(msg, except) {
        const raw = JSON.stringify(msg);
        for (const [ws] of clients.entries()) {
            if (ws === except) continue;
            if (ws.readyState === ws.OPEN) ws.send(raw);
        }
    }

    room.on('broadcast', (msg) => broadcast(msg));
    room.on('presence', (list) => broadcast({ type: 'presence', presence: list }));

    function enforcing() {
        return Boolean(config && config.enforcementActive && config.enforcementActive());
    }

    server.on('upgrade', (req, socket, head) => {
        let pathname;
        try {
            pathname = new URL(req.url || '', 'http://localhost').pathname;
        } catch {
            socket.destroy();
            return;
        }
        if (pathname !== WS_PATH) {
            socket.destroy();
            return;
        }

        if (!enforcing()) {
            // Dormant: open upgrade, identity from the query string (as today).
            wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, null));
            return;
        }

        // CSWSH defense (mirrors the REST originCheck): a browser always sends
        // Origin on a WS upgrade, so a cross-origin one is a forged-request
        // attempt → reject. An absent Origin is a non-browser client (no ambient
        // cookies to abuse) → tolerated, then still gated by the cookie check.
        const origin = req.headers.origin;
        if (origin && !sameOrigin(origin, config, req)) {
            rejectUpgrade(socket, '403 Forbidden');
            return;
        }

        if (!sessionParser) {
            rejectUpgrade(socket, '401 Unauthorized');
            return;
        }
        // Validate the session cookie via the shared parser/store. The {}-res is
        // safe because saveUninitialized:false and we never modify the session.
        sessionParser(req, {}, () => {
            const identity = getIdentity(req);
            if (!identity || !isSessionValid(req, Date.now(), config.session.ttlMs)) {
                rejectUpgrade(socket, '401 Unauthorized');
                return;
            }
            const auth = {
                sid: req.sessionID,
                username: identity.username,
                role: identity.role,
                loginAt: identity.loginAt,
            };
            wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, auth));
        });
    });

    wss.on('connection', (ws, req, auth) => {
        const clientId = randomUUID();
        const params = new URL(req.url || '', 'http://localhost').searchParams;
        const sinceRev = Number(params.get('sinceRev') || 0);
        // Server-authoritative identity when enforcing; else the query param (today).
        const username = auth ? auth.username : params.get('username') || 'anonymous';

        clients.set(ws, { clientId, username, sinceRev, sid: auth && auth.sid });
        // Test/debug seam: the bound (server-authoritative) identity.
        ws._polaris = { clientId, username, role: auth && auth.role, sid: auth && auth.sid };

        if (auth && socketRegistry) {
            socketRegistry.add(auth.sid, ws);
            // Cap the socket lifetime at the session absolute TTL (null => no cap).
            const remaining = socketLifetimeMs(auth.loginAt, config.session.ttlMs);
            if (remaining === null) {
                // no absolute cap
            } else if (remaining > 0) {
                const timer = setTimeout(() => ws.close(4002, 'session_expired'), remaining);
                if (timer.unref) timer.unref();
                ws.once('close', () => clearTimeout(timer));
            } else {
                ws.close(4002, 'session_expired');
            }
        }

        ws.send(JSON.stringify(room.getWelcomePayload(sinceRev)));

        ws.on('message', (raw) => {
            let msg;
            try {
                msg = JSON.parse(String(raw));
            } catch {
                return;
            }

            if (msg.type === 'presence') {
                const patch = { username };
                for (const key of ['tab', 'releaseId', 'teamId', 'teamLabel', 'focusFrKey']) {
                    if (msg[key] != null) patch[key] = msg[key];
                }
                if (msg.clearCursor === true) {
                    patch.cursorX = null;
                    patch.cursorY = null;
                    patch.cursorAt = null;
                    patch.cursorSurface = null;
                } else if (msg.cursorX != null && msg.cursorY != null) {
                    patch.cursorX = Number(msg.cursorX);
                    patch.cursorY = Number(msg.cursorY);
                    patch.cursorAt = Number(msg.cursorAt) || Date.now();
                    if (msg.cursorSurface != null) patch.cursorSurface = msg.cursorSurface;
                }
                room.setPresence(clientId, patch);
                return;
            }

            if (msg.type === 'op' && msg.op?.type) {
                try {
                    const applied = room.commitOp(username, msg.op);
                    ws.send(JSON.stringify({ ...applied, ack: true, clientSeq: msg.clientSeq }));
                } catch (err) {
                    ws.send(
                        JSON.stringify({
                            type: 'error',
                            message: err.message || 'Op failed',
                            clientSeq: msg.clientSeq,
                        }),
                    );
                }
                return;
            }

            if (msg.type === 'ping') {
                ws.send(JSON.stringify({ type: 'pong' }));
            }
        });

        ws.on('close', () => {
            clients.delete(ws);
            room.removePresence(clientId);
            if (socketRegistry) socketRegistry.remove(ws);
        });
    });

    console.log('[collab] WebSocket attached at /api/collab/ws');

    return wss;
}

module.exports = { attachCollabWebSocket, socketLifetimeMs };
