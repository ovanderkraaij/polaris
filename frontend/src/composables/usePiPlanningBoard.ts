import { computed, type Ref } from 'vue';
import type {
    Initiative,
    PiPlanningFrSprintAssignment,
    PiPlanningObjective,
    PiPlanningObjectiveKind,
    PiPlanningRisk,
    PiPlanningRoamStatus,
    PiPlanningState,
    Release,
    Resource,
    ResourcePlan,
    Team,
} from '@/classes/businessObjects';
import {
    calculateTeamTotal,
    findPlanForRelease,
    getPlanSprintColumns,
    getPlanWeekColumns,
} from '@/composables/useCapacity';
import { normalizeFrSprintAssignments } from '@/composables/usePiPlanningSprintAssignments';
import { planningSelectionId } from '@/composables/usePlanningItems';
import {
    PLANNING_EPIC_COLOR,
    PLANNING_FR_COLOR,
    teamPlanningRowStyle,
    resourcePlanningRowStyle,
} from '@/constants/planningItemColors';

export const PI_PLANNING_COLUMNS = [
    { id: 'backlog' as const, label: 'Backlog', shortLabel: 'Backlog' },
    { id: 'team' as const, label: 'Team', shortLabel: 'Team' },
    { id: 'sprints' as const, label: 'Sprint', shortLabel: 'Sprint' },
    { id: 'objectives' as const, label: 'Commitments', shortLabel: 'Commitments' },
    { id: 'risks' as const, label: 'Risks', shortLabel: 'Risks' },
    { id: 'confidence' as const, label: 'Vote', shortLabel: 'Vote' },
];

export const ROAM_QUADRANTS: Array<{
    id: PiPlanningRoamStatus;
    label: string;
    shortLabel: string;
    bgClass: string;
    borderClass: string;
}> = [
    { id: 'resolved', label: 'Resolved', shortLabel: 'R', bgClass: 'bg-emerald-50', borderClass: 'border-emerald-200' },
    { id: 'owned', label: 'Owned', shortLabel: 'O', bgClass: 'bg-amber-50', borderClass: 'border-amber-200' },
    { id: 'accepted', label: 'Accepted', shortLabel: 'A', bgClass: 'bg-rose-50', borderClass: 'border-rose-200' },
    { id: 'mitigated', label: 'Mitigated', shortLabel: 'M', bgClass: 'bg-sky-50', borderClass: 'border-sky-200' },
];

/** Visual tokens for risk pills/cards — aligned with common ROAM color conventions. */
export type RoamRiskVisualStyle = {
    cardBg: string;
    cardBorder: string;
    teamTagBg: string;
    teamTagText: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
};

const ROAM_INBOX_VISUAL: RoamRiskVisualStyle = {
    cardBg: 'bg-amber-50',
    cardBorder: 'border-amber-200',
    teamTagBg: 'bg-amber-100/80',
    teamTagText: 'text-amber-800/80',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-800',
    badgeBorder: 'border-amber-200',
};

const ROAM_STATUS_VISUAL: Record<PiPlanningRoamStatus, RoamRiskVisualStyle> = {
    resolved: {
        cardBg: 'bg-emerald-50',
        cardBorder: 'border-emerald-200',
        teamTagBg: 'bg-emerald-100/80',
        teamTagText: 'text-emerald-800',
        badgeBg: 'bg-emerald-100',
        badgeText: 'text-emerald-800',
        badgeBorder: 'border-emerald-200',
    },
    owned: {
        cardBg: 'bg-amber-50',
        cardBorder: 'border-amber-200',
        teamTagBg: 'bg-amber-100/80',
        teamTagText: 'text-amber-900',
        badgeBg: 'bg-amber-100',
        badgeText: 'text-amber-900',
        badgeBorder: 'border-amber-200',
    },
    accepted: {
        cardBg: 'bg-rose-50',
        cardBorder: 'border-rose-200',
        teamTagBg: 'bg-rose-100/80',
        teamTagText: 'text-rose-900',
        badgeBg: 'bg-rose-100',
        badgeText: 'text-rose-900',
        badgeBorder: 'border-rose-200',
    },
    mitigated: {
        cardBg: 'bg-sky-50',
        cardBorder: 'border-sky-200',
        teamTagBg: 'bg-sky-100/80',
        teamTagText: 'text-sky-900',
        badgeBg: 'bg-sky-100',
        badgeText: 'text-sky-900',
        badgeBorder: 'border-sky-200',
    },
};

/** Neutral chip on the ROAM board — quadrant/inbox carry status color. */
export const ROAM_BOARD_CHIP_STYLE: RoamRiskVisualStyle = {
    cardBg: 'bg-gray-50',
    cardBorder: 'border-gray-200',
    teamTagBg: 'bg-gray-100',
    teamTagText: 'text-gray-600',
    badgeBg: 'bg-gray-100',
    badgeText: 'text-gray-600',
    badgeBorder: 'border-gray-200',
};

