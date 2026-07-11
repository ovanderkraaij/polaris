import type {
    PiPlanningFrSprintAssignment,
    PiPlanningWeekEffortEntry,
} from '@/classes/businessObjects';
import { assignmentWeekSpan } from '@/composables/usePiPlanningSprintAssignments';

export function buildEvenWeekEffort(
    feTotal: number,
    beTotal: number,
    span: number,
): PiPlanningWeekEffortEntry[] {
    const safeSpan = Math.max(1, span);
    return Array.from({ length: safeSpan }, () => ({
        fe: Math.round(feTotal / safeSpan),
        be: Math.round(beTotal / safeSpan),
    }));
}

export function weekEffortDiffersFromEven(
    weekEffort: PiPlanningWeekEffortEntry[],
    feTotal: number,
    beTotal: number,
): boolean {
    if (!weekEffort.length) return false;
    const even = buildEvenWeekEffort(feTotal, beTotal, weekEffort.length);
    return weekEffort.some((w, i) => w.fe !== even[i].fe || w.be !== even[i].be);
}

export function hasCustomWeekEffort(
    assignment: PiPlanningFrSprintAssignment | undefined,
): boolean {
    return Boolean(assignment?.weekEffort?.length);
}

export function normalizeWeekEffortEntries(
    raw: unknown,
    span: number,
): PiPlanningWeekEffortEntry[] | undefined {
    if (!Array.isArray(raw) || !span) return undefined;
    const entries = raw.slice(0, span).map((w) => ({
        fe: Math.max(0, Math.round(Number((w as PiPlanningWeekEffortEntry)?.fe) || 0)),
        be: Math.max(0, Math.round(Number((w as PiPlanningWeekEffortEntry)?.be) || 0)),
    }));
    while (entries.length < span) {
        entries.push({ fe: 0, be: 0 });
    }
    return entries;
}

export function plannedEffortForAssignmentWeek(
    assignment: PiPlanningFrSprintAssignment,
    feTotal: number,
    beTotal: number,
    weekIdx: number,
): { fe: number; be: number } {
    if (weekIdx < assignment.startWeekIdx || weekIdx > assignment.endWeekIdx) {
        return { fe: 0, be: 0 };
    }
    const span = assignmentWeekSpan(assignment);
    const offset = weekIdx - assignment.startWeekIdx;
    if (
        assignment.weekEffort?.length === span &&
        hasCustomWeekEffort(assignment)
    ) {
        const w = assignment.weekEffort[offset];
        return {
            fe: Math.max(0, Math.round(Number(w?.fe) || 0)),
            be: Math.max(0, Math.round(Number(w?.be) || 0)),
        };
    }
    return {
        fe: Math.round(feTotal / span),
        be: Math.round(beTotal / span),
    };
}

export function initialWeekEffortForModal(
    assignment: PiPlanningFrSprintAssignment | undefined,
    feTotal: number,
    beTotal: number,
): PiPlanningWeekEffortEntry[] {
    const span = assignment
        ? assignmentWeekSpan(assignment)
        : 1;
    if (
        assignment?.weekEffort?.length === span &&
        hasCustomWeekEffort(assignment)
    ) {
        return assignment.weekEffort.map((w) => ({
            fe: Math.max(0, Math.round(Number(w.fe) || 0)),
            be: Math.max(0, Math.round(Number(w.be) || 0)),
        }));
    }
    return buildEvenWeekEffort(feTotal, beTotal, span);
}
