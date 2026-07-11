import type { Release, ResourcePlan } from '@/classes/businessObjects';
import type { PiPlanningState } from '@/classes/businessObjects';
import { getPlanWeekNumbers } from '@/composables/useCapacity';
import { normalizeFrSprintAssignments } from '@/composables/usePiPlanningSprintAssignments';

function weekKey(w: { year: number; week: number }) {
    return `${w.year}-${w.week}`;
}

export function planWindowChanged(oldPlan: ResourcePlan | null | undefined, newPlan: ResourcePlan | null | undefined) {
    if (!oldPlan || !newPlan) return false;
    return (
        Number(oldPlan.year) !== Number(newPlan.year) ||
        Number(oldPlan.firstweek) !== Number(newPlan.firstweek) ||
        Number(oldPlan.weeks) !== Number(newPlan.weeks)
    );
}

export function realignPiSprintByFr(
    sprintByFr: PiPlanningState['sprintByFr'],
    oldPlan: ResourcePlan,
    newPlan: ResourcePlan,
): void {
    if (!sprintByFr) return;
    const oldWeeks = getPlanWeekNumbers(oldPlan);
    const newWeeks = getPlanWeekNumbers(newPlan);
    if (!oldWeeks.length || !newWeeks.length) return;

    const newIndexByKey = new Map(newWeeks.map((w, i) => [weekKey(w), i]));

    for (const frKey of Object.keys(sprintByFr)) {
        const assignments = normalizeFrSprintAssignments(sprintByFr[frKey], 'weekRange');
        const kept = [];
        for (const a of assignments) {
            const calStart = oldWeeks[a.startWeekIdx];
            const calEnd = oldWeeks[a.endWeekIdx];
            if (!calStart || !calEnd) continue;
            const newStart = newIndexByKey.get(weekKey(calStart));
            const newEnd = newIndexByKey.get(weekKey(calEnd));
            if (newStart == null || newEnd == null) continue;
            kept.push({
                ...a,
                startWeekIdx: Math.min(newStart, newEnd),
                endWeekIdx: Math.max(newStart, newEnd),
            });
        }
        if (kept.length) sprintByFr[frKey] = kept;
        else delete sprintByFr[frKey];
    }
}

export function findPlanForRelease(allPlans: ResourcePlan[], releaseId: string | undefined) {
    if (!releaseId) return undefined;
    return allPlans.find(
        (p) => p.releaseId === releaseId || (p as { release?: { id?: string } }).release?.id === releaseId,
    );
}

export function realignPiForResourcePlanChange(
    releases: Release[],
    resourcePlans: ResourcePlan[],
    oldPlan: ResourcePlan,
    newPlan: ResourcePlan,
): void {
    if (!planWindowChanged(oldPlan, newPlan)) return;
    const r0 = releases[0];
    if (!r0?.piPlanning?.sprintByFr) return;
    realignPiSprintByFr(r0.piPlanning.sprintByFr, oldPlan, newPlan);
}