export function roamRiskStyle(roam?: PiPlanningRoamStatus | null): RoamRiskVisualStyle {
    if (!roam) return ROAM_INBOX_VISUAL;
    return ROAM_STATUS_VISUAL[roam];
}

export const DEFAULT_PI_COLUMN_WIDTH: Record<string, number> = {
    backlog: 480,
    team: 272,
    sprints: 640,
    objectives: 220,
    risks: 220,
    confidence: 272,
};

export const MIN_PI_COLUMN_WIDTH = 120;
/** Default max for most PI grid columns (px). */
export const MAX_PI_COLUMN_WIDTH = 720;
/** Sprint week canvas needs much more horizontal room than other columns. */
export const MAX_PI_SPRINTS_COLUMN_WIDTH = 3200;

export function maxPiColumnWidth(columnId: string): number {
    return columnId === 'sprints' ? MAX_PI_SPRINTS_COLUMN_WIDTH : MAX_PI_COLUMN_WIDTH;
}

export const DEFAULT_PI_BOARD_HEIGHT = 520;
export const MIN_PI_BOARD_HEIGHT = 240;
export const MAX_PI_BOARD_HEIGHT = 1400;

export const DEFAULT_ROAM_INBOX_WIDTH = 280;
export const MIN_ROAM_INBOX_WIDTH = 120;
export const MAX_ROAM_INBOX_WIDTH = 720;
export const DEFAULT_ROAM_BOARD_HEIGHT = 320;
export const MIN_ROAM_BOARD_HEIGHT = 200;
export const MAX_ROAM_BOARD_HEIGHT = 720;

export const DEFAULT_PI_DEPS_TIMELINE_HEIGHT = 260;
export const MIN_PI_DEPS_TIMELINE_HEIGHT = 140;
export const MAX_PI_DEPS_TIMELINE_HEIGHT = 520;

export const DEFAULT_PI_DEPS_LABEL_WIDTH = 220;
export const MIN_PI_DEPS_LABEL_WIDTH = 120;
export const MAX_PI_DEPS_LABEL_WIDTH = 480;

/** 0 = auto-fill available chart pane width. */
export const DEFAULT_PI_DEPS_CHART_WIDTH = 0;
export const MIN_PI_DEPS_CHART_WIDTH = 200;
export const MAX_PI_DEPS_CHART_WIDTH = 2400;
export const MIN_PI_DEPS_WEEK_COL_WIDTH = 28;

export function teamDisplayLabel(team: Team): string {
    return String((team as Team & { label?: string }).label || team.name || team.value || team.abb || team.id);
}

export function teamPlanKey(team: Team): string {
    return String(team.abb || (team as Team & { label?: string }).label || team.id);
}

export function teamFeBeTotals(plan: ResourcePlan | undefined, team: Team): { fe: number; be: number } {
    if (!plan) return { fe: 0, be: 0 };
    const key = teamPlanKey(team);
    return {
        fe: calculateTeamTotal(plan, key, 'frontEnd'),
        be: calculateTeamTotal(plan, key, 'backEnd'),
    };
}

export function confidenceLabel(vote: number): string {
    switch (vote) {
        case 5: return 'Very high confidence';
        case 4: return 'High confidence';
        case 3: return 'Moderate confidence';
        case 2: return 'Low confidence';
        case 1: return 'Very low confidence';
        default: return '';
    }
}

export type ConfidenceVote = 1 | 2 | 3 | 4 | 5;

export type ConfidenceVoteVisualStyle = {
    bg: string;
    bgMuted: string;
    text: string;
    textMuted: string;
    border: string;
};

const CONFIDENCE_VOTE_STYLES: Record<ConfidenceVote, ConfidenceVoteVisualStyle> = {
    5: {
        bg: '#15803d',
        bgMuted: '#dcfce7',
        text: '#ffffff',
        textMuted: '#166534',
        border: '#86efac',
    },
    4: {
        bg: '#16a34a',
        bgMuted: '#ecfccb',
        text: '#ffffff',
        textMuted: '#3f6212',
        border: '#bef264',
    },
    3: {
        bg: '#ca8a04',
        bgMuted: '#fef9c3',
        text: '#ffffff',
        textMuted: '#a16207',
        border: '#fde047',
    },
    2: {
        bg: '#ea580c',
        bgMuted: '#ffedd5',
        text: '#ffffff',
        textMuted: '#c2410c',
        border: '#fdba74',
    },
    1: {
        bg: '#dc2626',
        bgMuted: '#fee2e2',
        text: '#ffffff',
        textMuted: '#b91c1c',
        border: '#fca5a5',
    },
};

