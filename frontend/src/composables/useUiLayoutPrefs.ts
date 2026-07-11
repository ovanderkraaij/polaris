import debounce from 'lodash.debounce';
import { processData } from '@/composables/processData';
import { DEFAULT_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH } from '@/composables/useSplitPanelLayout';

export const UI_LAYOUT_PREF_KEY = 'prefs.uiLayout';

export type PlanningUiLayout = {
    scrollLeft: number;
    panelOpenIn: Record<string, boolean>;
    panelOpenOut: Record<string, boolean>;
    epicsOpen: Record<string, boolean>;
    expandedEpics: string[];
    expandedFrs: string[];
};

export type GanttUiLayout = {
    treeWidth: number;
    expandedReleases: Record<string, boolean>;
    treeScrollTop: number;
    chartScrollTop: number;
    chartScrollLeft: number;
};

export type LifecycleUiLayout = {
    scrollLeft: number;
    expandedEpics: string[];
    /** Per-status column width (px), keyed by status value. */
    statusWidths: Record<string, number>;
};

export type BudgetUiLayout = {
    sidebarWidth: number;
    leftExpanded: boolean;
    leftOpen: Record<string, boolean>;
    expandedLanes: string[];
    sidebarScrollTop: number;
    rightScrollTop: number;
};

export type CapacityUiLayout = {
    sidebarWidth: number;
    parentReleasesExpanded: boolean;
    parentTeamsExpanded: boolean;
    parentResourcesExpanded: boolean;
    expandedTeams: string[];
    expandedResources: string[];
    expandedPlans: string[];
    expandedPlanTeams: string[];
    expandedPlanResources: string[];
    sidebarScrollTop: number;
    rightScrollTop: number;
};

export type PiPlanningColumnId =
    | 'backlog'
    | 'team'
    | 'sprints'
    | 'objectives'
    | 'risks'
    | 'confidence';

export type PiPlanningSprintColumn1Mode = 'themes' | 'programs';

export type PiPlanningUiLayout = {
    scrollLeft: number;
    columnWidths: Partial<Record<PiPlanningColumnId, number>>;
    columnVisible: Partial<Record<PiPlanningColumnId, boolean>>;
    /** Teams column roster expanded. */
    expandedTeams: string[];
    /** Team rows visible on the board (false = hidden). */
    teamVisible?: Partial<Record<string, boolean>>;
    /** Sprint plan boards collapsed (team ids). */
    collapsedSprintTeams: string[];
    /** First sprint-board column: theme pills or program pills. */
    sprintColumn1Mode: PiPlanningSprintColumn1Mode;
    /** PI-wide ROAM board visible below team rows. */
    roamOpen?: boolean;
    /** Height of the backlog + team board row (px). */
    boardHeight?: number;
    /** ROAM inbox column width (px). */
    roamInboxWidth?: number;
    /** ROAM board panel height (px). */
    roamBoardHeight?: number;
    /** Dependency timeline visible below ROAM. */
    depsOpen?: boolean;
    /** Dependency timeline panel height (px). */
    depsTimelineHeight?: number;
    /** Dependency timeline label column width (px). */
    depsTimelineLabelWidth?: number;
    /** Dependency timeline sprint chart width (px); 0 = fill pane. */
    depsTimelineChartWidth?: number;
};

export type UiLayoutPrefs = {
    planning: PlanningUiLayout;
    gantt: GanttUiLayout;
    lifecycle: LifecycleUiLayout;
    budget: BudgetUiLayout;
    capacity: CapacityUiLayout;
    piPlanning: PiPlanningUiLayout;
};

export const DEFAULT_TREE_WIDTH = 300;

