import _ from 'lodash';
import type { Initiative, Release, ResourcePlan } from '@/classes/businessObjects';
import type { CollabOp } from '@/composables/collab/types';
import { stripPiPlanningFromReleases } from '@/composables/collab/applyCollabOp';
import { pickSharedPatch } from '@/constants/PIFieldPolicies';
import { planningSelectionId } from '@/composables/usePlanningItems';
import { releaseIdForFixedVersionName } from '@/composables/frMilestoneSync';

type FrSelectionKey = {
    epicLink: string;
    issueKey: string;
    planningItemType: string;
};

function frKeysFromRelease(release: Release): Map<string, string | null> {
    const map = new Map<string, string | null>();
    for (const pi of release.initiatives || []) {
        const epicLink = String(pi.link || '');
        if (!epicLink) continue;
        for (const bo of pi.businessObjectives || []) {
            if (!bo?.issueKey) continue;
            const type = bo.planningItemType || 'featureRequest';
            const key = `${epicLink}::${type}::${bo.issueKey}`;
            map.set(key, bo.deliveredInRelease === true ? String(release.id) : null);
        }
    }
    return map;
}

function collectFrSelections(releases: Release[]): Map<string, string | null> {
    const out = new Map<string, string | null>();
    for (const release of releases) {
        for (const [key, selectedReleaseId] of frKeysFromRelease(release)) {
            if (selectedReleaseId) out.set(key, selectedReleaseId);
            else if (!out.has(key)) out.set(key, null);
        }
    }
    return out;
}

function parseFrSelectionKey(key: string): FrSelectionKey | null {
    const parts = key.split('::');
    if (parts.length < 3) return null;
    return {
        epicLink: parts[0],
        planningItemType: parts[1],
        issueKey: parts.slice(2).join('::'),
    };
}

function diffFrSelectionOps(prev: Release[], next: Release[]): CollabOp[] {
    const prevSel = collectFrSelections(prev);
    const nextSel = collectFrSelections(next);
    const keys = new Set([...prevSel.keys(), ...nextSel.keys()]);
    const ops: CollabOp[] = [];

    for (const key of keys) {
        const before = prevSel.get(key) ?? null;
        const after = nextSel.get(key) ?? null;
        if (before === after) continue;
        const parsed = parseFrSelectionKey(key);
        if (!parsed) continue;
        ops.push({
            type: 'roadmap.setFrSelection',
            epicLink: parsed.epicLink,
            issueKey: parsed.issueKey,
            planningItemType: parsed.planningItemType,
            targetReleaseId: after,
        });
    }
    return ops;
}

function releasesEqualIgnoringPi(a: Release[], b: Release[]): boolean {
    return _.isEqual(stripPiPlanningFromReleases(a), stripPiPlanningFromReleases(b));
}

function diffInitiativeMoves(prev: Release[], next: Release[]): CollabOp[] {
    const prevLocation = new Map<string, string>();
    const nextLocation = new Map<string, string>();

    for (const release of prev) {
        for (const pi of release.initiatives || []) {
            if (pi.id && pi.deliveredInRelease === true && pi.link && !pi._mirrorShell) {
                prevLocation.set(pi.id, String(release.id));
            }
        }
    }
    for (const release of next) {
        for (const pi of release.initiatives || []) {
            if (pi.id && pi.deliveredInRelease === true && pi.link && !pi._mirrorShell) {
                nextLocation.set(pi.id, String(release.id));
            }
        }
    }

    const ops: CollabOp[] = [];
    for (const [initiativeId, toReleaseId] of nextLocation) {
        const fromReleaseId = prevLocation.get(initiativeId);
        if (fromReleaseId && fromReleaseId !== toReleaseId) {
            ops.push({ type: 'roadmap.initiative.move', initiativeId, toReleaseId });
        }
    }
    return ops;
}

