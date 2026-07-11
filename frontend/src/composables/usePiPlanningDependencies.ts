import type { FeatureRequest, PiPlanningState, Release, Team } from '@/classes/businessObjects';
import type { FilterState } from '@/composables/useMultiFilter';
import type { PlanningItemType } from '@/types/tracker';
import { getPiBacklogIn, type PiBacklogBo } from '@/composables/usePiPlanningBacklog';
import {
    parsePlanningSelectionKey,
    planningSelectionId,
} from '@/composables/usePlanningItems';
import {
    normalizeFrSprintAssignments,
} from '@/composables/usePiPlanningSprintAssignments';
import { teamDisplayLabel } from '@/composables/usePiPlanningBoard';

export type PiFrEntry = {
    frKey: string;
    issueKey: string;
    title: string;
    epicLink: string;
    planningItemType?: PlanningItemType;
    dependencies: string[];
    dependency_visible: boolean;
};

export type PiTimelineRow = {
    rowId: string;
    teamId: string;
    teamLabel: string;
    frKey: string;
    issueKey: string;
    title: string;
    startWeekIdx: number;
    endWeekIdx: number;
};

export type PiDependencyEdge = {
    id: string;
    fromRowId: string;
    toRowId: string;
    fromFrKey: string;
    toFrKey: string;
    fromTeamId: string;
    toTeamId: string;
    fromStartWeekIdx: number;
    fromEndWeekIdx: number;
    toStartWeekIdx: number;
    toEndWeekIdx: number;
    conflict: boolean;
};

/** FR keys that are dependents or prerequisites in the PI catalog. */
export function collectInvolvedFrKeys(catalog: Map<string, PiFrEntry>): Set<string> {
    const involved = new Set<string>();
    for (const entry of catalog.values()) {
        if (!entry.dependencies.length) continue;
        involved.add(entry.frKey);
        for (const prereqKey of entry.dependencies) {
            involved.add(prereqKey);
        }
    }
    return involved;
}

export function buildPiFrKeyFromBo(bo: PiBacklogBo): string {
    const epicLink = String(bo.initiativeLink || '');
    const type = (bo.planningItemType as PlanningItemType) || 'featureRequest';
    return planningSelectionId(epicLink, type, bo.issueKey);
}

export function normalizeFrDependencyIds(deps: unknown): string[] {
    if (!Array.isArray(deps)) return [];
    return deps
        .map((d) => (typeof d === 'string' ? d.trim() : ''))
        .filter(Boolean);
}

export function frEntryFromBo(bo: PiBacklogBo): PiFrEntry {
    const frKey = buildPiFrKeyFromBo(bo);
    return {
        frKey,
        issueKey: String(bo.issueKey || ''),
        title: String(bo.summary || bo.rTitle || bo.rSummary || bo.issueKey || ''),
        epicLink: String(bo.initiativeLink || ''),
        planningItemType: bo.planningItemType as PlanningItemType | undefined,
        dependencies: normalizeFrDependencyIds(bo.dependencies),
        dependency_visible: bo.dependency_visible === true,
    };
}

export function findFrBoInRelease(
    release: Release | undefined,
    frKey: string,
): FeatureRequest | undefined {
    if (!release) return undefined;
    const parsed = parsePlanningSelectionKey(frKey);
    for (const epic of release.initiatives || []) {
        if (epic._mirrorShell) continue;
        if (parsed.epicLink && String(epic.link) !== parsed.epicLink) continue;
        const hit = (epic.businessObjectives || []).find(
            (bo) => String(bo.issueKey) === parsed.issueKey,
        );
        if (hit) return hit;
    }
    return undefined;
}

/** All FRs in PI scope: Prioritized + anything placed on the sprint board. */
export function collectPiFrCatalog(
    release: Release | undefined,
    sprintByFr: PiPlanningState['sprintByFr'],
    filters?: Partial<FilterState>,
): Map<string, PiFrEntry> {
    const map = new Map<string, PiFrEntry>();

    for (const bo of getPiBacklogIn(release, filters)) {
        const entry = frEntryFromBo(bo);
        map.set(entry.frKey, entry);
    }

    for (const frKey of Object.keys(sprintByFr || {})) {
        if (map.has(frKey)) continue;
        const bo = findFrBoInRelease(release, frKey);
        if (!bo) continue;
        const parsed = parsePlanningSelectionKey(frKey);
        map.set(frKey, {
            frKey,
            issueKey: String(bo.issueKey || parsed.issueKey),
            title: String(bo.summary || bo.rTitle || bo.rSummary || bo.issueKey || ''),
            epicLink: parsed.epicLink,
            planningItemType: bo.planningItemType,
            dependencies: normalizeFrDependencyIds(bo.dependencies),
            dependency_visible: bo.dependency_visible === true,
        });
    }

    // Include prerequisites referenced by dependencies even if not in backlog.
    for (const entry of [...map.values()]) {
        for (const prereqKey of entry.dependencies) {
            if (map.has(prereqKey)) continue;
            const bo = findFrBoInRelease(release, prereqKey);
            if (!bo) continue;
            const parsed = parsePlanningSelectionKey(prereqKey);
            map.set(prereqKey, {
                frKey: prereqKey,
                issueKey: String(bo.issueKey || parsed.issueKey),
                title: String(bo.summary || bo.rTitle || bo.rSummary || bo.issueKey || ''),
                epicLink: parsed.epicLink,
                planningItemType: bo.planningItemType,
                dependencies: normalizeFrDependencyIds(bo.dependencies),
                dependency_visible: bo.dependency_visible === true,
            });
        }
    }

    return map;
}

