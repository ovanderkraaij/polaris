const fs = require('fs');
const crypto = require('crypto');
const { authenticate: fileAuthenticate, normalizeRole, VALID_ROLES } = require('../file-auth');

// ---- scrypt password hashing (node:crypto only; no bcrypt dependency) ----
// Stored format: scrypt$<N>$<r>$<p>$<saltBase64>$<hashBase64>
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const MIN_N = 16384; // reject weaker cost factors
const MIN_HASH_BYTES = 32;

function hashPassword(password, opts = {}) {
    const N = opts.N || SCRYPT.N;
    const r = opts.r || SCRYPT.r;
    const p = opts.p || SCRYPT.p;
    const keylen = opts.keylen || SCRYPT.keylen;
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(password, salt, keylen, { N, r, p, maxmem: SCRYPT.maxmem });
    return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

function parseScrypt(stored) {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (![N, r, p].every(Number.isInteger)) return null;
    let salt;
    let hash;
    try {
        salt = Buffer.from(parts[4], 'base64');
        hash = Buffer.from(parts[5], 'base64');
    } catch {
        return null;
    }
    if (!salt.length || !hash.length) return null;
    return { N, r, p, salt, hash };
}

function verifyPassword(password, stored) {
    const parsed = parseScrypt(stored);
    if (!parsed) return false;
    const derived = crypto.scryptSync(String(password || ''), parsed.salt, parsed.hash.length, {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: SCRYPT.maxmem,
    });
    // Lengths are equal by construction (keylen = hash.length); timingSafeEqual guards content.
    return derived.length === parsed.hash.length && crypto.timingSafeEqual(derived, parsed.hash);
}

// A fixed valid hash so a lookup miss still runs one scrypt pass, reducing the
// username-enumeration timing signal on verifyBreakGlass().
const DUMMY_HASH = hashPassword('polaris-break-glass-dummy');

// ---- break-glass user store ----

function normalizeUsername(u) {
    return String(u || '').trim().toLowerCase();
}

function validateBreakGlassEntries(list) {
    if (!Array.isArray(list)) {
        throw new Error('break-glass: users file must be a JSON array (or {users:[...]})');
    }
    const seen = new Set();
    for (const entry of list) {
        if (!entry || typeof entry !== 'object') {
            throw new Error('break-glass: each entry must be an object');
        }
        const uname = normalizeUsername(entry.username);
        if (!uname) throw new Error('break-glass: entry missing username');
        if (seen.has(uname)) throw new Error(`break-glass: duplicate username "${uname}"`);
        seen.add(uname);

        if (entry.password !== undefined) {
            throw new Error(`break-glass: "${uname}" has a plaintext "password" field (forbidden — use passwordHash)`);
        }
        const parsed = parseScrypt(entry.passwordHash);
        if (!parsed) {
            throw new Error(`break-glass: "${uname}" passwordHash must be scrypt$N$r$p$salt$hash`);
        }
        if (parsed.N < MIN_N || parsed.hash.length < MIN_HASH_BYTES) {
            throw new Error(`break-glass: "${uname}" passwordHash is too weak (need N>=${MIN_N}, >=${MIN_HASH_BYTES} bytes)`);
        }
        const role = normalizeUsername(entry.role);
        if (!VALID_ROLES.has(role)) {
            throw new Error(`break-glass: "${uname}" role must be one of ${[...VALID_ROLES].join(', ')}`);
        }
    }
    return list;
}

function loadBreakGlassUsers(cfg) {
    const file = cfg.breakGlass && cfg.breakGlass.usersFile;
    if (!file) throw new Error('break-glass: BREAK_GLASS_USERS_FILE is not set');
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        throw new Error(`break-glass: cannot read/parse ${file}: ${err.message}`, { cause: err });
    }
    const list = Array.isArray(raw) ? raw : raw.users || [];
    return validateBreakGlassEntries(list);
}

/**
 * Verify a break-glass credential against the hashed store.
 * Returns the same shape as file-auth.authenticate on success; throws a generic
 * error on any miss (no user-enumeration signal).
 */
function verifyBreakGlass(cfg, username, password) {
    const users = loadBreakGlassUsers(cfg);
    const login = normalizeUsername(username);
    const entry = users.find((u) => normalizeUsername(u.username) === login);

    if (!entry) {
        verifyPassword(password, DUMMY_HASH); // equalise timing
        throw new Error('Invalid username or password');
    }
    if (!verifyPassword(password, entry.passwordHash)) {
        throw new Error('Invalid username or password');
    }
    return {
        username: login,
        role: normalizeRole(entry.role),
        fullName: entry.name || entry.displayName || login.toUpperCase(),
    };
}

// ---- provider resolution ----

/**
 * True only when password (break-glass) login is permitted WHILE OIDC is the
 * active provider: the app flag AND the secret file both present. In file
 * mode this is irrelevant (password login is the normal path, not break-glass).
 */
function breakGlassAllowed(cfg) {
    return cfg.isOidcEnabled() && cfg.isBreakGlassFileEnabled();
}

/**
 * Resolve the authenticate fn for POST /api/login.
 *  - file  -> file-auth
 *  - oidc  -> file-based break-glass IFF breakGlassAllowed(); otherwise null
 *             (password login disabled)
 *
 * @returns {{name:string, authenticate:Function}|null}
 */
function resolvePasswordProvider(cfg) {
    if (cfg.isOidcEnabled()) {
        if (breakGlassAllowed(cfg)) {
            return {
                name: 'file',
                authenticate: (username, password) => verifyBreakGlass(cfg, username, password),
            };
        }
        return null; // password login disabled under OIDC
    }
    return { name: 'file', authenticate: fileAuthenticate };
}

/**
 * Startup guard: when break-glass is enabled, eagerly load + validate the store
 * so a malformed/weak/plaintext secret fails fast instead of at first login.
 * No-op when break-glass isn't allowed.
 */
function assertBreakGlassConfigValid(cfg) {
    if (breakGlassAllowed(cfg)) {
        loadBreakGlassUsers(cfg);
    }
}

module.exports = {
    resolvePasswordProvider,
    breakGlassAllowed,
    verifyBreakGlass,
    loadBreakGlassUsers,
    validateBreakGlassEntries,
    assertBreakGlassConfigValid,
    hashPassword,
    verifyPassword,
};