/** Five-step traffic-light palette for Fist-of-Five confidence votes. */
export function confidenceVoteStyle(vote: number): ConfidenceVoteVisualStyle {
    if (vote >= 1 && vote <= 5) {
        return CONFIDENCE_VOTE_STYLES[vote as ConfidenceVote];
    }
    return {
        bg: '#6b7280',
        bgMuted: '#f3f4f6',
        text: '#ffffff',
        textMuted: '#4b5563',
        border: '#d1d5db',
    };
}

/** @deprecated Use confidenceVoteStyle(vote).bg */
export function confidenceColor(vote: number): string {
    return confidenceVoteStyle(vote).bg;
}

export function roamStatusLabel(status: PiPlanningRoamStatus): string {
    return ROAM_QUADRANTS.find((q) => q.id === status)?.label ?? status;
}

export function emptyPiPlanningState(): PiPlanningState {
    return {
        risks: [],
        objectives: [],
        confidenceByResource: {},
        sprintByFr: {},
        sprintIdxUnit: 'weekRange',
    };
}

function dedupeAssignmentsByTeam(
    assignments: PiPlanningFrSprintAssignment[],
): PiPlanningFrSprintAssignment[] {
    const byTeam = new Map<string, PiPlanningFrSprintAssignment>();
    for (const a of assignments) {
        if (!byTeam.has(a.teamId)) byTeam.set(a.teamId, a);
    }
    return [...byTeam.values()];
}

/** Convert legacy sprint/week-index assignments to week ranges. */
export function migratePiPlanningWeekRanges(state: PiPlanningState): void {
    if (state.sprintIdxUnit === 'weekRange') return;

    const unit = state.sprintIdxUnit;
    for (const frKey of Object.keys(state.sprintByFr || {})) {
        const migrated = dedupeAssignmentsByTeam(
            normalizeFrSprintAssignments(state.sprintByFr[frKey], unit),
        );
        if (migrated.length) state.sprintByFr[frKey] = migrated;
        else delete state.sprintByFr[frKey];
    }
    state.sprintIdxUnit = 'weekRange';
}

/** @deprecated Use migratePiPlanningWeekRanges */
export function migratePiPlanningSprintIndices(state: PiPlanningState): void {
    migratePiPlanningWeekRanges(state);
}

function migrateLegacyPiRisks(state: PiPlanningState, preferredTeamId?: string): void {
    const byId = new Map<string, PiPlanningRisk>();
    const fallbackTeam = preferredTeamId || '_unassigned_';

    for (const r of Array.isArray(state.risks) ? state.risks : []) {
        byId.set(r.id, {
            id: r.id,
            text: r.text || '',
            teamId: r.teamId || fallbackTeam,
            roam: r.roam ?? null,
        });
    }

    if (state.risksByTeam && typeof state.risksByTeam === 'object') {
        for (const [teamId, list] of Object.entries(state.risksByTeam)) {
            for (const r of list || []) {
                if (byId.has(r.id)) continue;
                byId.set(r.id, {
                    id: r.id,
                    text: r.text || '',
                    teamId: (r as PiPlanningRisk).teamId || teamId,
                    roam: (r as PiPlanningRisk).roam ?? null,
                });
            }
        }
        delete state.risksByTeam;
    }

    state.risks = [...byId.values()];
}

function ensureObjectivesArray(state: PiPlanningState): void {
    if (!Array.isArray(state.objectives)) state.objectives = [];
}

export function getResourceConfidence(state: PiPlanningState, resourceId: string): number | undefined {
    return state.confidenceByResource?.[resourceId];
}

export function setResourceConfidence(state: PiPlanningState, resourceId: string, vote: number): void {
    if (!state.confidenceByResource) state.confidenceByResource = {};
    if (state.confidenceByResource[resourceId] === vote) {
        delete state.confidenceByResource[resourceId];
    } else {
        state.confidenceByResource[resourceId] = vote;
    }
}

export function ensurePiPlanningState(
    release: Release | undefined,
    opts?: { preferredTeamId?: string },
): PiPlanningState {
    if (!release) return emptyPiPlanningState();
    if (!release.piPlanning) {
        release.piPlanning = emptyPiPlanningState();
    }
    const state = release.piPlanning;
    if (!state.sprintByFr) {
        state.sprintByFr = {};
    }
    migratePiPlanningWeekRanges(state);
    migrateLegacyPiRisks(state, opts?.preferredTeamId);
    if (!Array.isArray(state.risks)) state.risks = [];
    ensureObjectivesArray(state);
    if (!state.confidenceByResource) state.confidenceByResource = {};
    return state;
}