/** Pick smallest collab op(s) for a releases mutation. Falls back to full releases.update. */
export function buildReleaseCollabOps(prev: Release[], next: Release[]): CollabOp[] {
    const strippedPrev = stripPiPlanningFromReleases(_.cloneDeep(prev));
    const strippedNext = stripPiPlanningFromReleases(_.cloneDeep(next));

    if (releasesEqualIgnoringPi(strippedPrev, strippedNext)) {
        return [];
    }

    if (strippedPrev.length !== strippedNext.length) {
        return [{ type: 'releases.update', releases: strippedNext }];
    }

    const selectionOps = diffFrSelectionOps(strippedPrev, strippedNext);
    const moveOps = diffInitiativeMoves(strippedPrev, strippedNext);

    if (selectionOps.length && !moveOps.length) {
        const structuralChange = strippedNext.some((r, i) => {
            const a = strippedPrev[i];
            const b = r;
            const aCopy = _.cloneDeep(a);
            const bCopy = _.cloneDeep(b);
            for (const pi of aCopy.initiatives || []) {
                for (const bo of pi.businessObjectives || []) {
                    bo.deliveredInRelease = false;
                }
            }
            for (const pi of bCopy.initiatives || []) {
                for (const bo of pi.businessObjectives || []) {
                    bo.deliveredInRelease = false;
                }
            }
            return !_.isEqual(aCopy, bCopy);
        });
        if (!structuralChange) {
            if (selectionOps.length === 1) return selectionOps;
            if (selectionOps.length <= 25) return [{ type: 'collab.batch', ops: selectionOps }];
        }
    }

    if (moveOps.length === 1 && selectionOps.length === 0) {
        return moveOps;
    }

    const changedIndices = strippedNext
        .map((r, i) => (!_.isEqual(strippedPrev[i], r) ? i : -1))
        .filter((i) => i >= 0);

    if (changedIndices.length === 1) {
        const idx = changedIndices[0];
        const prevRelease = strippedPrev[idx];
        const nextRelease = strippedNext[idx];
        if (!_.isEqual(prevRelease.initiatives, nextRelease.initiatives)) {
            return [{ type: 'releases.update', releases: strippedNext }];
        }
        return [{ type: 'roadmap.release.replace', releaseId: String(nextRelease.id), release: nextRelease }];
    }

    const batchOps = [...moveOps, ...selectionOps];
    if (batchOps.length > 0 && batchOps.length <= 25) {
        return [{ type: 'collab.batch', ops: batchOps }];
    }

    return [{ type: 'releases.update', releases: strippedNext }];
}

/** Build ops for Redmine re-import of one epic (metadata + FR patches). */
export function buildEpicReimportOps(
    before: Release[],
    after: Release[],
    epicLink: string,
): CollabOp[] {
    const link = String(epicLink);
    const ops: CollabOp[] = [];

    const afterCopies = after.flatMap((r) => r.initiatives || []).filter((i) => String(i.link) === link);
    const beforeCopies = before.flatMap((r) => r.initiatives || []).filter((i) => String(i.link) === link);

    if (!afterCopies.length && beforeCopies.length) {
        return buildReleaseCollabOps(before, after);
    }

    if (afterCopies.length) {
        const shared = pickSharedPatch(afterCopies[0] as Record<string, unknown>);
        if (Object.keys(shared).length) {
            ops.push({ type: 'epic.patchShared', epicLink: link, patch: shared });
        }
    }

    const boKeys = new Set<string>();
    const beforeBoKeys = new Set<string>();
    for (const pi of beforeCopies) {
        for (const bo of pi.businessObjectives || []) {
            if (bo?.issueKey) beforeBoKeys.add(String(bo.issueKey));
        }
    }
    for (const pi of afterCopies) {
        for (const bo of pi.businessObjectives || []) {
            if (bo?.issueKey) boKeys.add(String(bo.issueKey));
        }
    }

    for (const issueKey of boKeys) {
        const afterBo = afterCopies
            .flatMap((pi) => pi.businessObjectives || [])
            .find((b) => String(b.issueKey) === issueKey);
        if (!afterBo) continue;

        if (!beforeBoKeys.has(issueKey)) {
            const upsertBo = {
                ...(afterBo as Record<string, unknown>),
                issueKey,
                initiativeLink: link,
                deliveredInRelease: false,
                showOnRoadmap: false,
            };
            ops.push({
                type: 'bo.upsert',
                epicLink: link,
                bo: upsertBo,
            });
            const targetReleaseId = releaseIdForFixedVersionName(
                after,
                (afterBo as { fixedVersionName?: string | null }).fixedVersionName,
            );
            if (targetReleaseId) {
                ops.push({
                    type: 'roadmap.setFrSelection',
                    epicLink: link,
                    issueKey,
                    planningItemType: afterBo.planningItemType || 'featureRequest',
                    targetReleaseId,
                });
            }
            continue;
        }

        const beforeBo = beforeCopies
            .flatMap((pi) => pi.businessObjectives || [])
            .find((b) => String(b.issueKey) === issueKey);
        const patch: Record<string, unknown> = {};
        for (const k of Object.keys(afterBo)) {
            if (k === 'issueKey') continue;
            if (!_.isEqual((beforeBo as Record<string, unknown>)?.[k], (afterBo as Record<string, unknown>)[k])) {
                patch[k] = (afterBo as Record<string, unknown>)[k];
            }
        }
        if (Object.keys(patch).length) {
            ops.push({ type: 'bo.patch', issueKey, patch });
        }
    }

    if (!ops.length) return [];
    if (ops.length === 1) return ops;
    return [{ type: 'collab.batch', ops }];
}

