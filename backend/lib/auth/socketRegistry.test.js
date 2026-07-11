const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createSocketRegistry } = require('./socketRegistry');

function fakeWs() {
    const ws = { closed: null, close(code, reason) { ws.closed = { code, reason }; } };
    return ws;
}

describe('socketRegistry', () => {
    it('adds and counts sockets per session', () => {
        const r = createSocketRegistry();
        r.add('s1', fakeWs());
        r.add('s1', fakeWs());
        r.add('s2', fakeWs());
        assert.equal(r.countForSession('s1'), 2);
        assert.equal(r.countForSession('s2'), 1);
        assert.equal(r.countForSession('unknown'), 0);
    });

    it('closeSession closes every socket for a sid and clears them', () => {
        const r = createSocketRegistry();
        const a = fakeWs();
        const b = fakeWs();
        r.add('s1', a);
        r.add('s1', b);
        assert.equal(r.closeSession('s1'), 2);
        assert.equal(a.closed.code, 4001);
        assert.equal(b.closed.reason, 'session_ended');
        assert.equal(r.countForSession('s1'), 0);
    });

    it('remove drops a socket and cleans up empty sets', () => {
        const r = createSocketRegistry();
        const a = fakeWs();
        r.add('s1', a);
        r.remove(a);
        assert.equal(r.countForSession('s1'), 0);
        assert.equal(r.closeSession('s1'), 0);
    });

    it('ignores add with a missing sid/ws and closeSession on an unknown sid', () => {
        const r = createSocketRegistry();
        r.add(null, fakeWs());
        r.add('s', null);
        assert.equal(r.closeSession('unknown'), 0);
    });
});
