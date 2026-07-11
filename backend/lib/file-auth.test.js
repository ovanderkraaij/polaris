const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { authenticate, normalizeRole, USERS_PATH } = require('./file-auth');

describe('file-auth', () => {
    let backup = null;

    before(() => {
        backup = fs.readFileSync(USERS_PATH, 'utf8');
        fs.writeFileSync(
            USERS_PATH,
            JSON.stringify([
                { username: 'alice', password: 'secret', role: 'admin', name: 'Alice Admin' },
                { username: 'bob', password: 'pass', role: 'pm', name: 'Bob PM' },
            ], null, 2),
        );
    });

    after(() => {
        if (backup != null) fs.writeFileSync(USERS_PATH, backup);
    });

    it('authenticates valid user with role from file', () => {
        const result = authenticate('alice', 'secret');
        assert.equal(result.username, 'alice');
        assert.equal(result.role, 'admin');
        assert.equal(result.fullName, 'Alice Admin');
    });

    it('login is case-insensitive on username', () => {
        const result = authenticate('BOB', 'pass');
        assert.equal(result.username, 'bob');
        assert.equal(result.role, 'pm');
    });

    it('rejects wrong password', () => {
        assert.throws(() => authenticate('alice', 'wrong'), /Invalid username or password/);
    });

    it('normalizeRole maps legacy labels', () => {
        assert.equal(normalizeRole('product'), 'pm');
        assert.equal(normalizeRole('PO'), 'po');
        assert.equal(normalizeRole('unknown'), 'other');
    });
});