export function getAllRisks(state: PiPlanningState): PiPlanningRisk[] {
    return state.risks || [];
}

export function findRiskById(state: PiPlanningState, id: string): PiPlanningRisk | undefined {
    return getAllRisks(state).find((r) => r.id === id);
}

export function getTeamRisks(state: PiPlanningState, teamId: string): PiPlanningRisk[] {
    return getAllRisks(state).filter((r) => r.teamId === teamId);
}

export function getRoamInboxRisks(state: PiPlanningState): PiPlanningRisk[] {
    return getAllRisks(state).filter((r) => !r.roam);
}

export function getRoamQuadrantRisks(
    state: PiPlanningState,
    status: PiPlanningRoamStatus,
): PiPlanningRisk[] {
    return getAllRisks(state).filter((r) => r.roam === status);
}

export function addTeamRisk(state: PiPlanningState, teamId: string): PiPlanningRisk {
    if (!Array.isArray(state.risks)) state.risks = [];
    const risk: PiPlanningRisk = {
        id: `risk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: '',
        teamId,
        roam: null,
    };
    state.risks.push(risk);
    return risk;
}

export function updateRiskText(state: PiPlanningState, id: string, text: string): void {
    const risk = findRiskById(state, id);
    if (risk) risk.text = text;
}

export function removeRisk(state: PiPlanningState, id: string): void {
    state.risks = getAllRisks(state).filter((r) => r.id !== id);
}

export function setRiskRoam(
    state: PiPlanningState,
    id: string,
    roam: PiPlanningRoamStatus | null,
): void {
    const risk = findRiskById(state, id);
    if (!risk) return;
    risk.roam = roam;
}

export function getTeamObjectives(
    state: PiPlanningState,
    teamId: string,
    kind?: PiPlanningObjectiveKind,
): PiPlanningObjective[] {
    const rows = state.objectives || [];
    return rows.filter(
        (o) => o.teamId === teamId && (kind == null || o.kind === kind),
    );
}

export function addTeamObjective(
    state: PiPlanningState,
    teamId: string,
    kind: PiPlanningObjectiveKind,
): PiPlanningObjective {
    ensureObjectivesArray(state);
    const obj: PiPlanningObjective = {
        id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: '',
        teamId,
        kind,
    };
    state.objectives.push(obj);
    return obj;
}

export function updateObjectiveText(state: PiPlanningState, id: string, text: string): void {
    const obj = (state.objectives || []).find((o) => o.id === id);
    if (obj) obj.text = text;
}

export function removeObjective(state: PiPlanningState, id: string): void {
    state.objectives = (state.objectives || []).filter((o) => o.id !== id);
}

/** @deprecated Use updateRiskText */
export function updateTeamRisk(state: PiPlanningState, _teamId: string, id: string, text: string): void {
    updateRiskText(state, id, text);
}

/** @deprecated Use removeRisk */
export function removeTeamRisk(state: PiPlanningState, _teamId: string, id: string): void {
    removeRisk(state, id);
}

export type BacklogEpicRow = {
    epic: Initiative;
    featureRequests: Initiative['businessObjectives'];
};

export function buildBacklogRows(release: Release | undefined): BacklogEpicRow[] {
    if (!release) return [];
    return (release.initiatives || [])
        .filter((epic) => !epic._mirrorShell)
        .map((epic) => ({
            epic,
            featureRequests: epic.businessObjectives || [],
        }));
}

export function usePiPlanningBoard(
    releases: Ref<Release[]>,
    resourcePlans: Ref<ResourcePlan[]>,
) {
    const focusRelease = computed(() => releases.value[0]);

    const resourcePlan = computed(() =>
        findPlanForRelease(resourcePlans.value, focusRelease.value, focusRelease.value?.id)
    );

    const sprintColumns = computed(() => getPlanSprintColumns(resourcePlan.value));

    const planWeekColumns = computed(() => getPlanWeekColumns(resourcePlan.value));

    const planTeams = computed(() => resourcePlan.value?.teams ?? []);

    const allPlanResources = computed(() => {
        const out: Array<{ team: Team; resource: Resource }> = [];
        for (const team of planTeams.value) {
            for (const resource of team.resources || []) {
                out.push({ team, resource });
            }
        }
        return out;
    });

    return {
        focusRelease,
        resourcePlan,
        sprintColumns,
        planWeekColumns,
        planTeams,
        allPlanResources,
        buildBacklogRows: () => buildBacklogRows(focusRelease.value),
        epicColor: PLANNING_EPIC_COLOR,
        frColor: PLANNING_FR_COLOR,
        teamStyle: teamPlanningRowStyle,
        resourceStyle: resourcePlanningRowStyle,
        itemKey: planningSelectionId,
    };
}
