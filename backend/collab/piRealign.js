/** ISO week helpers for PI realignment (mirrors frontend useCapacity). */

function getWeeksInYear(year) {
    const d = new Date(year, 11, 28);
    const week = getISOWeekNumber(d);
    return week === 1 ? 52 : week;
}

function getISOWeekNumber(date) {
    const target = new Date(date.getTime());
    const dayNr = (target.getDay() + 6) % 7;
    target.setDate(target.getDate() - dayNr + 3);
    const jan4 = new Date(target.getFullYear(), 0, 4);
    const diff = target.getTime() - jan4.getTime();
    return 1 + Math.floor(diff / (7 * 24 * 60 * 60 * 1000));
}

function getPlanWeekNumbers(plan) {
    const out = [];
    if (!plan) return out;
    let y = Number(plan.year);
    let w = Number(plan.firstweek);
    const count = Number(plan.weeks);
    if (!Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(count) || count <= 0) {
        return out;
    }
    for (let i = 0; i < count; i++) {
        out.push({ year: y, week: w });
        const max = getWeeksInYear(y);
        w += 1;
        if (w > max) {
            w = 1;
            y += 1;
        }
    }
    return out;
}

function weekKey(w) {
    return `${w.year}-${w.week}`;
}

function findPlanForRelease(allPlans, releaseId) {
    if (!Array.isArray(allPlans) || !releaseId) return undefined;
    return allPlans.find(
        (p) =>
            p?.releaseId === releaseId ||
            p?.release?.id === releaseId ||
            p?.release?.releaseId === releaseId,
    );
}

function planWindowChanged(oldPlan, newPlan) {
    if (!oldPlan || !newPlan) return false;
    return (
        Number(oldPlan.year) !== Number(newPlan.year) ||
        Number(oldPlan.firstweek) !== Number(newPlan.firstweek) ||
        Number(oldPlan.weeks) !== Number(newPlan.weeks)
    );
}

function normalizeFrSprintAssignments(raw) {
    if (raw == null) return [];
    if (!Array.isArray(raw)) return [];
    return raw
        .map((a) => {
            if (!a || typeof a.teamId !== 'string') return null;
            const start = Number(a.startWeekIdx);
            const end = Number(a.endWeekIdx);
            if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
            return {
                teamId: a.teamId,
                startWeekIdx: Math.min(start, end),
                endWeekIdx: Math.max(start, end),
                weekEffort: a.weekEffort,
            };
        })
        .filter(Boolean);
}

/**
 * Remap PI week indices when a resource plan's calendar window shifts.
 */
function realignPiSprintByFr(sprintByFr, oldPlan, newPlan) {
    if (!sprintByFr || !oldPlan || !newPlan) return;
    const oldWeeks = getPlanWeekNumbers(oldPlan);
    const newWeeks = getPlanWeekNumbers(newPlan);
    if (!oldWeeks.length || !newWeeks.length) return;

    const newIndexByKey = new Map(newWeeks.map((w, i) => [weekKey(w), i]));

    for (const frKey of Object.keys(sprintByFr)) {
        const assignments = normalizeFrSprintAssignments(sprintByFr[frKey]);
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

function realignPiForResourcePlanChange(state, oldPlan, newPlan) {
    if (!planWindowChanged(oldPlan, newPlan)) return;
    const r0 = state.releases?.[0];
    if (!r0?.piPlanning?.sprintByFr) return;
    const linkedPlan =
        findPlanForRelease(state.resourcePlans, r0.id) ||
        (oldPlan?.id === newPlan?.id ? newPlan : null);
    if (!linkedPlan && !oldPlan) return;
    realignPiSprintByFr(r0.piPlanning.sprintByFr, oldPlan || linkedPlan, newPlan || linkedPlan);
}

module.exports = {
    getPlanWeekNumbers,
    planWindowChanged,
    realignPiSprintByFr,
    realignPiForResourcePlanChange,
    findPlanForRelease,
};
