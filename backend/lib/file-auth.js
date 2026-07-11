const fs = require('fs');
const path = require('path');

// Default location is backend/data/json/users.json. In containerised
// deployments the file is delivered as a read-only secret mounted outside the
// persistent data volume; USERS_FILE points the loader at that mount.
const USERS_PATH = process.env.USERS_FILE || path.join(__dirname, '../data/json/users.json');

/** Roles understood by Polaris tab visibility (see BoardTabs.vue). */
const VALID_ROLES = new Set(['admin', 'pm', 'po', 'director', 'other']);

let cache = { mtimeMs: 0, users: [] };

function loadUsers() {
    if (!fs.existsSync(USERS_PATH)) {
        throw new Error(`Missing users file: ${USERS_PATH}`);
    }
    const stat = fs.statSync(USERS_PATH);
    if (stat.mtimeMs === cache.mtimeMs && cache.users.length) {
        return cache.users;
    }
    const raw = JSON.parse(fs.readFileSync(USERS_PATH, 'utf8'));
    const list = Array.isArray(raw) ? raw : raw.users || [];
    cache = { mtimeMs: stat.mtimeMs, users: list };
    return list;
}

function normalizeRole(role) {
    const r = String(role || 'other').toLowerCase().trim();
    if (r === 'product') return 'pm';
    if (r === 'development') return 'other';
    return VALID_ROLES.has(r) ? r : 'other';
}

/**
 * Authenticate against backend/data/json/users.json.
 * Each entry: { username, password, role, name? }
 */
function authenticate(username, password) {
    const login = String(username || '').trim().toLowerCase();
    const pass = String(password || '');

    if (!login) {
        throw new Error('Username is required');
    }

    const users = loadUsers();
    const match = users.find((u) => String(u.username || '').toLowerCase() === login);

    if (!match || String(match.password) !== pass) {
        throw new Error('Invalid username or password');
    }

    const role = normalizeRole(match.role);
    const abb = String(match.username).toLowerCase();

    return {
        username: abb,
        role,
        fullName: match.name || match.displayName || abb.toUpperCase(),
    };
}

module.exports = {
    authenticate,
    loadUsers,
    normalizeRole,
    USERS_PATH,
    VALID_ROLES,
};
