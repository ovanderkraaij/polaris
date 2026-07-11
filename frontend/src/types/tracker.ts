/** Easy Redmine / Polaris tracker API types (aligned with backend adapter). */

export type PlanningItemType = 'featureRequest' | 'issue';

export interface PlanningItem {
    type: PlanningItemType;
    id: number;
    epicId: number;
    title: string;
    description?: string;
    businessValue: number;
    storyPoints?: number;
    status: string;
    labels?: string[];
    linkedFeatureRequestId?: number;
    linkedIssueIds?: number[];
    /** Redmine target version name — maps to roadmap release column title on refresh. */
    fixedVersionName?: string | null;
}

export interface PlanningItemsResponse {
    epicId: number;
    planningItems: PlanningItem[];
    legacy?: LegacyBusinessObjective[];
}

/** Legacy BO row shape still used in roadmap JSON and UI (Phase 3 renames UI). */
export interface LegacyBusinessObjective {
    issueKey: string;
    summary: string;
    description?: string;
    status?: string;
    updatedOn?: string | null;
    marketValue: number;
    storyPoints?: number;
    showOnRoadmap?: boolean;
    deliveredInRelease?: boolean;
    initiative?: string;
    initiativeLink?: string;
    planningItemType?: PlanningItemType;
    linkedFeatureRequestId?: string;
    themes?: string[];
    drivers?: string[];
    bFrontEnd?: number;
    bBackEnd?: number;
    /** Redmine target version name (maps to roadmap release column title). */
    fixedVersionName?: string | null;
}

export interface EpicFetchPayload {
    key: string;
    allowed?: boolean;
    issuetype: string;
    summary: string;
    status: string;
    updatedOn?: string | null;
    description?: string;
    tags?: string[];
    /** @deprecated Same as tags */
    labels?: string[];
    themes?: string[];
    domains?: string[];
    /** Epic Market value CF total from Redmine */
    marketValue?: number;
    businessObjectives?: LegacyBusinessObjective[];
    tickets?: LegacyTrackerTicket[];
    teamIds?: string[];
    productManager?: string | null;
    drives?: Array<{ key?: string; link?: string; summary?: string; title?: string }>;
    error?: string;
    message?: string;
}

export interface LegacyTrackerTicket {
    id?: number;
    link: string;
    key?: string;
    title?: string;
    summary?: string;
    jiraTitle?: string;
    jiraStatus?: string;
    jiraType?: string;
    issuetype?: string;
    description?: string;
    labels?: string[];
    parentLink?: string;
    linkedBOs?: string[];
}

export interface TrackerUser {
    key: string;
    displayName: string;
    emailAddress?: string;
}

export interface TrackerTeam {
    id: string;
    name: string;
}

export interface PortfolioBacklogFeatureRequest {
    id: number;
    subject: string;
    description: string;
    descriptionPreview: string;
    status: string;
    businessValue: number | null;
    updatedOn: string;
    onRoadmap: boolean;
}

export interface PortfolioBacklogEpic {
    id: number;
    subject: string;
    status: string;
    labels: string[];
    /** roadmap commercial theme ids — vehicle-platform, in-cabin-experience, customer-engagement, market-launch */
    themes: string[];
    updatedOn: string;
    onRoadmap: boolean;
    hasNewFeatureRequests: boolean;
    newFeatureRequestCount: number;
    importable: boolean;
    importMode: 'initial' | 'reimport';
    featureRequests: PortfolioBacklogFeatureRequest[];
}

export interface PortfolioBacklogResponse {
    projectId: number | null;
    projectName: string;
    provider: string;
    roadmapEpicCount: number;
    epics: PortfolioBacklogEpic[];
    meta: {
        totalEpicsInPortfolio: number;
        listedEpics: number;
        generatedAt: string;
    };
}
