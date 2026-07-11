const express = require('express');
const { getRoom, ROOM_ID } = require('../collab/room');
const { getLatestRev, getOpsSince } = require('../collab/db');

const router = express.Router();

router.get('/collab/meta', (req, res) => {
    const room = getRoom();
    res.json({
        room: ROOM_ID,
        rev: room.rev,
        latestRev: getLatestRev(ROOM_ID),
    });
});

router.get('/collab/snapshot', (req, res) => {
    const room = getRoom();
    res.json({
        room: ROOM_ID,
        rev: room.rev,
        state: room.getPublicState(),
    });
});

router.get('/collab/ops', (req, res) => {
    const sinceRev = Number(req.query.sinceRev || 0);
    const rows = getOpsSince(ROOM_ID, sinceRev);
    res.json({
        room: ROOM_ID,
        ops: rows.map((row) => ({
            rev: row.rev,
            username: row.username,
            op: { type: row.type, ...stripMeta(row) },
        })),
    });
});

router.post('/collab/op', (req, res) => {
    const { username, op } = req.body || {};
    if (!op?.type) {
        return res.status(400).json({ error: 'Missing op.type' });
    }
    try {
        const room = getRoom();
        const applied = room.commitOp(username || 'anonymous', op);
        res.json(applied);
    } catch (err) {
        res.status(400).json({ error: err.message || 'Op failed' });
    }
});

router.post('/collab/snapshot/persist', (req, res) => {
    const room = getRoom();
    room.persistSnapshot();
    res.json({ ok: true, rev: room.rev });
});

router.post('/collab/snapshot/reload-from-file', (req, res) => {
    try {
        const room = getRoom();
        const payload = room.reloadFromDisk();
        res.json({ ok: true, rev: payload.rev });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Reload failed' });
    }
});

function stripMeta(row) {
    const { rev, username, type, createdAt, ...rest } = row;
    return rest;
}

module.exports = router;
