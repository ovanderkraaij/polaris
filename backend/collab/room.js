const EventEmitter = require('events');
const { appendOp, getLatestRev, getOpsSince, truncateOpsForRoom } = require('./db');
const { loadSnapshotFromDisk, saveSnapshotToDisk, cloneState } = require('./snapshot');
const { applyOp } = require('./applyOp');
const { countPlacedEpicsInRoadmapState } = require('../repos/roadmapInventory');
const { assertReleaseMutationSafe } = require('./releaseStats');

const ROOM_ID = 'roadmaps';
const SNAPSHOT_EVERY_OPS = 25;

function pickOpFromRow(row) {
    const { rev, username, type, createdAt, ...payload } = row;
    return { type, ...payload };
}

class CollabRoom extends EventEmitter {
    constructor() {
        super();
        this.roomId = ROOM_ID;
        this.state = loadSnapshotFromDisk();
        this.rev = getLatestRev(ROOM_ID);
        this.presence = new Map();
        this.opsSinceSnapshot = 0;

        const ops = getOpsSince(ROOM_ID, 0);
        for (const row of ops) {
            applyOp(this.state, pickOpFromRow(row));
        }
        if (ops.length) {
            this.rev = ops[ops.length - 1].rev;
        }
    }

    getPublicState() {
        return cloneState(this.state);
    }

    getWelcomePayload(sinceRev = 0) {
        const ops = getOpsSince(ROOM_ID, sinceRev).map((row) => ({
            rev: row.rev,
            username: row.username,
            op: pickOpFromRow(row),
        }));
        return {
            type: 'welcome',
            room: ROOM_ID,
            rev: this.rev,
            state: sinceRev > 0 ? undefined : this.getPublicState(),
            ops,
            presence: this.getPresenceList(),
        };
    }

    getPresenceList() {
        const cutoff = Date.now() - 90_000;
        const out = [];
        for (const [clientId, p] of this.presence.entries()) {
            if (p.updatedAt >= cutoff) out.push({ clientId, ...p.data });
        }
        return out;
    }

    setPresence(clientId, patch) {
        const prev = this.presence.get(clientId);
        const data = prev ? { ...prev.data } : {};
        delete data.clientId;

        for (const [key, val] of Object.entries(patch)) {
            if (key === 'clientId') continue;
            if (val === null || val === undefined) {
                delete data[key];
            } else {
                data[key] = val;
            }
        }

        this.presence.set(clientId, {
            data: { ...data, clientId },
            updatedAt: Date.now(),
        });
        this.emit('presence', this.getPresenceList());
    }

    removePresence(clientId) {
        this.presence.delete(clientId);
        this.emit('presence', this.getPresenceList());
    }

    commitOp(username, op) {
        const working = cloneState(this.state);
        applyOp(working, op);

        const beforePlaced = countPlacedEpicsInRoadmapState(this.state);
        const afterPlaced = countPlacedEpicsInRoadmapState(working);
        if (beforePlaced > 0 && afterPlaced === 0) {
            throw new Error(
                'Collab op rejected: would remove all placed epics from the roadmap',
            );
        }

        if (
            op.type === 'releases.update'
            || op.type === 'roadmap.release.replace'
            || op.type === 'collab.batch'
        ) {
            assertReleaseMutationSafe(this.state, working, op.type);
        }

        const rev = appendOp(ROOM_ID, username, op.type, op);
        this.state = working;
        this.rev = rev;
        this.opsSinceSnapshot += 1;

        if (this.opsSinceSnapshot >= SNAPSHOT_EVERY_OPS) {
            this.persistSnapshot();
        }

        const applied = { type: 'op', rev, username, op };
        this.emit('broadcast', applied);
        return applied;
    }

    persistSnapshot() {
        if (!saveSnapshotToDisk(this.state)) return;
        this.opsSinceSnapshot = 0;
        console.log(`[collab] Snapshot saved rev=${this.rev}`);
    }

    /** Load roadmaps.json from disk into room (admin save-back-to-Master). */
    reloadFromDisk() {
        truncateOpsForRoom(this.roomId);
        this.state = loadSnapshotFromDisk();
        this.rev = 0;
        this.opsSinceSnapshot = 0;
        this.persistSnapshot();
        const payload = {
            type: 'snapshot',
            rev: this.rev,
            state: this.getPublicState(),
        };
        this.emit('broadcast', payload);
        return payload;
    }

}

let roomInstance;

function getRoom() {
    if (!roomInstance) {
        roomInstance = new CollabRoom();
        roomInstance.on('broadcast', (msg) => {
            // handled by ws layer
        });
    }
    return roomInstance;
}

module.exports = {
    ROOM_ID,
    CollabRoom,
    getRoom,
};
