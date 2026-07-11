export type ID = string;

export interface Row {
    id: ID;
    title: string;
}

/** PI Planning session data stored on the closest release column. */
export type PiPlanningRoamStatus = 'resolved' | 'owned' | 'accepted' | 'mitigated';

export type PiPlanningObjectiveKind = 'committed' | 'stretch';

export interface PiPlanningRisk {
    id: string;
    text: string;
    teamId: string;
    /** null/undefined = ROAM inbox (unclassified). */
    roam?: PiPlanningRoamStatus | null;
}

export interface PiPlanningObjective {
    id: string;
    text: string;
    teamId: string;
    kind: PiPlanningObjectiveKind;
}

export interface PiPlanningWeekEffortEntry {
    fe: number;
    be: number;
}

export interface PiPlanningFrSprintAssignment {
    teamId: string;
    /** 0-based plan week index (inclusive start). */
    startWeekIdx: number;
    /** 0-based plan week index (inclusive end). */
    endWeekIdx: number;
    /** Per-week FE/BE override by offset within the bar (0 = start week). */
    weekEffort?: PiPlanningWeekEffortEntry[];
    /** @deprecated Migrated to startWeekIdx/endWeekIdx on load. */
    sprintIdx?: number;
}

export interface PiPlanningState {
    /** PI-wide risks (team capture + ROAM classification on same record). */
    risks: PiPlanningRisk[];
    /** @deprecated Migrated to risks[] on load. */
    risksByTeam?: Record<string, PiPlanningRisk[]>;
    objectives: PiPlanningObjective[];
    /** Resource id → personal confidence vote (5 = highest, 1 = lowest). */
    confidenceByResource: Record<string, number>;
    /** @deprecated Brief per-team vote experiment — ignored. */
    confidenceByTeam?: Record<string, number>;
    /** planningSelectionId → week-range placements (multiple teams allowed). */
    sprintByFr: Record<string, PiPlanningFrSprintAssignment | PiPlanningFrSprintAssignment[] | number>;
    /** Legacy: week | sprint indices; current data uses weekRange. */
    sprintIdxUnit?: 'week' | 'sprint' | 'weekRange';
}

export interface Release {
    id: ID;
    title: string;
    effort: number;
    fEffort: number;
    bEffort: number;
    days: number;
    sprints: number;
    resourcePlanId: string;
    initiatives: Initiative[];
    milestones: Milestone[];
    resourcePlan: ResourcePlan;
    piPlanning?: PiPlanningState;
}

export interface Labels {
    items: string[];
    lastUpdate: Date;
}

export interface Initiative {
    createdAt: Date;
    id: ID;
    type: string;
    title: string;
    /** Easy Redmine Epic fields */
    trackerTitle: string;
    trackerStatus: string;
    trackerType: string;
    trackerUpdatedOn?: string;
    /** @deprecated Use trackerTitle — kept for roadmap JSON compat */
    jiraTitle: string;
    /** @deprecated Use trackerStatus */
    jiraStatus: string;
    /** @deprecated Use trackerType */
    jiraType: string;
    candidate: boolean;
    description: string;
    marketValue: MarketValue;
    domains: [];
    status: number;
    statusIndex: number;
    link: string;
    kanban: string;
    plan: string;
    assignee: string;
    resources: [];
    themes: [];
    drivers: [];
    productManagers: [];
    spent: number;
    budget: number;
    budgetId: string;
    budgetIndex: number;
    timeSpent?: InitiativeEffort;
    remaining: number;
    effort: number;
    bFrontEnd: number;
    bBackEnd: number;
    teams: Team[];
    revenue: number;
    commercial: boolean;
    pitch: string;
    bc: string;
    dependency_visible: boolean;
    dependencies: Initiative[];
    hideOnRoadmap?: boolean;
    hideMarketValue?: boolean;
    /** Feature requests (and legacy “business objectives”) under this Epic */
    businessObjectives: FeatureRequest[];
    businessObjectivesFetched: boolean;
    /** Cached deduped planning pool from tracker API (Phase 3 board) */
    planningItems?: PlanningItemRef[];
    planningItemsFetched?: boolean;
    /** Redmine tags (legacy JSON may only have labels). */
    tags?: string[];
    labels: [];
    labelsFetched: boolean;
    drives: Initiative[];
    tickets?: Initiative[];
    ticketsFetched?: boolean;
    linkedBOs?: string[];           // for tickets: issueKeys of BOs they support
    parentLink?: string;
    deliveredInRelease?: boolean;
    /** Lightweight copy when epic appears in another release column. */
    _mirrorShell?: boolean;
}

export type PlanningItemType = 'featureRequest' | 'issue';

export interface PlanningItemRef {
    type: PlanningItemType;
    id: number;
    epicId: number;
    title: string;
    businessValue: number;
    storyPoints?: number;
    status: string;
    linkedFeatureRequestId?: number;
}