export const DEFAULT_UI_LAYOUT: UiLayoutPrefs = {
    planning: {
        scrollLeft: 0,
        panelOpenIn: {},
        panelOpenOut: {},
        epicsOpen: {},
        expandedEpics: [],
        expandedFrs: [],
    },
    gantt: {
        treeWidth: DEFAULT_TREE_WIDTH,
        expandedReleases: {},
        treeScrollTop: 0,
        chartScrollTop: 0,
        chartScrollLeft: 0,
    },
    lifecycle: {
        scrollLeft: 0,
        expandedEpics: [],
        statusWidths: {},
    },
    budget: {
        sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
        leftExpanded: true,
        leftOpen: {},
        expandedLanes: [],
        sidebarScrollTop: 0,
        rightScrollTop: 0,
    },
    capacity: {
        sidebarWidth: MAX_SIDEBAR_WIDTH,
        parentReleasesExpanded: false,
        parentTeamsExpanded: false,
        parentResourcesExpanded: false,
        expandedTeams: [],
        expandedResources: [],
        expandedPlans: [],
        expandedPlanTeams: [],
        expandedPlanResources: [],
        sidebarScrollTop: 0,
        rightScrollTop: 0,
    },
    piPlanning: {
        scrollLeft: 0,
        columnWidths: {},
        columnVisible: {
            backlog: true,
            team: true,
            sprints: true,
            objectives: true,
            risks: true,
            confidence: true,
        },
        expandedTeams: [],
        collapsedSprintTeams: [],
        sprintColumn1Mode: 'themes',
        roamOpen: true,
        boardHeight: 520,
        roamInboxWidth: 280,
        roamBoardHeight: 320,
        depsOpen: true,
        depsTimelineHeight: 260,
        depsTimelineLabelWidth: 220,
        depsTimelineChartWidth: 0,
    },
};

export function frLayoutKey(releaseId: string, section: 'in' | 'out', issueKey: string): string {
    return `${releaseId}:${section}:${issueKey}`;
}

export function epicLayoutKey(releaseId: string, link: string): string {
    return `${releaseId}:${link}`;
}

function mergeSection<T extends Record<string, unknown>>(defaults: T, saved?: Partial<T>): T {
    return { ...defaults, ...(saved || {}) };
}

function mergePiPlanningLayout(saved?: Partial<PiPlanningUiLayout>): PiPlanningUiLayout {
    const legacy = saved as (Partial<PiPlanningUiLayout> & {
        columnVisible?: Partial<Record<'people', boolean>>;
        columnWidths?: Partial<Record<'people', number>>;
    }) | undefined;
    const merged = mergeSection(DEFAULT_UI_LAYOUT.piPlanning, saved);
    if (legacy?.columnVisible?.people != null && merged.columnVisible.team == null) {
        merged.columnVisible = { ...merged.columnVisible, team: legacy.columnVisible.people };
    }
    if (legacy?.columnWidths?.people != null && merged.columnWidths.team == null) {
        merged.columnWidths = { ...merged.columnWidths, team: legacy.columnWidths.people };
    }
    return merged;
}

export function loadUiLayoutPrefs(): UiLayoutPrefs {
    const { getUserPref } = processData();
    const saved = getUserPref<Partial<UiLayoutPrefs>>(UI_LAYOUT_PREF_KEY, {}) || {};
    return {
        planning: mergeSection(DEFAULT_UI_LAYOUT.planning, saved.planning),
        gantt: mergeSection(DEFAULT_UI_LAYOUT.gantt, saved.gantt),
        lifecycle: mergeSection(DEFAULT_UI_LAYOUT.lifecycle, saved.lifecycle),
        budget: mergeBudgetLayout(saved.budget),
        capacity: mergeSection(DEFAULT_UI_LAYOUT.capacity, saved.capacity),
        piPlanning: mergePiPlanningLayout(saved.piPlanning),
    };
}

/** Back-compat: older saves used lanesScrollTop instead of rightScrollTop. */
function mergeBudgetLayout(saved?: Partial<BudgetUiLayout>): BudgetUiLayout {
    const legacy = saved as (Partial<BudgetUiLayout> & { lanesScrollTop?: number }) | undefined;
    const merged = mergeSection(DEFAULT_UI_LAYOUT.budget, saved);
    if (legacy?.lanesScrollTop != null && saved?.rightScrollTop == null) {
        merged.rightScrollTop = legacy.lanesScrollTop;
    }
    if (!merged.sidebarWidth) merged.sidebarWidth = DEFAULT_SIDEBAR_WIDTH;
    return merged;
}

