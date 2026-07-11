const {
    assignFrToTeamWeek,
    setFrTeamWeekRange,
    removeFrFromTeamSprint,
    unassignFrAllTeams,
    setWeekEffortForTeam,
} = require('./piSprint');
const { cascadePiAfterReleasesUpdate } = require('./piScope');
const { setFrSelection, moveInitiative, replaceRelease } = require('./roadmapOps');
const { realignPiForResourcePlanChange } = require('./piRealign');

const SHARED_EPIC_KEYS = new Set([
    'marketValue', 'candidate', 'themes', 'drivers', 'teams',
    'budgetId', 'budgetIndex', 'pitch', 'bc', 'domains',
    'budget', 'spent', 'status', 'statusIndex',
    'dependencies', 'dependency_visible', 'timeSpent',
]);

function emptyPiPlanningState() {
    return {
        risks: [],
        objectives: [],
        confidenceByResource: {},
        sprintByFr: {},
        sprintIdxUnit: 'weekRange',
    };
}

function getReleaseById(state, releaseId) {
    return (state.releases || []).find((r) => String(r.id) === String(releaseId));
}

function getFocusRelease(state) {
    return state.releases?.[0];
}

function ensurePiPlanning(release) {
    if (!release) return emptyPiPlanningState();
    if (!release.piPlanning) {
        release.piPlanning = emptyPiPlanningState();
    }
    if (!release.piPlanning.sprintByFr) release.piPlanning.sprintByFr = {};
    if (!Array.isArray(release.piPlanning.risks)) release.piPlanning.risks = [];
    if (!Array.isArray(release.piPlanning.objectives)) release.piPlanning.objectives = [];
    if (!release.piPlanning.confidenceByResource) {
        release.piPlanning.confidenceByResource = {};
    }
    return release.piPlanning;
}

function preservePiPlanningOnReleases(state, incomingReleases) {
    const piById = {};
    for (const r of state.releases || []) {
        if (r?.id && r.piPlanning) piById[r.id] = r.piPlanning;
    }
    return (incomingReleases || []).map((r) => ({
        ...r,
        piPlanning: piById[r.id] ?? r.piPlanning ?? undefined,
    }));
}

function patchAllBos(state, issueKey, patch) {
    const key = String(issueKey);
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            for (const bo of pi.businessObjectives || []) {
                if (String(bo.issueKey) === key) {
                    Object.assign(bo, patch);
                }
            }
        }
    }
}

/** Add or merge an FR row on every epic copy (re-import of new linked FRs). */
function upsertBoOnEpicCopies(state, epicLink, bo) {
    const link = String(epicLink);
    const key = String(bo?.issueKey || '');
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
                    summary: bo.summary || key,
                    description: bo.description || bo.summary || key,
                    marketValue: Number(bo.marketValue) || 0,
                    deliveredInRelease: !!bo.deliveredInRelease,
                    showOnRoadmap: !!bo.showOnRoadmap,
                    initiativeLink: link,
                    ...bo,
                });
            }
            touched = true;
        }
    }
    return touched;
}

function patchAllEpicMirrors(state, epicLink, patch) {
    const link = String(epicLink);
    const shared = {};
    for (const k of Object.keys(patch)) {
        if (SHARED_EPIC_KEYS.has(k)) shared[k] = patch[k];
    }
    if (!Object.keys(shared).length) return;
    for (const release of state.releases || []) {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) === link) Object.assign(pi, shared);
        }
    }
}

function patchInitiativeById(state, initiativeId, patch) {
    for (const release of state.releases || []) {
        const idx = (release.initiatives || []).findIndex((i) => i.id === initiativeId);
        if (idx !== -1) {
            Object.assign(release.initiatives[idx], patch);
            return true;
        }
    }
    return false;
}

function cascadeUnassignFr(state, releaseId, frKey) {
    const release = getReleaseById(state, releaseId) || getFocusRelease(state);
    if (!release?.piPlanning?.sprintByFr) return [];
    if (!release.piPlanning.sprintByFr[frKey]) return [];
    unassignFrAllTeams(release.piPlanning.sprintByFr, frKey);
    return [{ type: 'pi.unassignFr', releaseId: release.id, frKey }];
}

/**
 * Apply one op to in-memory state. Returns list of cascade ops (already applied).
 */
