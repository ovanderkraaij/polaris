import { reactive } from 'vue';
import type { PiPlanningState } from '@/classes/businessObjects';
import { PLANNING_FR_COLOR } from '@/constants/planningItemColors';
import {
    normalizeFrDependencyIds,
    resolvePrereqPlacementForDependentTeam,
    type PiFrEntry,
} from '@/composables/usePiPlanningDependencies';
import {
    normalizeFrSprintAssignments,
} from '@/composables/usePiPlanningSprintAssignments';

const activeLines = reactive<Record<string, LeaderLine[]>>({});
const visibleFrDeps = reactive(new Map<string, boolean>());
let showAllPiFrDependencies = false;

const LINE_OPTS = {
    size: 2,
    path: 'fluid' as const,
    startPlug: 'disc',
    endPlug: 'arrow2',
    startSocket: 'right' as const,
    endSocket: 'left' as const,
};

export type PiFrDepAnchorEnd = 'in' | 'out';

export function piFrDepAnchorId(
    frKey: string,
    teamId: string,
    end: PiFrDepAnchorEnd = 'out',
): string {
    const safeKey = String(frKey || '').replace(/::/g, '--').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeTeam = String(teamId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `pi-dep-${safeKey}-${safeTeam}-${end}`;
}

function lineKey(dependentFrKey: string, prereqFrKey: string, teamPair: string): string {
    return `${dependentFrKey}::${prereqFrKey}::${teamPair}`;
}

function isAnchorVisible(el: HTMLElement): boolean {
    if (!el.isConnected) return false;
    if (!el.getClientRects().length) return false;
    let node: HTMLElement | null = el;
    while (node) {
        const cs = window.getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        node = node.parentElement;
    }
    return true;
}

function getAnchor(
    frKey: string,
    teamId: string,
    end: PiFrDepAnchorEnd,
): HTMLElement | null {
    const el = document.getElementById(piFrDepAnchorId(frKey, teamId, end));
    return el && isAnchorVisible(el) ? el : null;
}

function isPiPlanningBoardVisible(): boolean {
    const root = document.getElementById('pi-planning-teams');
    return !!root && isAnchorVisible(root);
}

export function isPiFrDependencyLinesOn(
    frKey: string,
    dependencyVisible?: boolean,
): boolean {
    if (showAllPiFrDependencies) return true;
    if (dependencyVisible) return true;
    return visibleFrDeps.get(frKey) ?? false;
}

export function isPiFrDependencyVisible(frKey: string): boolean {
    if (showAllPiFrDependencies) return true;
    return visibleFrDeps.get(frKey) ?? false;
}

export function setShowAllPiFrDependencies(on: boolean): void {
    showAllPiFrDependencies = on;
}

export function isShowAllPiFrDependencies(): boolean {
    return showAllPiFrDependencies;
}

export function togglePiFrDependencyVisibility(frKey: string): void {
    const next = !(visibleFrDeps.get(frKey) ?? false);
    visibleFrDeps.set(frKey, next);
}

export function setPiFrDependencyVisibility(frKey: string, visible: boolean): void {
    visibleFrDeps.set(frKey, visible);
}

function shouldDrawEntry(entry: PiFrEntry): boolean {
    if (!entry.dependencies.length) return false;
    return isPiFrDependencyLinesOn(entry.frKey, entry.dependency_visible);
}

function removeLinesForDependent(dependentFrKey: string): void {
    const keysToRemove = Object.keys(activeLines).filter((k) =>
        k.startsWith(`${dependentFrKey}::`),
    );
    for (const key of keysToRemove) {
        activeLines[key].forEach((line) => line.remove());
        delete activeLines[key];
    }
}

export function clearAllPiFrDependencyLines(): void {
    for (const key of Object.keys(activeLines)) {
        activeLines[key].forEach((line) => line.remove());
        delete activeLines[key];
    }
}

export function repositionPiFrDependencyLines(): void {
    Object.values(activeLines).forEach((lines) => {
        lines.forEach((line) => {
            if (line && typeof line.position === 'function') line.position();
        });
    });
}

function drawFrDependency(
    dependent: PiFrEntry,
    sprintByFr: PiPlanningState['sprintByFr'],
    catalog: Map<string, PiFrEntry>,
): void {
    const LeaderLine = window.LeaderLine;
    if (!LeaderLine) return;
    if (!isPiPlanningBoardVisible()) return;

    const depAssignments = normalizeFrSprintAssignments(sprintByFr[dependent.frKey]);
    if (!depAssignments.length) return;

    removeLinesForDependent(dependent.frKey);

    for (const depAssignment of depAssignments) {
        const toEl = getAnchor(dependent.frKey, depAssignment.teamId, 'in');
        if (!toEl) continue;

        for (const prereqKey of normalizeFrDependencyIds(dependent.dependencies)) {
            const prereq = catalog.get(prereqKey);
            if (!prereq) continue;
            const prereqPlacement = resolvePrereqPlacementForDependentTeam(
                sprintByFr,
                prereqKey,
                depAssignment.teamId,
            );
            if (!prereqPlacement) continue;

            const fromEl = getAnchor(prereqKey, prereqPlacement.teamId, 'out');
            if (!fromEl) continue;

            const pairKey = `${prereqPlacement.teamId}->${depAssignment.teamId}`;
            try {
                const prereqAssignment = normalizeFrSprintAssignments(sprintByFr[prereqKey]).find(
                    (a) => a.teamId === prereqPlacement.teamId,
                );
                const conflict =
                    prereqAssignment != null &&
                    depAssignment.startWeekIdx <= prereqAssignment.endWeekIdx;

                const line = new LeaderLine(fromEl, toEl, {
                    ...LINE_OPTS,
                    color: conflict ? '#dc2626' : PLANNING_FR_COLOR,
                });
                const key = lineKey(dependent.frKey, prereqKey, pairKey);
                if (!activeLines[key]) activeLines[key] = [];
                activeLines[key].push(line);
            } catch (err) {
                console.error(
                    `[PI deps] line ${prereqKey} -> ${dependent.frKey}`,
                    err,
                );
            }
        }
    }
}

export function refreshVisiblePiFrDependencyLines(
    catalog: Map<string, PiFrEntry>,
    sprintByFr: PiPlanningState['sprintByFr'],
): void {
    const drawn = new Set<string>();
    for (const entry of catalog.values()) {
        if (drawn.has(entry.frKey)) continue;
        if (!shouldDrawEntry(entry)) {
            removeLinesForDependent(entry.frKey);
            continue;
        }
        drawn.add(entry.frKey);
        drawFrDependency(entry, sprintByFr, catalog);
    }
}

export function schedulePiFrDependencyRedraw(
    catalog: Map<string, PiFrEntry>,
    sprintByFr: PiPlanningState['sprintByFr'],
    attempt = 0,
): void {
    const maxAttempts = 12;
    const delayMs = 80;

    if (attempt === 0) clearAllPiFrDependencyLines();
    refreshVisiblePiFrDependencyLines(catalog, sprintByFr);

    const anyOn = showAllPiFrDependencies || [...catalog.values()].some(
        (e) => e.dependency_visible || visibleFrDeps.get(e.frKey),
    );
    const lineCount = Object.values(activeLines).reduce((n, lines) => n + lines.length, 0);

    if (anyOn && lineCount === 0 && attempt < maxAttempts) {
        setTimeout(
            () => schedulePiFrDependencyRedraw(catalog, sprintByFr, attempt + 1),
            delayMs,
        );
    }
}

/** Timeline overview anchors (separate from sprint-board chip anchors). */
export type PiDepTimelineAnchorEnd = 'in' | 'out';

export function piDepTimelineAnchorId(
    frKey: string,
    teamId: string,
    end: PiDepTimelineAnchorEnd,
): string {
    const safeKey = String(frKey || '').replace(/::/g, '--').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeTeam = String(teamId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `pi-dep-tl-${safeKey}-${safeTeam}-${end}`;
}

const timelineLines = reactive<Record<string, LeaderLine[]>>({});

function getTimelineAnchor(
    frKey: string,
    teamId: string,
    end: PiDepTimelineAnchorEnd,
): HTMLElement | null {
    const el = document.getElementById(piDepTimelineAnchorId(frKey, teamId, end));
    return el && isAnchorVisible(el) ? el : null;
}

function isDepTimelineVisible(): boolean {
    const root = document.getElementById('pi-dep-timeline-chart');
    return !!root && isAnchorVisible(root);
}

export function clearPiDepTimelineLines(): void {
    for (const key of Object.keys(timelineLines)) {
        timelineLines[key].forEach((line) => line.remove());
        delete timelineLines[key];
    }
}

export function repositionPiDepTimelineLines(): void {
    Object.values(timelineLines).forEach((lines) => {
        lines.forEach((line) => {
            if (line && typeof line.position === 'function') line.position();
        });
    });
}

function drawTimelineEdge(edge: {
    id: string;
    fromFrKey: string;
    toFrKey: string;
    fromTeamId: string;
    toTeamId: string;
    conflict: boolean;
}): void {
    const LeaderLine = window.LeaderLine;
    if (!LeaderLine || !isDepTimelineVisible()) return;

    const fromEl = getTimelineAnchor(edge.fromFrKey, edge.fromTeamId, 'out');
    const toEl = getTimelineAnchor(edge.toFrKey, edge.toTeamId, 'in');
    if (!fromEl || !toEl) return;

    try {
        const line = new LeaderLine(fromEl, toEl, {
            ...LINE_OPTS,
            color: edge.conflict ? '#dc2626' : PLANNING_FR_COLOR,
        });
        const key = `tl::${edge.id}`;
        if (!timelineLines[key]) timelineLines[key] = [];
        timelineLines[key].push(line);
    } catch (err) {
        console.error(`[PI deps timeline] line ${edge.fromFrKey} -> ${edge.toFrKey}`, err);
    }
}

export function refreshPiDepTimelineLines(
    edges: Array<{
        id: string;
        fromFrKey: string;
        toFrKey: string;
        fromTeamId: string;
        toTeamId: string;
        conflict: boolean;
    }>,
): void {
    clearPiDepTimelineLines();
    for (const edge of edges) drawTimelineEdge(edge);
}

export function schedulePiDepTimelineRedraw(
    edges: Array<{
        id: string;
        fromFrKey: string;
        toFrKey: string;
        fromTeamId: string;
        toTeamId: string;
        conflict: boolean;
    }>,
    attempt = 0,
): void {
    const maxAttempts = 12;
    const delayMs = 80;

    if (attempt === 0) clearPiDepTimelineLines();
    refreshPiDepTimelineLines(edges);

    const lineCount = Object.values(timelineLines).reduce((n, lines) => n + lines.length, 0);
    if (edges.length > 0 && lineCount === 0 && attempt < maxAttempts) {
        setTimeout(() => schedulePiDepTimelineRedraw(edges, attempt + 1), delayMs);
    }
}
