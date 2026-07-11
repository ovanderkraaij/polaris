/** PI sprint assignment helpers (mirrors frontend usePiPlanningSprintAssignments). */

function normalizeFrSprintAssignments(raw) {
    if (raw == null) return [];
    if (typeof raw === 'number') return [];
    const normalizeOne = (a) => {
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
    };
    if (Array.isArray(raw)) {
        return raw.map(normalizeOne).filter(Boolean);
    }
    const one = normalizeOne(raw);
    return one ? [one] : [];
}

function assignmentWeekSpan(assignment) {
    return Math.max(1, assignment.endWeekIdx - assignment.startWeekIdx + 1);
}

function getFrAssignmentsForTeam(sprintByFr, frKey, teamId) {
    return normalizeFrSprintAssignments(sprintByFr[frKey]).find((a) => a.teamId === teamId);
}

function setFrTeamWeekRange(sprintByFr, frKey, teamId, startWeekIdx, endWeekIdx, opts = {}) {
    const start = Math.min(startWeekIdx, endWeekIdx);
    const end = Math.max(startWeekIdx, endWeekIdx);
    const assignments = normalizeFrSprintAssignments(sprintByFr[frKey]);
    const existing = assignments.find((a) => a.teamId === teamId);
    const rangeChanged =
        !existing || existing.startWeekIdx !== start || existing.endWeekIdx !== end;
    if (!rangeChanged) return false;

    const clearWeekEffort = opts.clearWeekEffort !== false;
    if (existing) {
        existing.startWeekIdx = start;
        existing.endWeekIdx = end;
        delete existing.sprintIdx;
        if (clearWeekEffort) delete existing.weekEffort;
    } else {
        assignments.push({ teamId, startWeekIdx: start, endWeekIdx: end });
    }
    sprintByFr[frKey] = assignments;
    return true;
}

function assignFrToTeamWeek(sprintByFr, frKey, teamId, weekIdx, opts = {}) {
    const existing = getFrAssignmentsForTeam(sprintByFr, frKey, teamId);
    if (existing && (!opts.sourceTeamId || opts.sourceTeamId === teamId)) {
        const span = assignmentWeekSpan(existing) - 1;
        return setFrTeamWeekRange(sprintByFr, frKey, teamId, weekIdx, weekIdx + span, {
            clearWeekEffort: false,
        });
    }
    return setFrTeamWeekRange(sprintByFr, frKey, teamId, weekIdx, weekIdx, {
        clearWeekEffort: true,
    });
}

function removeFrFromTeamSprint(sprintByFr, frKey, teamId) {
    const filtered = normalizeFrSprintAssignments(sprintByFr[frKey]).filter(
        (a) => a.teamId !== teamId,
    );
    if (filtered.length) sprintByFr[frKey] = filtered;
    else delete sprintByFr[frKey];
}

function unassignFrAllTeams(sprintByFr, frKey) {
    delete sprintByFr[frKey];
}

function setWeekEffortForTeam(sprintByFr, frKey, teamId, weekEffort) {
    const assignments = normalizeFrSprintAssignments(sprintByFr[frKey]);
    const existing = assignments.find((a) => a.teamId === teamId);
    if (!existing) return false;
    if (!weekEffort?.length) {
        if (!existing.weekEffort) return false;
        delete existing.weekEffort;
        sprintByFr[frKey] = assignments;
        return true;
    }
    existing.weekEffort = weekEffort;
    sprintByFr[frKey] = assignments;
    return true;
}

module.exports = {
    assignFrToTeamWeek,
    setFrTeamWeekRange,
    removeFrFromTeamSprint,
    unassignFrAllTeams,
    setWeekEffortForTeam,
};
