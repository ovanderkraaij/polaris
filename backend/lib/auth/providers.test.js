const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAuthConfig } = require('../../config/auth');
const {
    resolvePasswordProvider,
    breakGlassAllowed,
    verifyBreakGlass,
    validateBreakGlassEntries,
    loadBreakGlassUsers,
    assertBreakGlassConfigValid,
    hashPassword,
    verifyPassword,
} = require('./providers');
const { authenticate: fileAuthenticate } = require('../file-auth');

describe('providers — scrypt hashing', () => {
    it('hashPassword round-trips and rejects the wrong password', () => {
        const stored = hashPassword('correct horse');
        assert.match(stored, /^scrypt\$\d+\$\d+\$\d+\$/);
        assert.equal(verifyPassword('correct horse', stored), true);
        assert.equal(verifyPassword('wrong', stored), false);
    });

    it('verifyPassword rejects malformed / non-scrypt hashes', () => {
        assert.equal(verifyPassword('x', 'plaintext'), false);
        assert.equal(verifyPassword('x', 'bcrypt$foo'), false);
        assert.equal(verifyPassword('x', 'scrypt$16384$8$1$only-two'), false);
        assert.equal(verifyPassword('x', ''), false);
    });
});

describe('providers — break-glass store validation', () => {
    it('accepts a well-formed hashed entry', () => {
        const list = [{ username: 'ops', passwordHash: hashPassword('pw'), role: 'admin' }];
        assert.doesNotThrow(() => validateBreakGlassEntries(list));
    });

    it('rejects a plaintext password field', () => {
        const list = [{ username: 'ops', password: 'pw', passwordHash: hashPassword('pw'), role: 'admin' }];
        assert.throws(() => validateBreakGlassEntries(list), /plaintext/);
    });

    it('rejects a non-scrypt passwordHash', () => {
        assert.throws(
            () => validateBreakGlassEntries([{ username: 'ops', passwordHash: 'nope', role: 'admin' }]),
            /must be scrypt/,
        );
    });

    it('rejects a weak cost factor (N below the floor)', () => {
        const weak = hashPassword('pw', { N: 1024 });
        assert.throws(
            () => validateBreakGlassEntries([{ username: 'ops', passwordHash: weak, role: 'admin' }]),
            /too weak/,
        );
    });

    it('rejects an invalid role', () => {
        assert.throws(
            () => validateBreakGlassEntries([{ username: 'ops', passwordHash: hashPassword('pw'), role: 'superuser' }]),
            /role must be one of/,
        );
    });

    it('rejects duplicate usernames and missing usernames', () => {
        const h = hashPassword('pw');
        assert.throws(
            () => validateBreakGlassEntries([
                { username: 'ops', passwordHash: h, role: 'admin' },
                { username: 'OPS', passwordHash: h, role: 'pm' },
            ]),
            /duplicate username/,
        );
        assert.throws(
            () => validateBreakGlassEntries([{ passwordHash: h, role: 'admin' }]),
            /missing username/,
        );
    });
});

describe('providers — resolution + break-glass gating', () => {
    let dir;
    let usersFile;

    before(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-bg-'));
        usersFile = path.join(dir, 'break-glass-users.json');
        fs.writeFileSync(
            usersFile,
            JSON.stringify([
                { username: 'breakglass', passwordHash: hashPassword('rescue-pw'), role: 'admin', name: 'Break Glass' },
            ]),
        );
    });

    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    function oidcCfg(overrides = {}) {
        return createAuthConfig({
            NODE_ENV: 'development',
            AUTH_PROVIDER: 'oidc',
            AUTH_BREAK_GLASS_FILE: 'true',
            BREAK_GLASS_USERS_FILE: usersFile,
            ...overrides,
        });
    }

    it('file mode resolves to file-auth', () => {
        const p = resolvePasswordProvider(createAuthConfig({ AUTH_PROVIDER: 'file' }));
        assert.equal(p.name, 'file');
        assert.equal(p.authenticate, fileAuthenticate);
    });

    it('OIDC + break-glass allowed resolves to a file break-glass authenticator', () => {
        const cfg = oidcCfg();
        assert.equal(breakGlassAllowed(cfg), true);
        const p = resolvePasswordProvider(cfg);
        assert.equal(p.name, 'file');
        assert.notEqual(p.authenticate, fileAuthenticate);
    });

    it('loadBreakGlassUsers throws a contextual error on unparseable JSON', () => {
        const f = path.join(dir, 'garbage.json');
        fs.writeFileSync(f, '{ not json');
        assert.throws(
            () => loadBreakGlassUsers(oidcCfg({ BREAK_GLASS_USERS_FILE: f })),
            /cannot read\/parse/,
        );
    });

    it('OIDC without the flag disables password login (null)', () => {
        const cfg = createAuthConfig({ AUTH_PROVIDER: 'oidc', BREAK_GLASS_USERS_FILE: usersFile });
        assert.equal(breakGlassAllowed(cfg), false);
        assert.equal(resolvePasswordProvider(cfg), null);
    });

    it('OIDC with the flag but no secret file disables password login (null)', () => {
        const cfg = createAuthConfig({ AUTH_PROVIDER: 'oidc', AUTH_BREAK_GLASS_FILE: 'true' });
        assert.equal(breakGlassAllowed(cfg), false);
        assert.equal(resolvePasswordProvider(cfg), null);
    });

    it('verifyBreakGlass accepts the right credential and returns a canonical identity', () => {
        const out = verifyBreakGlass(oidcCfg(), 'BreakGlass', 'rescue-pw');
        assert.equal(out.username, 'breakglass');
        assert.equal(out.role, 'admin');
        assert.equal(out.fullName, 'Break Glass');
    });

    it('verifyBreakGlass rejects a wrong password and an unknown user with a generic error', () => {
        assert.throws(() => verifyBreakGlass(oidcCfg(), 'breakglass', 'wrong'), /Invalid username or password/);
        assert.throws(() => verifyBreakGlass(oidcCfg(), 'ghost', 'rescue-pw'), /Invalid username or password/);
    });

    it('the break-glass authenticator wired via resolvePasswordProvider works end-to-end', () => {
        const p = resolvePasswordProvider(oidcCfg());
        const out = p.authenticate('breakglass', 'rescue-pw');
        assert.equal(out.role, 'admin');
    });

    describe('assertBreakGlassConfigValid', () => {
        it('passes for a valid enabled store and is a no-op when break-glass is off', () => {
            assert.doesNotThrow(() => assertBreakGlassConfigValid(oidcCfg()));
            assert.doesNotThrow(() =>
                assertBreakGlassConfigValid(createAuthConfig({ AUTH_PROVIDER: 'file' })),
            );
        });

        it('throws for an enabled but malformed store', () => {
            const badFile = path.join(dir, 'bad.json');
            fs.writeFileSync(badFile, JSON.stringify([{ username: 'x', password: 'plain', role: 'admin' }]));
            const cfg = oidcCfg({ BREAK_GLASS_USERS_FILE: badFile });
            assert.throws(() => assertBreakGlassConfigValid(cfg), /break-glass/);
        });
    });
});
