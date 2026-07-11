const { VALID_ROLES } = require('../file-auth');

// Precedence for OIDC_MULTI_GROUP=highest (dev/test only). Highest first.
const ROLE_PRECEDENCE = ['admin', 'pm', 'po', 'director', 'other'];

function readMappingOptions(cfg) {
    // Accept either the full auth config (cfg.oidc.*) or a flat stub — keeps
    // this pure function trivially unit-testable without building a config.
    const src = (cfg && cfg.oidc) || cfg || {};
    return {
        rolePrefix: src.rolePrefix || 'roadmap-planner:',
        noGroup: (src.noGroup || 'deny').toLowerCase(),
        invalidGroup: (src.invalidGroup || 'deny').toLowerCase(),
        multiGroup: (src.multiGroup || 'deny').toLowerCase(),
    };
}

/**
 * Map Keycloak `groups` claim values to a single Polaris role — fail-closed.
 *
 * Exact-suffix match: a group counts only if, after stripping the configured
 * prefix, the remainder is EXACTLY a member of VALID_ROLES (string compare).
 * This rejects case variants (`Admin`), whitespace (`admin `), extra segments
 * (`admin:foo`) and full group paths (`/parent/roadmap-planner:admin`, which
 * never carries the prefix at position 0).
 *
 * CONTRACT: the suffix is compared UN-normalized on purpose. normalizeRole()
 * maps `product→pm` and unknown→`other`, which would silently rewrite invalid
 * groups into a valid role and break fail-closed. It is deliberately not used
 * here (it is reused in providers.js where canonicalisation is correct).
 *
 * @returns {{role:string, matched:string[]}} on success,
 *          {{denied:'no_group'|'invalid_group'|'multi_group'}} on deny.
 */
function mapGroupsToRole(groups, cfg) {
    const opts = readMappingOptions(cfg);
    const list = Array.isArray(groups) ? groups : groups == null ? [] : [groups];

    const prefixed = list.filter(
        (g) => typeof g === 'string' && g.startsWith(opts.rolePrefix),
    );

    if (prefixed.length === 0) {
        // No group carries our prefix at all.
        console.warn('[oidc-role] no roadmap-planner group present -> deny');
        return deny('no_group', opts.noGroup);
    }

    const valid = new Set();
    for (const g of prefixed) {
        const suffix = g.slice(opts.rolePrefix.length);
        if (VALID_ROLES.has(suffix)) {
            valid.add(suffix);
        } else {
            console.warn(`[oidc-role] invalid prefixed group suffix: ${JSON.stringify(g)}`);
        }
    }

    if (valid.size === 0) {
        return deny('invalid_group', opts.invalidGroup);
    }

    if (valid.size > 1) {
        if (opts.multiGroup === 'highest') {
            const role = ROLE_PRECEDENCE.find((r) => valid.has(r));
            console.warn(`[oidc-role] multiple valid groups ${[...valid].join(',')} -> highest=${role}`);
            return { role, matched: [...valid] };
        }
        console.warn(`[oidc-role] multiple valid groups ${[...valid].join(',')} -> deny`);
        return { denied: 'multi_group' };
    }

    const role = [...valid][0];
    return { role, matched: [role] };
}

// Fail closed: no_group / invalid_group ALWAYS deny regardless of the config
// value. A non-'deny' value is logged but NOT honoured here — a pure function
// cannot see NODE_ENV, so a generalised role-fallback would become a prod
// escape hatch and violate the fail-closed invariant. Any dev-only escape must
// be added later with explicit env-gating.
function deny(reason, policyValue) {
    if (policyValue && policyValue !== 'deny') {
        console.warn(`[oidc-role] policy '${reason}=${policyValue}' ignored — mapping denies fail-closed`);
    }
    return { denied: reason };
}

module.exports = { mapGroupsToRole, ROLE_PRECEDENCE };
