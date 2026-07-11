import { reactive } from 'vue';
import type { Initiative, Release } from '@/classes/businessObjects';
import { getInitiativeBgColor } from '@/composables/useStatuses';

const activeLines = reactive<{ [key: string]: LeaderLine[] }>({});

export const visibleDependencies = reactive(new Map<string, boolean>());

export type DependencyLineOptions = {
    view?: 'planning' | 'lifecycle';
    releases?: Release[];
    /** Same predicate as Roadmap Planning epic rows (useMultiFilter). */
    shouldShowInitiative?: (initiative: Initiative) => boolean;
};

/** DOM anchor on the collapsed epic summary row (vertical center of the bar). */
export function dependencyAnchorId(initiativeId: string): string {
    return `dep-anchor-${String(initiativeId || '').trim()}`;
}

type EpicInColumn = {
    releaseId: string;
    releaseIndex: number;
    initiative: Initiative;
};

function epicLinkForId(
    id: string,
    allInitiatives?: Array<{ id?: string; link?: string }>,
): string | null {
    const hit = allInitiatives?.find((i) => String(i.id) === String(id));
    if (hit?.link == null || hit.link === '') return null;
    return String(hit.link);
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

function getAnchorElement(initiativeId: string): HTMLElement | null {
    const el = document.getElementById(dependencyAnchorId(initiativeId));
    return el && isAnchorVisible(el) ? el : null;
}

/** Epic explicitly placed in a release column (not an FR-only mirror shell). */
function isEpicPlacedInRelease(pi: Initiative): boolean {
    if (pi.candidate) return true;
    if ((pi as Initiative & { _mirrorShell?: boolean })._mirrorShell) return false;
    return pi.deliveredInRelease === true;
}

function collectPlanningEpicCopies(
    link: string,
    releases: Release[],
    shouldShow: (initiative: Initiative) => boolean,
): EpicInColumn[] {
    const copies: EpicInColumn[] = [];
    releases.forEach((release, releaseIndex) => {
        for (const pi of release.initiatives || []) {
            if (String(pi.link) !== link) continue;
            if (!shouldShow(pi as Initiative)) continue;
            copies.push({
                releaseId: release.id,
                releaseIndex,
                initiative: pi as Initiative,
            });
        }
    });
    return copies;
}

/**
 * Pick prerequisite → dependent anchors for Planning.
 * - Prefer cross-release pairs (prerequisite left, dependent right).
 * - Skip same-release pairs in release 0 when either epic is not placed there.
 * - Skip same-release pairs entirely when a cross-release pair exists.
 */
function resolvePlanningEndpoints(
    dependent: Initiative,
    prereqId: string,
    allInitiatives: Initiative[],
    releases: Release[],
    shouldShow: (initiative: Initiative) => boolean,
): { from: EpicInColumn; to: EpicInColumn } | null {
    const prereqLink = epicLinkForId(prereqId, allInitiatives);
    if (!prereqLink || !dependent.link) return null;

    const fromCopies = collectPlanningEpicCopies(prereqLink, releases, shouldShow);
    const toCopies = collectPlanningEpicCopies(String(dependent.link), releases, shouldShow);
    if (!fromCopies.length || !toCopies.length) return null;

    const from = fromCopies[0];
    const crossRelease = toCopies.filter((c) => c.releaseIndex > from.releaseIndex);
    const to = crossRelease[0] ?? null;

    if (to) return { from, to };

    // Only same-release options remain
    const same = toCopies.find((c) => c.releaseId === from.releaseId);
    if (!same) return null;

    const firstReleaseId = releases[0]?.id;
    if (from.releaseId === firstReleaseId) {
        if (!isEpicPlacedInRelease(from.initiative) || !isEpicPlacedInRelease(same.initiative)) {
            return null;
        }
    }

    return { from, to: same };
}

function isPlanningBoardVisible(): boolean {
    const root = document.getElementById('releases');
    return !!root && isAnchorVisible(root);
}

function isLifecycleBoardVisible(): boolean {
    const root = document.getElementById('statuses');
    return !!root && isAnchorVisible(root);
}

/** Resolve anchor inside a specific Planning release column. */
function findPlanningAnchor(releaseId: string, link: string): HTMLElement | null {
    if (!link || !isPlanningBoardVisible()) return null;

    const root = document.getElementById('releases');
    if (!root) return null;

    const column = root.querySelector(`[data-release-id="${CSS.escape(releaseId)}"]`);
    if (!column) return null;

    const nodes = column.querySelectorAll(`[data-epic-dep-link="${CSS.escape(link)}"]`);
    for (const node of nodes) {
        if (isAnchorVisible(node as HTMLElement)) return node as HTMLElement;
    }
    return null;
}

/** Resolve anchor inside Epic Lifecycle only (ignore Planning duplicates in #releases). */
function findLifecycleAnchorForLink(link: string): HTMLElement | null {
    if (!link || !isLifecycleBoardVisible()) return null;

    const root = document.getElementById('statuses');
    if (!root) return null;

    const nodes = root.querySelectorAll(`[data-epic-dep-link="${CSS.escape(link)}"]`);
    for (const node of nodes) {
        if (isAnchorVisible(node as HTMLElement)) return node as HTMLElement;
    }
    return null;
}

export function isDependencyVisible(id: string): boolean {
    return visibleDependencies.get(id) ?? false;
}

export function isEpicDependencyVisible(
    link: string,
    allInitiatives?: Array<{ id?: string; link?: string }>,
): boolean {
    if (!link || !allInitiatives) return isDependencyVisible(link);
    return allInitiatives.some(
        (i) => String(i.link) === String(link) && isDependencyVisible(String(i.id)),
    );
}

export function toggleDependencyVisibility(
    id: string,
    allInitiatives?: Array<{ id?: string; link?: string }>,
): void {
    const current = visibleDependencies.get(id) ?? false;
    const next = !current;
    visibleDependencies.set(id, next);
    const link = epicLinkForId(id, allInitiatives);
    if (link && allInitiatives) {
        for (const i of allInitiatives) {
            if (String(i.link) === link) visibleDependencies.set(String(i.id), next);
        }
    }
}

function normalizeDependencyId(dep: unknown): string | null {
    if (dep == null || dep === '') return null;
    if (typeof dep === 'string') return dep.trim() || null;
    if (typeof dep === 'object' && 'id' in (dep as object)) {
        const depId = (dep as { id?: unknown }).id;
        return depId != null ? String(depId).trim() : null;
    }
    return String(dep).trim() || null;
}

function dependencyIds(initiative: { dependencies?: unknown[] }): string[] {
    const ids: string[] = [];
    for (const dep of initiative.dependencies || []) {
        const id = normalizeDependencyId(dep);
        if (id) ids.push(id);
    }
    return ids;
}

const LINE_OPTS = {
    size: 2,
    path: 'fluid' as const,
    startPlug: 'disc',
    endPlug: 'arrow2',
    startSocket: 'auto' as const,
    endSocket: 'auto' as const,
};

function lineKey(dependentId: string, prereqId: string): string {
    return `${dependentId}::${prereqId}`;
}

function drawPlanningDependencies(
    dependent: Initiative,
    allInitiatives: Initiative[],
    releases: Release[],
    shouldShow: (initiative: Initiative) => boolean,
) {
    const LeaderLine = window.LeaderLine;
    if (!LeaderLine) return;
    if (!isPlanningBoardVisible()) return;

    const dependentId = String(dependent.id);
    const dependentLink = String(dependent.link || '');
    const deps = dependencyIds(dependent);
    removeDependencies(dependentId, allInitiatives);

    for (const prereqId of deps) {
        const pair = resolvePlanningEndpoints(
            dependent,
            prereqId,
            allInitiatives,
            releases,
            shouldShow,
        );
        if (!pair) continue;

        const prereqLink = epicLinkForId(prereqId, allInitiatives);
        if (!prereqLink || !dependentLink) continue;

        const fromEl = findPlanningAnchor(pair.from.releaseId, prereqLink);
        const toEl = findPlanningAnchor(pair.to.releaseId, dependentLink);
        if (!fromEl || !toEl) continue;

        try {
            const line = new LeaderLine(fromEl, toEl, {
                ...LINE_OPTS,
                color: getInitiativeBgColor(dependent),
            });
            const key = lineKey(dependentId, prereqId);
            if (!activeLines[key]) activeLines[key] = [];
            activeLines[key].push(line);
        } catch (err) {
            console.error(`[ERROR] Drawing line from ${prereqId} to ${dependentId}`, err);
        }
    }
}

function drawLifecycleDependencies(dependent: Initiative, allInitiatives: Initiative[]) {
    const LeaderLine = window.LeaderLine;
    if (!LeaderLine) return;
    if (!isLifecycleBoardVisible()) return;

    const dependentId = String(dependent.id);
    const dependentLink = String(dependent.link || '');
    const dependentEl = findLifecycleAnchorForLink(dependentLink);
    if (!dependentEl) return;

    removeDependencies(dependentId, allInitiatives);

    for (const prereqId of dependencyIds(dependent)) {
        const prereqLink = epicLinkForId(prereqId, allInitiatives);
        if (!prereqLink) continue;
        const prereqEl = findLifecycleAnchorForLink(prereqLink);
        if (!prereqEl) continue;

        try {
            const line = new LeaderLine(prereqEl, dependentEl, {
                ...LINE_OPTS,
                color: getInitiativeBgColor(dependent),
            });
            const key = lineKey(dependentId, prereqId);
            if (!activeLines[key]) activeLines[key] = [];
            activeLines[key].push(line);
        } catch (err) {
            console.error(`[ERROR] Drawing lifecycle line from ${prereqId} to ${dependentId}`, err);
        }
    }
}

export function drawDependencies(
    initiative: Initiative,
    allInitiatives: Initiative[],
    options?: DependencyLineOptions,
) {
    const view = options?.view ?? 'lifecycle';
    if (view === 'planning' && options?.releases?.length && options.shouldShowInitiative) {
        drawPlanningDependencies(
            initiative,
            allInitiatives,
            options.releases,
            options.shouldShowInitiative,
        );
    } else {
        drawLifecycleDependencies(initiative, allInitiatives);
    }
}

export function removeDependencies(
    initiativeId: string,
    allInitiatives?: Array<{ id?: string; link?: string }>,
) {
    const ids = new Set([String(initiativeId)]);
    const link = epicLinkForId(initiativeId, allInitiatives);
    if (link && allInitiatives) {
        for (const i of allInitiatives) {
            if (String(i.link) === link) ids.add(String(i.id));
        }
    }

    const keysToRemove: string[] = [];
    for (const key of Object.keys(activeLines)) {
        const [depId] = key.split('::');
        if (ids.has(depId)) keysToRemove.push(key);
    }
    for (const key of keysToRemove) {
        activeLines[key].forEach((line) => line.remove());
        delete activeLines[key];
    }
}

export function clearAllDependencyLines(): void {
    for (const key of Object.keys(activeLines)) {
        activeLines[key].forEach((line) => line.remove());
        delete activeLines[key];
    }
}

export function repositionAllDependencyLines() {
    Object.values(activeLines).forEach((lines) => {
        lines.forEach((line) => {
            if (line && typeof line.position === 'function') line.position();
        });
    });
}

function countActiveDependencyLines(): number {
    return Object.values(activeLines).reduce((n, lines) => n + lines.length, 0);
}

function anyVisibleDependencyToggles(allInitiatives: Initiative[]): boolean {
    const seen = new Set<string>();
    for (const initiative of allInitiatives) {
        const link = String(initiative.link || '');
        if (!link || seen.has(link)) continue;
        seen.add(link);
        if (isEpicDependencyVisible(link, allInitiatives)) return true;
    }
    return false;
}

/**
 * Clear and redraw visible dependency lines, retrying until anchors exist
 * (KeepAlive tab switches often need a few frames before the board is visible).
 */
export function scheduleDependencyRedraw(
    allInitiatives: Initiative[],
    options?: DependencyLineOptions,
    attempt = 0,
): void {
    const maxAttempts = 12;
    const delayMs = 80;

    if (attempt === 0) clearAllDependencyLines();
    refreshVisibleDependencyLines(allInitiatives, options);

    const togglesOn = anyVisibleDependencyToggles(allInitiatives);
    const lineCount = countActiveDependencyLines();

    if (togglesOn && lineCount === 0 && attempt < maxAttempts) {
        setTimeout(
            () => scheduleDependencyRedraw(allInitiatives, options, attempt + 1),
            delayMs,
        );
    }
}

export async function safeDrawDependencies(
    initiative: Initiative,
    allInitiatives: Initiative[],
    options?: DependencyLineOptions,
) {
    removeDependencies(String(initiative.id), allInitiatives);
    drawDependencies(initiative, allInitiatives, options);
}

function pickDependentForLink(
    link: string,
    allInitiatives: Initiative[],
): Initiative | undefined {
    const copies = allInitiatives.filter((i) => String(i.link) === link);
    if (!copies.length) return undefined;

    const mergedDeps = new Set<string>();
    for (const copy of copies) {
        for (const depId of dependencyIds(copy)) mergedDeps.add(depId);
    }

    return {
        ...copies[0],
        dependencies: [...mergedDeps],
    };
}

export function refreshVisibleDependencyLines(
    allInitiatives?: Initiative[],
    options?: DependencyLineOptions,
) {
    if (!Array.isArray(allInitiatives)) return;

    const drawnLinks = new Set<string>();

    for (const initiative of allInitiatives) {
        const link = String(initiative.link || initiative.id);
        if (drawnLinks.has(link)) continue;
        if (!isEpicDependencyVisible(link, allInitiatives)) continue;
        drawnLinks.add(link);

        const dependent = pickDependentForLink(link, allInitiatives);
        if (!dependent) continue;
        drawDependencies(dependent, allInitiatives, options);
    }

    for (const initiative of allInitiatives) {
        const link = String(initiative.link || initiative.id);
        if (!isEpicDependencyVisible(link, allInitiatives)) {
            removeDependencies(String(initiative.id), allInitiatives);
        }
    }
}