export interface FeatureRequest {
    /** Tracker issue id (string) */
    id?: string;
    issueKey: string;
    releaseId: string;
    deliveredInRelease: boolean;
    showOnRoadmap: boolean;
    rTitle: string;
    rSummary: string;
    summary: string;
    description: string;
    marketValue: number;
    storyPoints?: number;
    bFrontEnd: number;
    bBackEnd: number;
    themes: [];
    drivers: [];
    planningItemType?: PlanningItemType;
    linkedFeatureRequestId?: string;
    status?: string;
    updatedOn?: string;
    initiativeLink?: string;
    initiativeTitle?: string;
    /** Gantt tab: ISO week range within release band (roadmap-only). */
    ganttInYear?: number;
    ganttInWeek?: number;
    ganttOutYear?: number;
    ganttOutWeek?: number;
    /** Prerequisite FR keys (planningSelectionId) — roadmap-only, PI Planning. */
    dependencies?: string[];
    /** Show dependency lines for this FR on the PI Planning board. */
    dependency_visible?: boolean;
}

/** @deprecated Alias — use FeatureRequest */
export type BusinessObjective = FeatureRequest;

export interface Domain {
    name: string;
    bgColor:string;
    active: boolean;
}

export interface Driver {
    name: string;
    bgColor:string;
    active: boolean;
}

export interface Theme {
    value: string;
    bgColor:string;
    active: boolean;
}

export interface Resource {
    id: ID;
    name: string;
    initials: string;
    frontEnd: boolean;
    backEnd: boolean;
    contract: number;
    availability: number;
    daysOff: number;
    weeklyCapacity: { [week: number]: WeeklyCapacity };
    virtual?: boolean;                 // true = placeholder; cannot link/sync to AD
    trackerLinked?: boolean;
    tracker?: { accountId?: string };
    /** @deprecated */
    jiraLinked?: boolean;
    jira?: { accountId?: string };
}

export interface Team {
    id: ID;
    value: string;
    abb: string;
    name: string;
    p1: number;
    other: number;
    color?: string;
    bgColor?:string;
    active?: boolean;
    feCapacity: number;
    beCapacity: number;
    resources: Resource[];
    trackerLinked?: boolean;
    tracker?: { teamId: string; name: string };
    /** @deprecated */
    jiraLinked?: boolean;
    jira?: { teamId: string; name: string };
}

export interface Milestone {
    createdAt: Date;
    id: ID;
    title: string;
}

export interface Ticket {
    id: ID;
    createdAt: Date;
    summary: string;
    description: string;
    name: string;
    parent: string;
    assignee: string;
    ticket: string;
    tickets: Ticket[]
}

export interface BudgetLane {
    id: string;
    createdAt: Date;
    initiatives: Initiative[]
}

export interface ResourcePlan {
    id: ID;
    createdAt: Date;
    name: string;
    weeks: number;
    firstweek: number;
    year: number;
    teams: Team[]
}

export interface MarketValue {
    total: number;
    breakdown: Record<string, number>;
}

export type SavedQuery = {
    name: string;
    keys: string;
    themes: string[];
    blocks?: any[];
    global: boolean;
};

export type WeeklyCapacity = {
    frontEnd?: number;
    backEnd?: number;
    frontEndColorIndex?: number;
    backEndColorIndex?: number;
    frontendModified?: boolean;
    backendModified?: boolean;
};

export interface SpendBuckets {
    pi: number; initiatives: number; epics: number;
    nfr?: number;
    stories: number; improvements: number; tasks: number;
    bugs: number; incidents: number;
    clarifications?: number; specifications?: number; documentation?: number;
    misc: number;
}

export interface EffortResponse {
    piKey: string;
    /** Epic id / link */
    piSummary: string;
    epicKey?: string;
    epicSummary?: string;
    totalSeconds: number;
    spendSeconds: SpendBuckets;     // uses the same buckets type
    included?: EffortIncluded;
    meta?: EffortMeta;
}

export interface EffortIncludedItem {
    key: string;
    summary?: string;
    seconds: number;
    type?: string;
    statusName?: string;
}
export interface EffortIncluded {
    pi?: EffortIncludedItem;
    initiatives?: EffortIncludedItem[];
    epics?: EffortIncludedItem[];
    featureRequests?: EffortIncludedItem[];
    children?: {
        stories?: EffortIncludedItem[];
        improvements?: EffortIncludedItem[];
        tasks?: EffortIncludedItem[];
        bugs?: EffortIncludedItem[];
        incidents?: EffortIncludedItem[];
        clarifications?: EffortIncludedItem[];
        specifications?: EffortIncludedItem[];
        documentation?: EffortIncludedItem[];
        misc?: EffortIncludedItem[];
    };
}
// EffortMeta
export interface EffortMeta {
    startedAt: number
    finishedAt: number
    durationMs: number
    nodeCounts?: { total: number; initiatives: number; epics: number; epicChildren: number }
    source?: 'cache' | 'computed'
    cachedAt?: number
}

export interface InitiativeEffort {
    totalSeconds: number;
    buckets: SpendBuckets;
    included?: EffortIncluded;
    meta?: EffortMeta;
}

export interface Cap {
    gross: number;
    grossFE: number;
    grossBE: number;
    net: number;
    netFE: number;
    netBE: number;
}

export interface Effort {
    frontend: number;
    backend: number;
    total?: number;
}

export interface Margin {
    p1: number;
    other: number;
}