function applyOp(state, op) {
    const type = op.type;
    const cascades = [];

    switch (type) {
        case 'releases.update': {
            state.releases = preservePiPlanningOnReleases(state, op.releases);
            cascadePiAfterReleasesUpdate(getFocusRelease(state));
            break;
        }
        case 'resourcePlans.update': {
            const oldPlans = (state.resourcePlans || []).map((p) => ({ ...p }));
            state.resourcePlans = op.resourcePlans || [];
            const r0Id = state.releases?.[0]?.id;
            if (r0Id) {
                const oldPlan = oldPlans.find(
                    (p) =>
                        p?.releaseId === r0Id ||
                        p?.release?.id === r0Id,
                );
                const newPlan = (state.resourcePlans || []).find(
                    (p) =>
                        p?.releaseId === r0Id ||
                        p?.release?.id === r0Id,
                );
                if (oldPlan && newPlan) {
                    realignPiForResourcePlanChange(state, oldPlan, newPlan);
                }
            }
            break;
        }
        case 'resourcePlan.patch': {
            const plan = (state.resourcePlans || []).find((p) => String(p.id) === String(op.planId));
            const oldPlan = plan ? { ...plan } : null;
            if (plan && op.patch) Object.assign(plan, op.patch);
            if (plan && oldPlan) realignPiForResourcePlanChange(state, oldPlan, plan);
            break;
        }
        case 'teams.update':
            state.teams = op.teams || [];
            break;
        case 'resources.update':
            state.resources = op.resources || [];
            break;
        case 'labels.update':
            state.labels = op.labels || { items: [], lastUpdate: new Date(0).toISOString() };
            break;
        case 'productManagers.update':
            state.productManagers = op.productManagers || [];
            break;
        case 'bo.patch':
            patchAllBos(state, op.issueKey, op.patch || {});
            break;
        case 'bo.upsert':
            upsertBoOnEpicCopies(state, op.epicLink, op.bo || {});
            break;
        case 'epic.patchShared':
            patchAllEpicMirrors(state, op.epicLink, op.patch || {});
            break;
        case 'initiative.patch':
            patchInitiativeById(state, op.initiativeId, op.patch || {});
            break;
        case 'pi.replaceState': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            if (release) {
                release.piPlanning = op.piPlanning || emptyPiPlanningState();
            }
            break;
        }
        case 'pi.unassignFr': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            unassignFrAllTeams(pi.sprintByFr, op.frKey);
            break;
        }
        case 'pi.assignFr': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            assignFrToTeamWeek(pi.sprintByFr, op.frKey, op.teamId, op.weekIdx, {
                sourceTeamId: op.sourceTeamId,
            });
            break;
        }
        case 'pi.setFrWeekRange': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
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
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            removeFrFromTeamSprint(pi.sprintByFr, op.frKey, op.teamId);
            break;
        }
        case 'pi.setWeekEffort': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            setWeekEffortForTeam(pi.sprintByFr, op.frKey, op.teamId, op.weekEffort);
            break;
        }
        case 'pi.addRisk': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            pi.risks.push({
                id: op.id || `risk-${Date.now()}`,
                text: op.text || '',
                teamId: op.teamId,
                roam: op.roam ?? null,
            });
            break;
        }
        case 'pi.updateRisk': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            const risk = (pi.risks || []).find((r) => r.id === op.id);
            if (risk && op.text !== undefined) risk.text = op.text;
            break;
        }
        case 'pi.removeRisk': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            pi.risks = (pi.risks || []).filter((r) => r.id !== op.id);
            break;
        }
        case 'pi.setRoam': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            const risk = (pi.risks || []).find((r) => r.id === op.id);
            if (risk) risk.roam = op.roam ?? null;
            break;
        }
        case 'pi.addObjective': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            pi.objectives.push({
                id: op.id || `obj-${Date.now()}`,
                text: op.text || '',
                teamId: op.teamId,
                kind: op.kind || 'committed',
            });
            break;
        }
        case 'pi.updateObjective': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            const obj = (pi.objectives || []).find((o) => o.id === op.id);
            if (obj && op.text !== undefined) obj.text = op.text;
            break;
        }
        case 'pi.removeObjective': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            pi.objectives = (pi.objectives || []).filter((o) => o.id !== op.id);
            break;
        }
        case 'pi.setConfidence': {
            const release = getReleaseById(state, op.releaseId) || getFocusRelease(state);
            const pi = ensurePiPlanning(release);
            pi.confidenceByResource[op.resourceId] = op.vote;
            break;
        }
        case 'roadmap.cascadeUnassignFr': {
            cascadeUnassignFr(state, op.releaseId, op.frKey);
            break;
        }
        case 'roadmap.setFrSelection': {
            setFrSelection(state, op);
            break;
        }
        case 'roadmap.initiative.move': {
            moveInitiative(state, op);
            break;
        }
        case 'roadmap.release.replace': {
            replaceRelease(state, op);
            break;
        }
        case 'collab.batch': {
            for (const sub of op.ops || []) {
                applyOp(state, sub);
            }
            break;
        }
        default:
            throw new Error(`Unknown op type: ${type}`);
    }

    return cascades;
}

module.exports = {
    applyOp,
    preservePiPlanningOnReleases,
    getFocusRelease,
    cascadeUnassignFr,
};
