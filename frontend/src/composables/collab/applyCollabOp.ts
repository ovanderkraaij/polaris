import type { CollabOp } from '@/composables/collab/types';
import { cascadePiAfterReleasesUpdate } from '@/composables/collab/piScope';
import {
    applyMoveInitiative,
    applyReplaceRelease,
    applySetFrSelection,
    upsertBoOnEpicCopies,
} from '@/composables/collab/roadmapApply';
import { findPlanForRelease, realignPiForResourcePlanChange } from '@/composables/collab/piRealign';
import {
    assignFrToTeamWeek,
    setFrTeamWeekRange,
    removeFrFromTeamSprint,
    setWeekEffortForTeam,
} from '@/composables/usePiPlanningSprintAssignments';
import type { PiPlanningState, Release, ResourcePlan } from '@/classes/businessObjects';
import { pickSharedPatch } from '@/constants/PIFieldPolicies';

type RoadmapDocument = {
    releases: Release[];
    resourcePlans: ResourcePlan[];
    teams: unknown[];
    resources: unknown[];
    productManagers: unknown[];
    labels: { items: string[]; lastUpdate: string | Date };
};

function getReleaseById(state: RoadmapDocument, releaseId?: string) {
    if (!releaseId) return state.releases?.[0];
    return state.releases?.find((r) => String(r.id) === String(releaseId));
}

function ensurePi(release: Release | undefined): PiPlanningState {
    if (!release) return { risks: [], objectives: [], confidenceByResource: {}, sprintByFr: {} };
    if (!release.piPlanning) {
        release.piPlanning = { risks: [], objectives: [], confidenceByResource: {}, sprintByFr: {} };
    }
    return release.piPlanning;
}

export function stripPiPlanningFromReleases(releases: Release[]): Release[] {
    return releases.map((r) => {
        const { piPlanning, ...rest } = r as Release & { piPlanning?: PiPlanningState };
        return { ...rest } as Release;
    });
}

