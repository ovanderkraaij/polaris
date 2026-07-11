// src/composables/useMultiFilter.ts
import { Initiative } from '@/classes/businessObjects';
import { Ref, unref } from 'vue';
import { getGroupedBudgetStats, isOverInAnyRelease } from '@/composables/useBudget';

export type FilterMode = 'AND' | 'OR';

export type FilterState = {
    teams: string[];
    domains: string[];
    productManagers: string[];
    drivers: string[];
    themes: string[];
    resources: string[];
    labels: string[];

    hasAssignee: boolean;
    hasDependencies: boolean;
    hasBackend: boolean;
    hasBusinessCase: boolean;
    isCommercial: boolean;
    hasFrontend: boolean;
    hasKanban: boolean;
    hasPitch: boolean;
    hasPlan: boolean;

    budgetLeft: number;
    forecastLeft: number;
    overBudgetLeft: number;
    overForecastLeft: number;
    effortLeftMin: number;

    mvTotal: number;
    evidence_importance: number;
    product_impact: number;
    organization_importance: number;
    buying: boolean;
    using: boolean;
    vision: boolean;
    competition: boolean;
    strategic_pin_override: boolean;

    /** NEW — Business Objectives filters */
    bo_min_value: number;            // slider: 0–10 (“from that value”)
    bo_shown_on_roadmap: boolean;    // checkbox: shown on roadmap

    mode: FilterMode;
};

export const DEFAULT_FILTERS: FilterState = {
    teams: [],
    domains: [],
    productManagers: [],
    drivers: [],
    themes: [],
    resources: [],
    labels: [],

    hasAssignee: false,
    hasDependencies: false,
    hasBackend: false,
    hasBusinessCase: false,
    isCommercial: false,
    hasFrontend: false,
    hasKanban: false,
    hasPitch: false,
    hasPlan: false,

    budgetLeft: 0,
    forecastLeft: 0,
    overBudgetLeft: 0,
    overForecastLeft: 0,
    effortLeftMin: 0,

    mvTotal: 0,
    evidence_importance: 0,
    product_impact: 0,
    organization_importance: 0,
    buying: false,
    using: false,
    vision: false,
    competition: false,
    strategic_pin_override: false,

    bo_min_value: 0,
    bo_shown_on_roadmap: false,

    mode: 'AND',
};

/**
 * NOTE: add `releases` so we can evaluate “over in ANY release”.
 */
