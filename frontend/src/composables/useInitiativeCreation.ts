import { nanoid } from 'nanoid';
import type { Initiative } from '@/classes/businessObjects';
import { processData } from '@/composables/processData';

export function useInitiativeCreation() {
    const { fetchEpicByKey, convertTrackerEpicToInitiative } = processData();

    function defaultInitiativeFields(): Omit<Initiative, 'title'> {
        return {
            id: nanoid(),
            commercial: false,
            createdAt: new Date(),
            description: '',
            status: 0,
            statusIndex: 0,
            labels: [],
            link: '',
            domains: [],
            teams: [],
            themes: [],
            drivers: [],
            resources: [],
            kanban: '',
            plan: '',
            assignee: '',
            revenue: 0,
            budget: 0,
            budgetId: '',
            budgetIndex: 0,
            spent: 0,
            remaining: 0,
            pitch: '',
            bc: '',
            bFrontEnd: 0,
            bBackEnd: 0,
            effort: 0,
            marketValue: 0,
            dependency_visible: false,
            dependencies: [],
            hideOnRoadmap: false,
            productManagers: [],
            businessObjectives: [],
            businessObjectivesFetched: false,
            trackerTitle: '',
            trackerStatus: '',
            trackerType: 'Epic',
            jiraTitle: '',
            jiraStatus: '',
            jiraType: 'Epic',
        };
    }

    function normalizeInitiative(
        partial: Partial<Initiative>,
        isCandidate: boolean = false
    ): Initiative {
        return {
            ...defaultInitiativeFields(),
            ...partial,
            id: nanoid(),
            createdAt: partial.createdAt || new Date(),
            candidate: isCandidate,
        };
    }

    async function createEpicFromKey(
        input: string,
        isCommercial = false
    ): Promise<Initiative> {
        const ticket = await fetchEpicByKey(input);
        if (ticket && ticket.allowed !== false) {
            return normalizeInitiative(
                convertTrackerEpicToInitiative(ticket),
                isCommercial
            );
        }
        return normalizeInitiative({ title: input }, isCommercial);
    }

    /** @deprecated Use createEpicFromKey */
    const createInitiativeFromJiraKey = createEpicFromKey;

    async function importToRoadmap(raw: Partial<Initiative>, allInitiatives: Initiative[]) {
        const key = raw.link || raw.id || raw.title;
        const existing = allInitiatives.find((i) => i.link === key);
        if (existing) return existing;

        const initiative = await createEpicFromKey(String(key));
        allInitiatives.push(initiative);
        return initiative;
    }

    return {
        importToRoadmap,
        normalizeInitiative,
        createEpicFromKey,
        createInitiativeFromJiraKey,
    };
}
