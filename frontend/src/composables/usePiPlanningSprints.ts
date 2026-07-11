import type { PiPlanningFrSprintAssignment, PiPlanningState, Release, ResourcePlan, Team } from '@/classes/businessObjects';
import type { PiPlanWeekColumn } from '@/composables/useCapacity';
import { teamNetCapacityForPlanWeeks } from '@/composables/useCapacity';
import { getBoThemes } from '@/composables/useBusinessObjectives';
import { planningSelectionId } from '@/composables/usePlanningItems';
import {
    assignmentWeekSpan,
    normalizeFrSprintAssignments,
} from '@/composables/usePiPlanningSprintAssignments';
import {
    hasCustomWeekEffort,
    plannedEffortForAssignmentWeek,
} from '@/composables/usePiPlanningWeekEffort';

export type SprintBoardRow = {
    frKey: string;
    bo: Record<string, unknown>;
    startWeekIdx: number;
    endWeekIdx: number;
    hasCustomDistribution: boolean;
    businessValue: number;
    themeValues: string[];
    programValues: string[];
};

type TeamAssignment = {
    frKey: string;
    bo: Record<string, unknown>;
    assignment: PiPlanningFrSprintAssignment;
    startWeekIdx: number;
    endWeekIdx: number;
    businessValue: number;
    themeValues: string[];
    programValues: string[];
};

function businessValueOf(bo: Record<string, unknown>): number {
    return Number(bo.marketValue ?? bo.businessValue) || 0;
}

function frTitle(bo: Record<string, unknown>): string {
    return String(bo.summary || bo.rTitle || bo.rSummary || '');
}

export { frTitle as sprintFrTitle, businessValueOf as sprintFrBusinessValue };

function themeValuesOf(bo: Record<string, unknown>, parentThemes: string[]): string[] {
    return getBoThemes({ ...bo, parentThemes });
}

function programValuesOf(epic: { domains?: unknown[] }): string[] {
    if (!Array.isArray(epic.domains)) return [];
    return epic.domains
        .map((d) => (typeof d === 'string' ? d : (d as { value?: string })?.value))
        .filter((v): v is string => Boolean(v));
}

function collectTeamAssignments(
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    teamId: string,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): TeamAssignment[] {
    if (!teamId || !release) return [];
    const items: TeamAssignment[] = [];

    for (const epic of release.initiatives || []) {
        if (epic._mirrorShell) continue;
        const epicLink = String(epic.link || '');
        const parentThemes = (Array.isArray(epic.themes) ? epic.themes : [])
            .map((t) => (typeof t === 'string' ? t : (t as { value?: string })?.value))
            .filter((v): v is string => Boolean(v));
        const programValues = programValuesOf(epic);

        for (const bo of epic.businessObjectives || []) {
            const frKey = planningSelectionId(
                epicLink,
                (bo.planningItemType as 'featureRequest' | 'issue') || 'featureRequest',
                bo.issueKey,
            );
            for (const assignment of normalizeFrSprintAssignments(
                sprintByFr[frKey],
                sprintIdxUnit,
            )) {
                if (assignment.teamId !== teamId) continue;
                const row = bo as Record<string, unknown>;
                items.push({
                    frKey,
                    bo: row,
                    assignment,
                    startWeekIdx: assignment.startWeekIdx,
                    endWeekIdx: assignment.endWeekIdx,
                    businessValue: businessValueOf(row),
                    themeValues: themeValuesOf(row, parentThemes),
                    programValues,
                });
            }
        }
    }

    return items;
}

export function buildSprintBoardRowsForTeam(
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    teamId: string,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): SprintBoardRow[] {
    const items = collectTeamAssignments(release, sprintByFr, teamId, sprintIdxUnit);
    items.sort((a, b) => {
        if (a.startWeekIdx !== b.startWeekIdx) return a.startWeekIdx - b.startWeekIdx;
        if (a.endWeekIdx !== b.endWeekIdx) return a.endWeekIdx - b.endWeekIdx;
        return b.businessValue - a.businessValue;
    });
    return items.map((item) => ({
        frKey: item.frKey,
        bo: item.bo,
        startWeekIdx: item.startWeekIdx,
        endWeekIdx: item.endWeekIdx,
        hasCustomDistribution: hasCustomWeekEffort(item.assignment),
        businessValue: item.businessValue,
        themeValues: item.themeValues,
        programValues: item.programValues,
    }));
}

/** @deprecated Use buildSprintBoardRowsForTeam */
export function buildSprintBoardForTeam(
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    teamId: string,
): SprintBoardRow[] {
    return buildSprintBoardRowsForTeam(release, sprintByFr, teamId);
}

export type WeekCapacityBalance = {
    weekIdx: number;
    fe: number;
    be: number;
};

function effortOf(bo: Record<string, unknown>): { fe: number; be: number } {
    return {
        fe: Number(bo.bFrontEnd) || 0,
        be: Number(bo.bBackEnd) || 0,
    };
}

function teamWeekPlannedEffort(
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    teamId: string,
    weekIdx: number,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): { fe: number; be: number } {
    let fe = 0;
    let be = 0;
    for (const item of collectTeamAssignments(release, sprintByFr, teamId, sprintIdxUnit)) {
        const e = effortOf(item.bo);
        const planned = plannedEffortForAssignmentWeek(
            item.assignment,
            e.fe,
            e.be,
            weekIdx,
        );
        fe += planned.fe;
        be += planned.be;
    }
    return { fe: Math.round(fe), be: Math.round(be) };
}

/** Remaining net capacity per plan week (capacity − evenly spread FR effort). */
export function buildWeekCapacityBalancesForTeam(
    plan: ResourcePlan | undefined,
    team: Team,
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    planWeeks: PiPlanWeekColumn[],
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): WeekCapacityBalance[] {
    return planWeeks.map((w) => {
        const cap = plan
            ? teamNetCapacityForPlanWeeks(plan, team, [{ year: w.year, week: w.week }])
            : { fe: 0, be: 0 };
        const planned = teamWeekPlannedEffort(
            release,
            sprintByFr,
            team.id,
            w.weekIdx,
            sprintIdxUnit,
        );
        return {
            weekIdx: w.weekIdx,
            fe: cap.fe - planned.fe,
            be: cap.be - planned.be,
        };
    });
}

/** @deprecated Use buildWeekCapacityBalancesForTeam */
export type SprintCapacityBalance = WeekCapacityBalance & { sprintIdx: number };

export function buildSprintCapacityBalancesForTeam(
    plan: ResourcePlan | undefined,
    team: Team,
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    planWeeks: PiPlanWeekColumn[],
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): WeekCapacityBalance[] {
    return buildWeekCapacityBalancesForTeam(
        plan,
        team,
        release,
        sprintByFr,
        planWeeks,
        sprintIdxUnit,
    );
}

export { assignmentWeekSpan };
