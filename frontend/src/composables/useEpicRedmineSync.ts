import type { EffortResponse, Initiative, Release } from '@/classes/businessObjects';

export function effortHoursFromResponse(res: EffortResponse): number {
    return Math.round((res.totalSeconds || 0) / 3600);
}

export function initiativeEffortFromResponse(res: EffortResponse) {
    return {
        totalSeconds: res.totalSeconds,
        buckets: res.spendSeconds,
        included: res.included,
        meta: res.meta,
    };
}

/** Every non-candidate initiative instance with this epic link (all release columns). */
export function collectInitiativesForEpicLink(
    releases: Release[],
    piLink: string,
): Initiative[] {
    const out: Initiative[] = [];
    const key = String(piLink);
    for (const r of releases || []) {
        for (const pi of r.initiatives || []) {
            if (String(pi?.link) === key && !pi.candidate) {
                out.push(pi as Initiative);
            }
        }
    }
    return out;
}

export function applyEffortToEpicCopies(
    releases: Release[],
    piLink: string,
    res: EffortResponse,
) {
    const spent = effortHoursFromResponse(res);
    const timeSpent = initiativeEffortFromResponse(res);
    const key = String(piLink);
    for (const r of releases || []) {
        for (const pi of r.initiatives || []) {
            if (String(pi?.link) !== key) continue;
            pi.spent = spent;
            (pi as Initiative & { timeSpent?: unknown }).timeSpent = timeSpent;
        }
    }
}

/**
 * Remove every roadmap copy of an epic (all release columns), including mirror shells.
 * Strips dependency pointers from other initiatives that referenced removed epic ids.
 * @returns roadmap initiative ids that were removed
 */
export function removeEpicFromAllReleases(releases: Release[], piLink: string): string[] {
    const key = String(piLink);
    const removedIds = new Set<string>();

    for (const r of releases || []) {
        r.initiatives = (r.initiatives || []).filter((pi) => {
            if (String(pi?.link) !== key || pi.candidate) return true;
            if (pi.id) removedIds.add(String(pi.id));
            return false;
        });
    }

    if (!removedIds.size) return [];

    for (const r of releases || []) {
        for (const pi of r.initiatives || []) {
            if (!Array.isArray(pi.dependencies)) continue;
            pi.dependencies = pi.dependencies.filter(
                (depId) => !removedIds.has(String(depId)),
            );
        }
    }

    return [...removedIds];
}
