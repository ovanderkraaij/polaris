import type { BusinessObjective, Release } from '@/classes/businessObjects';
import { applySetFrSelection } from '@/composables/collab/roadmapApply';
import type { CollabOp } from '@/composables/collab/types';

/** Map Redmine target version name to roadmap release column id (title match). */
export function releaseIdForFixedVersionName(
    releases: Release[],
    fixedVersionName?: string | null,
): string | null {
    const key = String(fixedVersionName || '').trim().toLowerCase();
    if (!key) return null;
    const hit = releases.find(
        (r) => String(r.title || '').trim().toLowerCase() === key,
    );
    return hit ? String(hit.id) : null;
}

/** Release column where an FR is currently marked Prioritized. */
export function findFrCurrentReleaseId(
    releases: Release[],
    epicLink: string,
    issueKey: string,
): string | null {
    const link = String(epicLink);
    const key = String(issueKey);
    for (const release of releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) !== link) continue;
            for (const bo of pi.businessObjectives || []) {
                if (String(bo.issueKey) === key && bo.deliveredInRelease === true) {
                    return String(release.id);
                }
            }
        }
    }
    return null;
}

function canonicalEpicBos(releases: Release[], epicLink: string): BusinessObjective[] {
    const link = String(epicLink);
    for (const release of releases || []) {
        for (const pi of release.initiatives || []) {
            if (
                String(pi.link) === link
                && !(pi as { _mirrorShell?: boolean })._mirrorShell
                && (pi.businessObjectives?.length || 0) > 0
            ) {
                return pi.businessObjectives || [];
            }
        }
    }
    for (const release of releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === link && (pi.businessObjectives?.length || 0) > 0) {
                return pi.businessObjectives || [];
            }
        }
    }
    return [];
}

/**
 * Apply Redmine fixed_version → roadmap release column for one epic's FRs.
 * Only places FRs that have no Prioritized selection yet (Polaris placement wins).
 */
export function applyFrMilestonesFromTracker(
    releases: Release[],
    epicLink: string,
): boolean {
    const link = String(epicLink);
    let changed = false;
    const state = { releases };

    for (const bo of canonicalEpicBos(releases, link)) {
        const issueKey = String(bo.issueKey || '');
        if (!issueKey) continue;
        const type = bo.planningItemType || 'featureRequest';
        if (type !== 'featureRequest') continue;

        const targetReleaseId = releaseIdForFixedVersionName(releases, bo.fixedVersionName);
        if (!targetReleaseId) continue;

        const currentReleaseId = findFrCurrentReleaseId(releases, link, issueKey);
        if (currentReleaseId) continue;

        applySetFrSelection(state, {
            epicLink: link,
            issueKey,
            planningItemType: type,
            targetReleaseId,
        });
        changed = true;
    }

    return changed;
}

/** Collab ops to align FR placements with Redmine milestones on one epic. */
export function buildFrMilestoneSyncOps(
    releases: Release[],
    epicLink: string,
    opts?: { onlyUnplaced?: boolean },
): CollabOp[] {
    const link = String(epicLink);
    const ops: CollabOp[] = [];
    const onlyUnplaced = opts?.onlyUnplaced !== false;

    for (const bo of canonicalEpicBos(releases, link)) {
        const issueKey = String(bo.issueKey || '');
        if (!issueKey) continue;
        const type = bo.planningItemType || 'featureRequest';
        if (type !== 'featureRequest') continue;

        const targetReleaseId = releaseIdForFixedVersionName(releases, bo.fixedVersionName);
        if (!targetReleaseId) continue;

        const currentReleaseId = findFrCurrentReleaseId(releases, link, issueKey);
        if (onlyUnplaced && currentReleaseId) continue;
        if (currentReleaseId === targetReleaseId) continue;

        ops.push({
            type: 'roadmap.setFrSelection',
            epicLink: link,
            issueKey,
            planningItemType: type,
            targetReleaseId,
        });
    }

    return ops;
}