export function buildPiFrDependencyOptions(
    catalog: Map<string, PiFrEntry>,
    excludeFrKey?: string,
): Array<{ value: string; label: string }> {
    return [...catalog.values()]
        .filter((e) => e.frKey !== excludeFrKey)
        .sort((a, b) => a.title.localeCompare(b.title) || a.issueKey.localeCompare(b.issueKey))
        .map((e) => ({
            value: e.frKey,
            label: `[${e.issueKey}] ${e.title}`,
        }));
}

export function findPrimaryAssignment(
    sprintByFr: PiPlanningState['sprintByFr'],
    frKey: string,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): { teamId: string; startWeekIdx: number; endWeekIdx: number } | null {
    const assignments = normalizeFrSprintAssignments(sprintByFr[frKey], sprintIdxUnit);
    if (!assignments.length) return null;
    const sorted = [...assignments].sort(
        (a, b) =>
            a.startWeekIdx - b.startWeekIdx ||
            a.endWeekIdx - b.endWeekIdx,
    );
    return sorted[0];
}

/** Prefer prerequisite on the dependent's team; otherwise earliest placement. */
export function resolvePrereqPlacementForDependentTeam(
    sprintByFr: PiPlanningState['sprintByFr'],
    prereqKey: string,
    dependentTeamId: string,
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): { teamId: string; startWeekIdx: number; endWeekIdx: number } | null {
    const assignments = normalizeFrSprintAssignments(sprintByFr[prereqKey], sprintIdxUnit);
    const sameTeam = assignments.find((a) => a.teamId === dependentTeamId);
    if (sameTeam) {
        return {
            teamId: sameTeam.teamId,
            startWeekIdx: sameTeam.startWeekIdx,
            endWeekIdx: sameTeam.endWeekIdx,
        };
    }
    return findPrimaryAssignment(sprintByFr, prereqKey, sprintIdxUnit);
}

export function buildPiDependencyTimeline(
    catalog: Map<string, PiFrEntry>,
    sprintByFr: PiPlanningState['sprintByFr'],
    planTeams: Team[],
    sprintIdxUnit?: PiPlanningState['sprintIdxUnit'],
): { rows: PiTimelineRow[]; edges: PiDependencyEdge[] } {
    const teamLabelById = new Map(
        planTeams.map((t) => [t.id, teamDisplayLabel(t)]),
    );
    const rows: PiTimelineRow[] = [];
    const involved = collectInvolvedFrKeys(catalog);

    for (const team of planTeams) {
        for (const frKey of involved) {
            const assignment = normalizeFrSprintAssignments(
                sprintByFr[frKey],
                sprintIdxUnit,
            ).find((a) => a.teamId === team.id);
            if (!assignment) continue;
            const entry = catalog.get(frKey);
            if (!entry) continue;
            rows.push({
                rowId: `${team.id}::${frKey}`,
                teamId: team.id,
                teamLabel: teamLabelById.get(team.id) || team.id,
                frKey,
                issueKey: entry.issueKey,
                title: entry.title,
                startWeekIdx: assignment.startWeekIdx,
                endWeekIdx: assignment.endWeekIdx,
            });
        }
    }

    rows.sort((a, b) => {
        if (a.teamLabel !== b.teamLabel) return a.teamLabel.localeCompare(b.teamLabel);
        if (a.startWeekIdx !== b.startWeekIdx) return a.startWeekIdx - b.startWeekIdx;
        return a.title.localeCompare(b.title);
    });

    const rowByTeamFr = new Map(rows.map((r) => [`${r.teamId}::${r.frKey}`, r]));
    const edges: PiDependencyEdge[] = [];

    for (const row of rows) {
        const entry = catalog.get(row.frKey);
        if (!entry) continue;
        for (const prereqKey of entry.dependencies) {
            const prereqPlacement = resolvePrereqPlacementForDependentTeam(
                sprintByFr,
                prereqKey,
                row.teamId,
                sprintIdxUnit,
            );
            if (!prereqPlacement) continue;
            const prereqRow = rowByTeamFr.get(
                `${prereqPlacement.teamId}::${prereqKey}`,
            );
            if (!prereqRow) continue;
            const conflict = row.startWeekIdx <= prereqRow.endWeekIdx;
            edges.push({
                id: `${prereqRow.rowId}->${row.rowId}`,
                fromRowId: prereqRow.rowId,
                toRowId: row.rowId,
                fromFrKey: prereqKey,
                toFrKey: row.frKey,
                fromTeamId: prereqRow.teamId,
                toTeamId: row.teamId,
                fromStartWeekIdx: prereqRow.startWeekIdx,
                fromEndWeekIdx: prereqRow.endWeekIdx,
                toStartWeekIdx: row.startWeekIdx,
                toEndWeekIdx: row.endWeekIdx,
                conflict,
            });
        }
    }

    return { rows, edges };
}

export function countPiSchedulingConflicts(edges: PiDependencyEdge[]): number {
    return edges.filter((e) => e.conflict).length;
}
