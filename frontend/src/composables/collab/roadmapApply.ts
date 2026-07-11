import type { Release } from '@/classes/businessObjects';
import { cascadePiAfterReleasesUpdate } from '@/composables/collab/piScope';

type RoadmapDoc = { releases: Release[] };

function getReleaseById(state: RoadmapDoc, releaseId: string) {
    return state.releases?.find((r) => String(r.id) === String(releaseId));
}

function findCanonicalPi(state: RoadmapDoc, epicLink: string) {
    const link = String(epicLink);
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === link && !(pi as { _mirrorShell?: boolean })._mirrorShell) return pi;
        }
    }
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === link) return pi;
        }
    }
    return null;
}

function clonePiShell(canonical: Release['initiatives'][0]) {
    return {
        ...canonical,
        deliveredInRelease: false,
        _mirrorShell: true,
        businessObjectives: (canonical.businessObjectives || []).map((bo) => ({
            ...bo,
            deliveredInRelease: false,
            showOnRoadmap: bo.showOnRoadmap ?? false,
        })),
    };
}

function recomputeReleaseEffort(release: Release | undefined) {
    if (!release) return;
    let effort = 0;
    let fEffort = 0;
    let bEffort = 0;
    for (const pi of release.initiatives || []) {
        effort += Number(pi.effort) || 0;
        fEffort += Number(pi.bFrontEnd ?? pi.fEffort) || 0;
        bEffort += Number(pi.bBackEnd ?? pi.bEffort) || 0;
    }
    release.effort = effort;
    release.fEffort = fEffort;
    release.bEffort = bEffort;
}

export function applySetFrSelection(
    state: RoadmapDoc,
    op: {
        epicLink: string;
        issueKey: string;
        planningItemType?: string;
        targetReleaseId: string | null;
    },
) {
    const epicLink = String(op.epicLink);
    const issueKey = String(op.issueKey);
    const type = op.planningItemType || 'featureRequest';
    const targetReleaseId = op.targetReleaseId ? String(op.targetReleaseId) : null;

    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) !== epicLink) continue;
            for (const bo of pi.businessObjectives || []) {
                if (String(bo.issueKey) === issueKey) bo.deliveredInRelease = false;
            }
        }
    }

    if (targetReleaseId) {
        const release = getReleaseById(state, targetReleaseId);
        if (release) {
            let pi = release.initiatives?.find((i) => String(i.link) === epicLink);
            if (!pi) {
                const canonical = findCanonicalPi(state, epicLink);
                if (canonical) {
                    pi = clonePiShell(canonical);
                    release.initiatives = release.initiatives || [];
                    release.initiatives.push(pi);
                }
            }
            if (pi) {
                pi.businessObjectives = pi.businessObjectives || [];
                let bo = pi.businessObjectives.find((b) => String(b.issueKey) === issueKey);
                if (!bo) {
                    const canonical = findCanonicalPi(state, epicLink);
                    const srcBo = canonical?.businessObjectives?.find(
                        (b) => String(b.issueKey) === issueKey,
                    );
                    bo = srcBo
                        ? { ...srcBo, deliveredInRelease: false, showOnRoadmap: false }
                        : {
                            issueKey,
                            summary: issueKey,
                            description: issueKey,
                            marketValue: 0,
                            deliveredInRelease: false,
                            showOnRoadmap: false,
                            initiativeLink: epicLink,
                        };
                    pi.businessObjectives.push(bo);
                }
                bo.deliveredInRelease = true;
                bo.planningItemType = type as never;
                bo.initiativeLink = epicLink;
            }
        }
    }

    cascadePiAfterReleasesUpdate(state.releases?.[0]);
}

export function applyMoveInitiative(
    state: RoadmapDoc,
    op: { initiativeId: string; toReleaseId: string },
) {
    let moved: Release['initiatives'][0] | null = null;
    let fromRelease: Release | undefined;

    for (const release of state.releases || []) {
        const idx = (release.initiatives || []).findIndex((i) => i.id === op.initiativeId);
        if (idx >= 0) {
            moved = release.initiatives![idx];
            fromRelease = release;
            release.initiatives!.splice(idx, 1);
            break;
        }
    }
    if (!moved) return;

    const toRelease = getReleaseById(state, op.toReleaseId);
    if (!toRelease) {
        fromRelease?.initiatives?.push(moved);
        return;
    }

    moved.deliveredInRelease = true;
    toRelease.initiatives = toRelease.initiatives || [];
    const dup = toRelease.initiatives.findIndex((i) => i.id === moved!.id);
    if (dup >= 0) toRelease.initiatives[dup] = moved;
    else toRelease.initiatives.push(moved);

    recomputeReleaseEffort(fromRelease);
    recomputeReleaseEffort(toRelease);
}

export function applyReplaceRelease(
    state: RoadmapDoc,
    op: { releaseId: string; release: Release },
) {
    const releaseId = String(op.releaseId);
    const idx = (state.releases || []).findIndex((r) => String(r.id) === releaseId);
    const existing = idx >= 0 ? state.releases[idx] : undefined;
    const incoming = {
        ...op.release,
        id: releaseId,
        piPlanning: op.release.piPlanning ?? existing?.piPlanning,
    } as Release;

    const countPlaced = (release: Release | undefined) =>
        (release?.initiatives || []).filter(
            (pi) =>
                pi?.link &&
                !pi.candidate &&
                !(pi as { _mirrorShell?: boolean })._mirrorShell &&
                pi.deliveredInRelease === true,
        ).length;

    if (existing && countPlaced(incoming) < countPlaced(existing)) {
        incoming.initiatives = existing.initiatives;
    }

    if (idx >= 0) state.releases[idx] = incoming;
    else state.releases.push(incoming);
    cascadePiAfterReleasesUpdate(state.releases?.[0]);
}

/** Add or merge an FR on every epic copy (re-import of newly linked FRs). */
export function upsertBoOnEpicCopies(
    state: RoadmapDoc,
    epicLink: string,
    bo: Record<string, unknown>,
) {
    const link = String(epicLink);
    const key = String(bo.issueKey || '');
    if (!key) return false;

    let touched = false;
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) !== link) continue;
            pi.businessObjectives = pi.businessObjectives || [];
            const idx = pi.businessObjectives.findIndex((b) => String(b.issueKey) === key);
            if (idx >= 0) {
                Object.assign(pi.businessObjectives[idx], bo);
            } else {
                pi.businessObjectives.push({
                    issueKey: key,
                    summary: String(bo.summary || key),
                    description: String(bo.description || bo.summary || key),
                    marketValue: Number(bo.marketValue) || 0,
                    deliveredInRelease: !!bo.deliveredInRelease,
                    showOnRoadmap: !!bo.showOnRoadmap,
                    initiativeLink: link,
                    ...bo,
                } as (typeof pi.businessObjectives)[0]);
            }
            touched = true;
        }
    }
    return touched;
}
