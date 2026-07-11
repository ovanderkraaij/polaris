// Tracks open collab WebSockets by session id so the auth layer can close a
// user's sockets server-side on logout or session/refresh expiry. The client is
// never trusted to disconnect itself. Injected (not a singleton) so app.js owns
// one instance shared between the logout route, requireSession, and the WS layer.
function createSocketRegistry() {
    const bySid = new Map(); // sid -> Set<ws>

    function add(sid, ws) {
        if (!sid || !ws) return;
        let set = bySid.get(sid);
        if (!set) {
            set = new Set();
            bySid.set(sid, set);
        }
        set.add(ws);
    }

    function remove(ws) {
        for (const [sid, set] of bySid.entries()) {
            if (set.delete(ws) && set.size === 0) bySid.delete(sid);
        }
    }

    // Close every socket bound to a session (e.g. on logout / expiry).
    function closeSession(sid, code = 4001, reason = 'session_ended') {
        const set = bySid.get(sid);
        if (!set) return 0;
        let closed = 0;
        for (const ws of [...set]) {
            try {
                ws.close(code, reason);
            } catch {
                /* socket already closing */
            }
            closed += 1;
        }
        bySid.delete(sid);
        return closed;
    }

    function countForSession(sid) {
        const set = bySid.get(sid);
        return set ? set.size : 0;
    }

    return { add, remove, closeSession, countForSession };
}

module.exports = { createSocketRegistry };