/** Targeted ops for importing a new epic — never full releases.update. */
export function buildInitialEpicImportOps(
    releases: Release[],
    releaseId: string,
    initiative: Initiative,
): CollabOp[] {
    const link = String(initiative.link || '');
    if (!link) return [];

    const stripped = stripPiPlanningFromReleases(_.cloneDeep(releases));
    const idx = stripped.findIndex((r) => String(r.id) === String(releaseId));
    if (idx < 0) return [];

    const release = stripped[idx];
    const inits = [...(release.initiatives || [])];
    const merged: Initiative = {
        ...initiative,
        deliveredInRelease: true,
    };
    delete (merged as Initiative & { _mirrorShell?: boolean })._mirrorShell;

    const dupIdx = inits.findIndex((pi) => String(pi?.link) === link);
    if (dupIdx >= 0) {
        inits[dupIdx] = { ...inits[dupIdx], ...merged, deliveredInRelease: true };
    } else {
        inits.push(merged);
    }

    const ops: CollabOp[] = [
        {
            type: 'roadmap.release.replace',
            releaseId: String(release.id),
            release: { ...release, initiatives: inits },
        },
    ];

    const sourceInit = inits.find((pi) => String(pi?.link) === link) || merged;
    for (const bo of sourceInit.businessObjectives || []) {
        const issueKey = String(bo?.issueKey || '');
        if (!issueKey) continue;
        const targetReleaseId = releaseIdForFixedVersionName(
            stripped,
            (bo as { fixedVersionName?: string | null }).fixedVersionName,
        );
        if (!targetReleaseId) continue;
        ops.push({
            type: 'roadmap.setFrSelection',
            epicLink: link,
            issueKey,
            planningItemType: bo.planningItemType || 'featureRequest',
            targetReleaseId,
        });
    }

    if (ops.length === 1) return ops;
    return [{ type: 'collab.batch', ops }];
}

const PLAN_PATCH_KEYS = ['year', 'firstweek', 'weeks', 'name', 'releaseId'] as const;

/** Prefer resourcePlan.patch when only scalar plan fields changed. */
export function buildResourcePlanCollabOps(prev: ResourcePlan[], next: ResourcePlan[]): CollabOp[] {
    if (_.isEqual(prev, next)) return [];

    if (prev.length !== next.length) {
        return [{ type: 'resourcePlans.update', resourcePlans: _.cloneDeep(next) }];
    }

    const changedPlans = next.filter((p, i) => !_.isEqual(prev[i], p));
    if (changedPlans.length === 1) {
        const plan = changedPlans[0];
        const old = prev.find((p) => p.id === plan.id) || prev[next.indexOf(plan)];
        if (old && _.isEqual(old.teams, plan.teams)) {
            const patch: Record<string, unknown> = {};
            for (const k of PLAN_PATCH_KEYS) {
                if (!_.isEqual(old[k], plan[k])) patch[k] = plan[k];
            }
            if (Object.keys(patch).length) {
                return [{ type: 'resourcePlan.patch', planId: String(plan.id), patch }];
            }
        }
    }

    return [{ type: 'resourcePlans.update', resourcePlans: _.cloneDeep(next) }];
}

export { planningSelectionId };