export function applyCollabOpToDocument(state: RoadmapDocument, op: CollabOp): void {
    switch (op.type) {
        case 'releases.update': {
            state.releases = mergeReleasesPreservingPi(state.releases, op.releases as Release[]);
            cascadePiAfterReleasesUpdate(state.releases?.[0]);
            break;
        }
        case 'resourcePlans.update': {
            const oldPlans = (state.resourcePlans || []).map((p) => ({ ...p }));
            state.resourcePlans = op.resourcePlans as ResourcePlan[];
            const r0Id = state.releases?.[0]?.id;
            if (r0Id) {
                const oldPlan = findPlanForRelease(oldPlans, r0Id);
                const newPlan = findPlanForRelease(state.resourcePlans, r0Id);
                if (oldPlan && newPlan) {
                    realignPiForResourcePlanChange(state.releases, state.resourcePlans, oldPlan, newPlan);
                }
            }
            break;
        }
        case 'resourcePlan.patch': {
            const plan = state.resourcePlans?.find((p) => String(p.id) === String(op.planId));
            const oldPlan = plan ? { ...plan } : null;
            if (plan && op.patch) Object.assign(plan, op.patch);
            if (plan && oldPlan) {
                realignPiForResourcePlanChange(state.releases, state.resourcePlans, oldPlan, plan);
            }
            break;
        }
        case 'teams.update':
            state.teams = op.teams;
            break;
        case 'resources.update':
            state.resources = op.resources;
            break;
        case 'labels.update':
            state.labels = {
                items: op.labels.items || [],
                lastUpdate: op.labels.lastUpdate,
            };
            break;
        case 'productManagers.update':
            state.productManagers = op.productManagers;
            break;
        case 'bo.patch':
            patchAllBos(state, op.issueKey, op.patch);
            break;
        case 'bo.upsert':
            upsertBoOnEpicCopies(state, op.epicLink, op.bo);
            break;
        case 'epic.patchShared':
            patchAllEpicMirrors(state, op.epicLink, op.patch);
            break;
        case 'initiative.patch':
            patchInitiativeById(state, op.initiativeId, op.patch);
            break;
        case 'pi.replaceState': {
            const release = getReleaseById(state, op.releaseId);
            if (release) release.piPlanning = op.piPlanning as PiPlanningState;
            break;
        }
        case 'pi.unassignFr': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            delete pi.sprintByFr[op.frKey];
            break;
        }
        case 'pi.assignFr': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.sprintByFr) pi.sprintByFr = {};
            assignFrToTeamWeek(pi.sprintByFr, op.frKey, op.teamId, op.weekIdx, {
                sourceTeamId: op.sourceTeamId,
            });
            break;
        }
        case 'pi.setFrWeekRange': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.sprintByFr) pi.sprintByFr = {};
            setFrTeamWeekRange(
                pi.sprintByFr,
                op.frKey,
                op.teamId,
                op.startWeekIdx,
                op.endWeekIdx,
                { clearWeekEffort: op.clearWeekEffort },
            );
            break;
        }
        case 'pi.clearFr': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.sprintByFr) pi.sprintByFr = {};
            removeFrFromTeamSprint(pi.sprintByFr, op.frKey, op.teamId);
            break;
        }
        case 'pi.setWeekEffort': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.sprintByFr) pi.sprintByFr = {};
            setWeekEffortForTeam(pi.sprintByFr, op.frKey, op.teamId, op.weekEffort as never);
            break;
        }
        case 'pi.addRisk': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.risks) pi.risks = [];
            pi.risks.push({
                id: op.id || `risk-${Date.now()}`,
                text: op.text || '',
                teamId: op.teamId,
                roam: op.roam as never,
            });
            break;
        }
        case 'pi.updateRisk': {
            const release = getReleaseById(state, op.releaseId);
            const risk = ensurePi(release).risks?.find((r) => r.id === op.id);
            if (risk) risk.text = op.text;
            break;
        }
        case 'pi.removeRisk': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            pi.risks = (pi.risks || []).filter((r) => r.id !== op.id);
            break;
        }
        case 'pi.setRoam': {
            const release = getReleaseById(state, op.releaseId);
            const risk = ensurePi(release).risks?.find((r) => r.id === op.id);
            if (risk) risk.roam = op.roam as never;
            break;
        }
        case 'pi.addObjective': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.objectives) pi.objectives = [];
            pi.objectives.push({
                id: op.id || `obj-${Date.now()}`,
                text: op.text || '',
                teamId: op.teamId,
                kind: (op.kind || 'committed') as never,
            });
            break;
        }
        case 'pi.updateObjective': {
            const release = getReleaseById(state, op.releaseId);
            const obj = ensurePi(release).objectives?.find((o) => o.id === op.id);
            if (obj) obj.text = op.text;
            break;
        }
        case 'pi.removeObjective': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            pi.objectives = (pi.objectives || []).filter((o) => o.id !== op.id);
            break;
        }
        case 'pi.setConfidence': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            if (!pi.confidenceByResource) pi.confidenceByResource = {};
            pi.confidenceByResource[op.resourceId] = op.vote;
            break;
        }
        case 'roadmap.cascadeUnassignFr': {
            const release = getReleaseById(state, op.releaseId);
            const pi = ensurePi(release);
            delete pi.sprintByFr[op.frKey];
            break;
        }
        case 'roadmap.setFrSelection':
            applySetFrSelection(state, op);
            break;
        case 'roadmap.initiative.move':
            applyMoveInitiative(state, op);
            break;
        case 'roadmap.release.replace':
            applyReplaceRelease(state, { releaseId: op.releaseId, release: op.release as Release });
            break;
        case 'collab.batch':
            for (const sub of op.ops || []) {
                applyCollabOpToDocument(state, sub);
            }
            break;
        default:
            console.warn('[collab] Unknown op', op);
    }
}

function mergeReleasesPreservingPi(existing: Release[], incoming: Release[]): Release[] {
    const piById: Record<string, PiPlanningState> = {};
    for (const r of existing || []) {
        if (r?.id && r.piPlanning) piById[r.id] = r.piPlanning;
    }
    return (incoming || []).map((r) => ({
        ...r,
        piPlanning: piById[r.id] ?? r.piPlanning,
    }));
}

function patchAllBos(state: RoadmapDocument, issueKey: string, patch: Record<string, unknown>) {
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            for (const bo of pi.businessObjectives || []) {
                if (String(bo.issueKey) === String(issueKey)) Object.assign(bo, patch);
            }
        }
    }
}

function patchAllEpicMirrors(state: RoadmapDocument, epicLink: string, patch: Record<string, unknown>) {
    const shared = pickSharedPatch(patch);
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === String(epicLink)) Object.assign(pi, shared);
        }
    }
}

function patchInitiativeById(state: RoadmapDocument, initiativeId: string, patch: Record<string, unknown>) {
    for (const release of state.releases || []) {
        const idx = (release.initiatives || []).findIndex((i) => i.id === initiativeId);
        if (idx !== -1) Object.assign(release.initiatives[idx], patch);
    }
}

export function buildEpicSharedPatch(initiative: Record<string, unknown>) {
    return pickSharedPatch(initiative);
}
