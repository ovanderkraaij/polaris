import type { PiPlanningFrSprintAssignment, PiPlanningState } from '@/classes/businessObjects';
import { WEEKS_PER_SPRINT } from '@/composables/useCapacity';
import { normalizeWeekEffortEntries } from '@/composables/usePiPlanningWeekEffort';

function resolveWeekRange(
    raw: PiPlanningFrSprintAssignment & { sprintIdx?: number },
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): { startWeekIdx: number; endWeekIdx: number } | null {
    if (!raw || typeof raw.teamId !== 'string') return null;

    const start = Number(raw.startWeekIdx);
    const end = Number(raw.endWeekIdx);
    if (Number.isFinite(start) && Number.isFinite(end)) {
        return {
            startWeekIdx: Math.min(start, end),
            endWeekIdx: Math.max(start, end),
        };
    }

    const legacySprint = Number(raw.sprintIdx);
    if (!Number.isFinite(legacySprint)) return null;

    if (sprintIdxUnit === 'week') {
        return { startWeekIdx: legacySprint, endWeekIdx: legacySprint };
    }

    const weekStart = legacySprint * WEEKS_PER_SPRINT;
    return {
        startWeekIdx: weekStart,
        endWeekIdx: weekStart + WEEKS_PER_SPRINT - 1,
    };
}

export function normalizeFrSprintAssignments(
    raw: PiPlanningFrSprintAssignment | PiPlanningFrSprintAssignment[] | number | undefined | null,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): PiPlanningFrSprintAssignment[] {
    if (raw == null) return [];
    if (typeof raw === 'number') return [];

    const normalizeOne = (a: PiPlanningFrSprintAssignment): PiPlanningFrSprintAssignment | null => {
        const range = resolveWeekRange(a, sprintIdxUnit);
        if (!range) return null;
        const span = range.endWeekIdx - range.startWeekIdx + 1;
        const result: PiPlanningFrSprintAssignment = {
            teamId: a.teamId,
            startWeekIdx: range.startWeekIdx,
            endWeekIdx: range.endWeekIdx,
        };
        const weekEffort = normalizeWeekEffortEntries(a.weekEffort, span);
        if (weekEffort) result.weekEffort = weekEffort;
        return result;
    };

    if (Array.isArray(raw)) {
        return raw.map(normalizeOne).filter((a): a is PiPlanningFrSprintAssignment => a != null);
    }
    const one = normalizeOne(raw);
    return one ? [one] : [];
}

export function assignmentWeekSpan(assignment: PiPlanningFrSprintAssignment): number {
    return Math.max(1, assignment.endWeekIdx - assignment.startWeekIdx + 1);
}

export function isWeekInAssignment(
    assignment: PiPlanningFrSprintAssignment,
    weekIdx: number,
): boolean {
    return weekIdx >= assignment.startWeekIdx && weekIdx <= assignment.endWeekIdx;
}

export function getFrAssignmentsForTeam(
    sprintByFr: PiPlanningState['sprintByFr'],
    frKey: string,
    teamId: string,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): PiPlanningFrSprintAssignment | undefined {
    return normalizeFrSprintAssignments(sprintByFr[frKey], sprintIdxUnit).find(
        (a) => a.teamId === teamId,
    );
}

export function countTeamSprintAssignments(
    sprintByFr: PiPlanningState['sprintByFr'],
    teamId: string,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): number {
    let count = 0;
    for (const frKey of Object.keys(sprintByFr || {})) {
        if (
            normalizeFrSprintAssignments(sprintByFr[frKey], sprintIdxUnit).some(
                (a) => a.teamId === teamId,
            )
        ) {
            count += 1;
        }
    }
    return count;
}

export type AssignFrWeekOpts = {
    /** Team the FR was dragged from (bar drag only). */
    sourceTeamId?: string;
};

/** Place or move FR on a plan week. Same-team move preserves bar span and week effort. */
export function assignFrToTeamWeek(
    sprintByFr: PiPlanningState['sprintByFr'],
    frKey: string,
    teamId: string,
    weekIdx: number,
    opts?: AssignFrWeekOpts,
): boolean {
    const existing = getFrAssignmentsForTeam(sprintByFr, frKey, teamId);
    if (existing && (!opts?.sourceTeamId || opts.sourceTeamId === teamId)) {
        const span = assignmentWeekSpan(existing) - 1;
        return setFrTeamWeekRange(sprintByFr, frKey, teamId, weekIdx, weekIdx + span, {
            clearWeekEffort: false,
        });
    }
    return setFrTeamWeekRange(sprintByFr, frKey, teamId, weekIdx, weekIdx, {
        clearWeekEffort: true,
    });
}

export type SetFrWeekRangeOpts = {
    /** When false, keep weekEffort on range change (bar move). Default true (resize / new). */
    clearWeekEffort?: boolean;
};

/** Add or update week-range assignment. Returns false if unchanged. */
export function setFrTeamWeekRange(
    sprintByFr: PiPlanningState['sprintByFr'],
    frKey: string,
    teamId: string,
    startWeekIdx: number,
    endWeekIdx: number,
    opts?: SetFrWeekRangeOpts,
): boolean {
    const start = Math.min(startWeekIdx, endWeekIdx);
    const end = Math.max(startWeekIdx, endWeekIdx);
    const assignments = normalizeFrSprintAssignments(sprintByFr[frKey]);
    const existing = assignments.find((a) => a.teamId === teamId);
    const rangeChanged =
        !existing || existing.startWeekIdx !== start || existing.endWeekIdx !== end;
    if (!rangeChanged) return false;

    const clearWeekEffort = opts?.clearWeekEffort !== false;
    if (existing) {
        existing.startWeekIdx = start;
        existing.endWeekIdx = end;
        delete (existing as PiPlanningFrSprintAssignment & { sprintIdx?: number }).sprintIdx;
        if (clearWeekEffort) delete existing.weekEffort;
    } else {
        assignments.push({ teamId, startWeekIdx: start, endWeekIdx: end });
    }
    sprintByFr[frKey] = assignments;
    return true;
}

export function setWeekEffortForTeam(
    sprintByFr: PiPlanningState['sprintByFr'],
    frKey: string,
    teamId: string,
    weekEffort: PiPlanningFrSprintAssignment['weekEffort'] | undefined,
): boolean {
    const assignments = normalizeFrSprintAssignments(sprintByFr[frKey]);
    const existing = assignments.find((a) => a.teamId === teamId);
    if (!existing) return false;

    if (!weekEffort?.length) {
        if (!existing.weekEffort) return false;
        delete existing.weekEffort;
        sprintByFr[frKey] = assignments;
        return true;
    }

    const span = assignmentWeekSpan(existing);
    const normalized = normalizeWeekEffortEntries(weekEffort, span);
    if (!normalized) return false;

    existing.weekEffort = normalized;
    sprintByFr[frKey] = assignments;
    return true;
}

export function removeFrFromTeamSprint(
    sprintByFr: PiPlanningState['sprintByFr'],
    frKey: string,
    teamId: string,
): void {
    const filtered = normalizeFrSprintAssignments(sprintByFr[frKey]).filter(
        (a) => a.teamId !== teamId,
    );
    if (filtered.length) sprintByFr[frKey] = filtered;
    else delete sprintByFr[frKey];
}
