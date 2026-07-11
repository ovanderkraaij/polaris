const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, '../data/collab');
const DB_PATH = path.join(DATA_DIR, 'roadmaps.ops.db');

let db;

function ensureDb() {
    if (db) return db;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.exec(`
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS ops (
            rev INTEGER PRIMARY KEY AUTOINCREMENT,
            room TEXT NOT NULL,
            username TEXT,
            op_type TEXT NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_ops_room_rev ON ops(room, rev);
    `);
    return db;
}

function getMeta(key, fallback = null) {
    const row = ensureDb().prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? row.value : fallback;
}

function setMeta(key, value) {
    ensureDb()
        .prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, String(value));
}

function getLatestRev(room) {
    const row = ensureDb()
        .prepare('SELECT MAX(rev) AS rev FROM ops WHERE room = ?')
        .get(room);
    return row?.rev || 0;
}

function appendOp(room, username, opType, payload) {
    const conn = ensureDb();
    const info = conn
        .prepare('INSERT INTO ops(room, username, op_type, payload) VALUES (?, ?, ?, ?)')
        .run(room, username || null, opType, JSON.stringify(payload));
    const rev = Number(info.lastInsertRowid);
    setMeta(`${room}:latestRev`, rev);
    return rev;
}

function getOpsSince(room, sinceRev, limit = 5000) {
    return ensureDb()
        .prepare(
            `SELECT rev, username, op_type AS opType, payload, created_at AS createdAt
             FROM ops WHERE room = ? AND rev > ? ORDER BY rev ASC LIMIT ?`,
        )
        .all(room, sinceRev || 0, limit)
        .map((row) => ({
            rev: row.rev,
            username: row.username,
            type: row.opType,
            ...JSON.parse(row.payload),
            createdAt: row.createdAt,
        }));
}

function truncateOpsForRoom(room) {
    ensureDb().prepare('DELETE FROM ops WHERE room = ?').run(room);
    setMeta(`${room}:latestRev`, 0);
}

module.exports = {
    ensureDb,
    getMeta,
    setMeta,
    getLatestRev,
    appendOp,
    getOpsSince,
    truncateOpsForRoom,
};