export function loadUiLayoutSection<K extends keyof UiLayoutPrefs>(section: K): UiLayoutPrefs[K] {
    return loadUiLayoutPrefs()[section];
}

export function saveUiLayoutSection<K extends keyof UiLayoutPrefs>(
    section: K,
    value: UiLayoutPrefs[K],
): void {
    const { getUserPref, setUserPref } = processData();
    const current = getUserPref<Partial<UiLayoutPrefs>>(UI_LAYOUT_PREF_KEY, {}) || {};
    setUserPref(UI_LAYOUT_PREF_KEY, { ...current, [section]: value });
}

export function filterPlanningLayout(
    layout: PlanningUiLayout,
    releaseIds: Iterable<string>,
): PlanningUiLayout {
    const ids = new Set(releaseIds);
    const hasRelease = (key: string) => ids.has(key.split(':')[0] || '');
    const filterRecord = (rec: Record<string, boolean>) =>
        Object.fromEntries(Object.entries(rec).filter(([id]) => ids.has(id)));

    return {
        scrollLeft: layout.scrollLeft,
        panelOpenIn: filterRecord(layout.panelOpenIn),
        panelOpenOut: filterRecord(layout.panelOpenOut),
        epicsOpen: filterRecord(layout.epicsOpen),
        expandedEpics: layout.expandedEpics.filter(hasRelease),
        expandedFrs: layout.expandedFrs.filter(hasRelease),
    };
}

export function filterLifecycleLayout(
    layout: LifecycleUiLayout,
    statusValues: Iterable<string | number>,
): LifecycleUiLayout {
    const ids = new Set([...statusValues].map(String));
    return {
        scrollLeft: layout.scrollLeft,
        expandedEpics: layout.expandedEpics,
        statusWidths: Object.fromEntries(
            Object.entries(layout.statusWidths || {}).filter(([id]) => ids.has(id)),
        ),
    };
}

export function filterGanttLayout(
    layout: GanttUiLayout,
    releaseIds: Iterable<string>,
): GanttUiLayout {
    const ids = new Set(releaseIds);
    return {
        ...layout,
        expandedReleases: Object.fromEntries(
            Object.entries(layout.expandedReleases).filter(([id]) => ids.has(id)),
        ),
    };
}

export function filterBudgetLayout(
    layout: BudgetUiLayout,
    laneIds: Iterable<string>,
    cardKeys: Iterable<string>,
): BudgetUiLayout {
    const lanes = new Set(laneIds);
    const cards = new Set(cardKeys);
    return {
        ...layout,
        expandedLanes: layout.expandedLanes.filter((id) => lanes.has(id)),
        leftOpen: Object.fromEntries(
            Object.entries(layout.leftOpen).filter(([key]) => cards.has(key)),
        ),
    };
}

export function filterCapacityLayout(
    layout: CapacityUiLayout,
    teamIds: Iterable<string>,
    resourceIds: Iterable<string>,
    planIds: Iterable<string>,
): CapacityUiLayout {
    const teams = new Set(teamIds);
    const resources = new Set(resourceIds);
    const planList = [...planIds];
    const belongsToPlan = (key: string) =>
        planList.some((pid) => key === pid || key.startsWith(`${pid}-`));

    return {
        ...layout,
        expandedTeams: layout.expandedTeams.filter((id) => teams.has(id)),
        expandedResources: layout.expandedResources.filter((id) => resources.has(id)),
        expandedPlans: layout.expandedPlans.filter((id) => planList.includes(id)),
        expandedPlanTeams: layout.expandedPlanTeams.filter(belongsToPlan),
        expandedPlanResources: layout.expandedPlanResources.filter(belongsToPlan),
    };
}

export function createDebouncedSectionSaver<K extends keyof UiLayoutPrefs>(
    section: K,
    delayMs = 400,
) {
    return debounce((value: UiLayoutPrefs[K]) => {
        saveUiLayoutSection(section, value);
    }, delayMs);
}