export function useMultiFilter(
    filtersRef: Ref<FilterState>,
    allInitiatives: Initiative[],
    releases: any[] = []
) {
    return (initiative: Initiative | undefined): boolean => {
        if (!initiative || typeof initiative !== 'object') return false;

        const budgetStats = getGroupedBudgetStats(initiative.budgetId, allInitiatives);
        const filters = unref(filtersRef);
        if (!filters) return true;

        const normalizeFilterArray = (input: unknown): string[] => {
            if (!Array.isArray(input)) return [];
            return input
                .map((item) => (typeof item === 'string' ? item : (item as any)?.value))
                .filter(Boolean) as string[];
        };

        const match = (filtersArr: string[], values: string[]): boolean => {
            const cleanFilters = normalizeFilterArray(filtersArr);
            if (cleanFilters.length === 0) return true;

            const wantsUnassignedOnly = cleanFilters.includes('unassigned');
            const isUnassigned = values.length === 1 && values[0] === 'unassigned';

            if (wantsUnassignedOnly && cleanFilters.length === 1) {
                return isUnassigned;
            }

            const hasRealTeamMatch = values.some((v) => cleanFilters.includes(v));
            return hasRealTeamMatch || (wantsUnassignedOnly && isUnassigned);
        };

        const teams =
            Array.isArray(initiative.teams) && initiative.teams.length > 0
                ? initiative.teams.map((t: any) => (typeof t === 'string' ? t : t?.abb || ''))
                : ['unassigned'];

        const domains =
            Array.isArray(initiative.domains) && initiative.domains.length > 0
                ? initiative.domains.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const productManagers =
            Array.isArray(initiative.productManagers) && initiative.productManagers.length > 0
                ? initiative.productManagers.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const drivers =
            Array.isArray(initiative.drivers) && initiative.drivers.length > 0
                ? initiative.drivers.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const themes =
            Array.isArray(initiative.themes) && initiative.themes.length > 0
                ? initiative.themes.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const piThemes: string[] =
            Array.isArray(initiative.themes) && initiative.themes.length > 0
                ? initiative.themes.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const resources =
            Array.isArray(initiative.resources) && initiative.resources.length > 0
                ? initiative.resources.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const tagSource = initiative.tags ?? initiative.labels;
        const labels =
            Array.isArray(tagSource) && tagSource.length > 0
                ? tagSource.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                : ['unassigned'];

        const dependencies = Array.isArray(initiative.dependencies) ? initiative.dependencies : [];

        const assignee = initiative.assignee ?? '';
        const kanban = initiative.kanban ?? '';
        const plan = initiative.plan ?? '';
        const pitch = initiative.pitch ?? '';
        const bc = initiative.bc ?? '';
        const commercial = !!initiative.commercial;

        const backend = Number(initiative.bBackEnd ?? 0);
        const frontend = Number(initiative.bFrontEnd ?? 0);
        const spent = Number(initiative.spent ?? 0);
        const budget = Number(initiative.budget ?? 0);

        const mvTotal = Number(initiative.marketValue?.total ?? 0);
        const mvEvidence = Number(initiative.marketValue?.breakdown?.evidence_importance ?? 0);
        const mvImpact = Number(initiative.marketValue?.product_impact ?? 0);
        const mvImportance = Number(initiative.marketValue?.organization_importance ?? 0);
        const mvBuying = Number(initiative.marketValue?.breakdown?.buying ?? 0);
        const mvUsing = Number(initiative.marketValue?.breakdown?.using ?? 0);
        const mvVision = Number(initiative.marketValue?.breakdown?.vision ?? 0);
        const mvCompetition = Number(initiative.marketValue?.breakdown?.competition ?? 0);
        const mvStrategicPin = Number(initiative.marketValue?.breakdown?.strategic_pin_override ?? 0);

        let budgetLeft = 0;
        let forecastLeft = 0;

        if (initiative.budgetId === '0' || !initiative.budgetId) {
            budgetLeft = budget > 0 ? budget - spent : 0;
            forecastLeft = budget > 0 ? budget - (spent + frontend + backend) : 0;
        } else {
            budgetLeft = budgetStats.budget > 0 ? budgetStats.budget - budgetStats.spent : 0;
            forecastLeft =
                budgetStats.budget > 0
                    ? budgetStats.budget - (budgetStats.spent + budgetStats.front + budgetStats.back)
                    : 0;
        }

        // ── BO gating
        const boFilterActive =
            (Number(filters.bo_min_value) || 0) > 0 || !!filters.bo_shown_on_roadmap;

        if (boFilterActive) {
            const min = Number(filters.bo_min_value) || 0;
            const requireShown = !!filters.bo_shown_on_roadmap;

            const boList: any[] = Array.isArray((initiative as any).businessObjectives)
                ? (initiative as any).businessObjectives
                : [];

            const getBoValue = (bo: any) => Number(bo?.marketValue ?? 0);

            const boMatches = boList.some((bo) => {
                const val = getBoValue(bo);
                const shownOk = !requireShown
                    ? true
                    : (bo?.showOnRoadmap === true && bo?.deliveredInRelease === true);
                return val >= min && shownOk;
            });

            if (!boMatches) return false;
        }

        const selectedTeams = normalizeFilterArray(filters.teams);
        const selectedDomains = normalizeFilterArray(filters.domains);
        const selectedProductManagers = normalizeFilterArray(filters.productManagers);
        const selectedDrivers = normalizeFilterArray(filters.drivers);
        const selectedResources = normalizeFilterArray(filters.resources);
        const selectedLabels = normalizeFilterArray(filters.labels);

// Selected filters (normalized)
        const selectedThemes = normalizeFilterArray(filters.themes);

// BO-aware theme match (BO overrides PI)
        const themeMatch = (() => {
            if (selectedThemes.length === 0) return true; // no theme filter active

            // Collect BOs (if any)
            const boList: any[] = Array.isArray((initiative as any).businessObjectives)
                ? (initiative as any).businessObjectives
                : [];

            // Check BOs first (effective themes = bo.themes || piThemes)
            for (const bo of boList) {
                const boThemes: string[] = Array.isArray(bo?.themes)
                    ? bo.themes.map((t: any) => (typeof t === 'string' ? t : t?.value || ''))
                    : [];

                const effective = boThemes.length > 0 ? boThemes : piThemes;
                if (match(selectedThemes, effective)) return true;
            }

            // Fallback: if no BO matched (or there are no BOs), allow PI-level theme match
            return match(selectedThemes, piThemes);
        })();

        const tests: boolean[] = [
            match(selectedTeams, teams),
            match(selectedDomains, domains),
            match(selectedProductManagers, productManagers),
            match(selectedDrivers, drivers),
            themeMatch,
            match(selectedResources, resources),
            match(selectedLabels, labels),

            !filters.budgetLeft || budgetLeft > 0,
            !filters.forecastLeft || forecastLeft > 0,
            !filters.overBudgetLeft || budgetLeft <= 0,

            // ⬇️ NEW: interpret “Over budget forecast” as “over in ANY release”
            !filters.overForecastLeft ||
            isOverInAnyRelease(initiative as any, releases, allInitiatives),

            !filters.hasAssignee || !!assignee,
            !filters.hasDependencies || dependencies.length > 0,
            !filters.hasBackend || backend > 0,
            !filters.hasFrontend || frontend > 0,
            !filters.hasBusinessCase || !!bc,
            !filters.isCommercial || commercial,
            !filters.hasKanban || !!kanban,
            !filters.hasPitch || !!pitch,
            !filters.hasPlan || !!plan,

            !filters.mvTotal || mvTotal >= filters.mvTotal,
            filters.evidence_importance > 0 ? mvEvidence >= filters.evidence_importance : true,
            filters.product_impact > 0 ? mvImpact >= filters.product_impact : true,
            filters.organization_importance > 0 ? mvImportance >= filters.organization_importance : true,
            !filters.buying || mvBuying === 1,
            !filters.using || mvUsing === 1,
            !filters.competition || mvCompetition === 1,
            !filters.vision || mvVision === 1,
            !filters.strategic_pin_override || mvStrategicPin === 1,
        ];

        return filters.mode === 'AND' ? tests.every(Boolean) : tests.some(Boolean);
    };
}

export { type FilterState };