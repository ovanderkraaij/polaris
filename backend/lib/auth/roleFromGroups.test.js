const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { mapGroupsToRole } = require('./roleFromGroups');

function mkCfg(overrides = {}) {
    return {
        oidc: {
            rolePrefix: 'roadmap-planner:',
            noGroup: 'deny',
            invalidGroup: 'deny',
            multiGroup: 'deny',
            ...overrides,
        },
    };
}

describe('roleFromGroups.mapGroupsToRole', () => {
    it('maps an exact prefixed group to its role for every valid role', () => {
        for (const role of ['admin', 'pm', 'po', 'director', 'other']) {
            const out = mapGroupsToRole([`roadmap-planner:${role}`], mkCfg());
            assert.deepEqual(out, { role, matched: [role] });
        }
    });

    it('ignores unrelated groups alongside one valid group', () => {
        const out = mapGroupsToRole(
            ['other-app:admin', '/dept/x', 'roadmap-planner:pm'],
            mkCfg(),
        );
        assert.deepEqual(out, { role: 'pm', matched: ['pm'] });
    });

    it('ignores non-string entries', () => {
        const out = mapGroupsToRole([null, 123, {}, 'roadmap-planner:admin'], mkCfg());
        assert.deepEqual(out, { role: 'admin', matched: ['admin'] });
    });

    it('denies when no group carries the prefix (empty / null / unrelated)', () => {
        assert.deepEqual(mapGroupsToRole([], mkCfg()), { denied: 'no_group' });
        assert.deepEqual(mapGroupsToRole(null, mkCfg()), { denied: 'no_group' });
        assert.deepEqual(mapGroupsToRole(['other-app:admin'], mkCfg()), { denied: 'no_group' });
    });

    it('treats a full group path as no_group (prefix not at position 0)', () => {
        assert.deepEqual(
            mapGroupsToRole(['/parent/roadmap-planner:admin'], mkCfg()),
            { denied: 'no_group' },
        );
    });

    it('denies prefixed-but-invalid suffixes: unknown role, extra segment, case, whitespace', () => {
        for (const g of [
            'roadmap-planner:superuser',
            'roadmap-planner:admin:foo',
            'roadmap-planner:Admin',
            'roadmap-planner:admin ',
            'roadmap-planner:',
        ]) {
            assert.deepEqual(mapGroupsToRole([g], mkCfg()), { denied: 'invalid_group' }, g);
        }
    });

    it('does NOT normalize the suffix (legacy labels are invalid, not remapped)', () => {
        // normalizeRole would turn "product" -> pm; exact-suffix must reject it.
        assert.deepEqual(
            mapGroupsToRole(['roadmap-planner:product'], mkCfg()),
            { denied: 'invalid_group' },
        );
    });

    it('denies when multiple valid role groups are present (default deny)', () => {
        assert.deepEqual(
            mapGroupsToRole(['roadmap-planner:admin', 'roadmap-planner:pm'], mkCfg()),
            { denied: 'multi_group' },
        );
    });

    it('multi + highest resolves by precedence [admin,pm,po,director,other]', () => {
        const cfg = mkCfg({ multiGroup: 'highest' });
        // Product decision: other + admin -> admin (other is the weakest role).
        const oa = mapGroupsToRole(['roadmap-planner:other', 'roadmap-planner:admin'], cfg);
        assert.equal(oa.role, 'admin');
        assert.deepEqual(new Set(oa.matched), new Set(['other', 'admin']));
        const a = mapGroupsToRole(['roadmap-planner:po', 'roadmap-planner:admin'], cfg);
        assert.equal(a.role, 'admin');
        const b = mapGroupsToRole(['roadmap-planner:director', 'roadmap-planner:pm'], cfg);
        assert.equal(b.role, 'pm');
        const c = mapGroupsToRole(['roadmap-planner:other', 'roadmap-planner:director'], cfg);
        assert.equal(c.role, 'director');
    });

    it('fails closed even when no_group/invalid_group policy is set to a role name', () => {
        // A pure function cannot see NODE_ENV; a role-fallback here would be a prod escape.
        assert.deepEqual(
            mapGroupsToRole([], mkCfg({ noGroup: 'admin' })),
            { denied: 'no_group' },
        );
        assert.deepEqual(
            mapGroupsToRole(['roadmap-planner:bogus'], mkCfg({ invalidGroup: 'other' })),
            { denied: 'invalid_group' },
        );
    });

    it('honours a custom role prefix', () => {
        const cfg = mkCfg({ rolePrefix: 'roadmap-planner/' });
        assert.deepEqual(mapGroupsToRole(['roadmap-planner/director'], cfg), {
            role: 'director',
            matched: ['director'],
        });
        // The old prefix no longer matches.
        assert.deepEqual(mapGroupsToRole(['roadmap-planner:admin'], cfg), {
            denied: 'no_group',
        });
    });

    it('accepts a full auth config or a flat options stub', () => {
        const flat = { rolePrefix: 'roadmap-planner:', multiGroup: 'deny' };
        assert.deepEqual(mapGroupsToRole(['roadmap-planner:po'], flat), {
            role: 'po',
            matched: ['po'],
        });
    });
});
