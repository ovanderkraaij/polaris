// De-duplicates concurrent OIDC token refreshes for the same session.
//
// Without this, two requests that hit requireSession at token-expiry both read
// the same (about-to-rotate) refresh token and each call oidcClient.refresh().
// With Keycloak refresh-token rotation / reuse-detection the second call gets
// invalid_grant, so the "loser" destroys the whole session (and closes the
// user's live collab WebSocket) even though the other refresh succeeded.
//
// Concurrent callers for a sid share ONE in-flight refresh promise; the entry is
// cleared when it settles. Injected (not a singleton), mirroring socketRegistry:
// app.js owns one instance shared across the single requireSession mount.
function createRefreshCoordinator() {
    const inFlight = new Map(); // sid -> Promise

    function run(sid, fn) {
        const existing = inFlight.get(sid);
        if (existing) return existing;
        const promise = Promise.resolve()
            .then(fn)
            .finally(() => {
                // Only clear our own entry (a newer refresh may have replaced it).
                if (inFlight.get(sid) === promise) inFlight.delete(sid);
            });
        inFlight.set(sid, promise);
        return promise;
    }

    function pending() {
        return inFlight.size;
    }

    return { run, pending };
}

module.exports = { createRefreshCoordinator };
