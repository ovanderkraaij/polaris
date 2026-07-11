// Polaris data + Easy Redmine tracker API
import { ref, computed } from 'vue'
import _ from 'lodash'
import { useStore } from '@/composables/useStore'
import {EffortResponse, Initiative, Release, SavedQuery, Team, type FeatureRequest, type ID} from "../classes/businessObjects";
import {nanoid} from "nanoid";
import {FilterState} from "./useMultiFilter";
import {
    fetchEpicByKey as trackerFetchEpic,
    fetchLinkedFeatureRequests,
    fetchBulkLabels,
    fetchExecutionItems,
    fetchChildrenOfEpic,
    fetchEpicEffort,
    updatePlanningItemValue,
    updateFeatureRequestStoryPoints as trackerUpdateStoryPoints,
    updateEpicMarketValue as trackerUpdateEpicMarketValue,
    updateEpicThemes as trackerUpdateEpicThemes,
    updateEpicPrograms as trackerUpdateEpicPrograms,
    fetchPlanningItemsForEpic,
    unlinkFeatureRequestsFromEpic,
} from '@/composables/useTracker';
import {
    applyTrackerFields,
    applyEpicTrackerSyncPatch,
    epicTrackerSyncPatch,
    legacyBoToFeatureRequest,
    mapLegacyTicketToInitiativeChild,
    mergePersistedFeatureRequests,
} from '@/composables/trackerNormalize';
import type { EpicFetchPayload, LegacyTrackerTicket } from '@/types/tracker';
import {
    applyEffortToEpicCopies,
    collectInitiativesForEpicLink,
    removeEpicFromAllReleases,
} from '@/composables/useEpicRedmineSync';
import {
    clearPlanningCacheForEpic,
    syncPlanningItemsToReleases,
} from '@/composables/usePlanningItems';
import { applyFrMilestonesFromTracker } from '@/composables/frMilestoneSync';
import {
    collabConnected,
    isCollabEnabledForVersion,
    syncDocumentMirror,
} from '@/composables/collab/useCollab';

let pollingInterval: ReturnType<typeof setInterval> | null = null;
// At top of processData.ts (near your current Map)
type EffortCacheEntry = EffortResponse;
const NK = (k: string) => String(k || '').trim().toUpperCase();

// ⬇️ persist the Map on globalThis so HMR or duplicate imports still share it
const g = globalThis as any;
if (!g.__EFFORT_BY_PI__) {
    g.__EFFORT_BY_PI__ = new Map<string, EffortCacheEntry>();
}
const _effortByPi: Map<string, EffortCacheEntry> = g.__EFFORT_BY_PI__;

export type EpicRedmineSyncResult = {
    effortOk: boolean;
    metadataOk: boolean;
    planningOk: boolean;
    /** Epic no longer exists in Redmine — removed from all roadmap release columns. */
    removed?: boolean;
    /** FR ids whose Epic link CF was cleared in Redmine. */
    unlinkedFrCount?: number;
};

export type SavedFilterScope = 'personal' | 'global';
export type SavedFilter = {
    name: string;
    scope: SavedFilterScope;
    filters: FilterState;
    createdAt?: string;
    updatedAt?: string;
    owner?: string | null;
};

type LoadSavedFiltersParams = {
    scope: SavedFilterScope;
    userId?: string; // required when scope === 'personal'
};

type DeleteSavedFilterParams = {
    id: string;
    scope: SavedFilterScope;
    userId?: string; // required when scope === 'personal'
};

type ProcessDataApi = ReturnType<typeof createProcessData>;

function createProcessData() {
    const store = useStore()

    const releases = ref([])
    const developers = ref([])
    const productManagers = ref([])
    const resources = ref([])
    const resourcePlans = ref([])
    const teams = ref([])
    const isStateLoaded = ref(false)
    const isDirty = ref(false)
    const lastSavedHash = ref('')
    const scenarioNames = ref<Record<string, string>>({});
    const existingScenarios = ref<Set<string>>(new Set());
    const switchingScenario = ref(false);

    const labels = ref({
        items: [],
        lastUpdate: new Date(0)
    })

    const allInitiatives = computed(() => {
        return releases.value.flatMap(r => r.initiatives || [])
    })

    function countPlacedEpicsInData(data: { releases?: Array<{ initiatives?: Initiative[] }> }) {
        let n = 0;
        for (const release of data.releases || []) {
            for (const pi of release.initiatives || []) {
                if (!pi?.link || pi.candidate || (pi as Initiative & { _mirrorShell?: boolean })._mirrorShell) {
                    continue;
                }
                if (pi.deliveredInRelease === true) n += 1;
            }
        }
        return n;
    }

    const fetchData = async () => {
        try {
            const res = await fetch(`/api/json/${store.version}.json`)
            const data = await res.json()
            const placed = countPlacedEpicsInData(data);
            if (placed === 0 && Array.isArray(data.releases) && data.releases.length > 0) {
                console.warn(
                    '[roadmap] Loaded file has release columns but no placed epics — board may look empty.'
                );
            }
            if (placed === 0 && (!data.releases || data.releases.length === 0)) {
                console.error(
                    '[roadmap] roadmaps.json has no releases — restore from backup or run rebuild-roadmaps-from-redmine.js'
                );
            }
            processFetchedData(data)
        } catch (err) {
            console.error('Fetch data failed', err)
        }
    }

    const fetchResources = async () => {
        try {
            const res = await fetch('/json/employees.json')
            const data = await res.json()
            developers.value = (data.developers || []).sort()
            productManagers.value = (data.productManagers || []).sort()
        } catch (err) {
            console.error('Fetch resources failed', err)
        }
    }

    const normalizeInitiativeFromStore = (it: Partial<Initiative>): Initiative => {
        const title = it.title || it.trackerTitle || it.jiraTitle || '';
        const status = it.trackerStatus || it.jiraStatus || '';
        const typeName = it.trackerType || it.jiraType || 'Epic';
        return {
            ...it,
            title,
            trackerTitle: it.trackerTitle || it.jiraTitle || title,
            trackerStatus: status,
            trackerType: typeName,
            jiraTitle: it.jiraTitle || it.trackerTitle || title,
            jiraStatus: status,
            jiraType: typeName,
            businessObjectives: it.businessObjectives || [],
            businessObjectivesFetched: !!it.businessObjectivesFetched,
        } as Initiative;
    };

    const processFetchedData = (data) => {
        const rels = (data.releases || []).map((r: any) => ({
            ...r,
            initiatives: (r.initiatives || []).map((i: any) => normalizeInitiativeFromStore(i)),
        }));
        releases.value = rels;
        resources.value = data.resources || []
        teams.value = data.teams || []
        resourcePlans.value = data.resourcePlans || []
        productManagers.value = data.productManagers || []
        labels.value.items = data.labels?.items || []
        labels.value.lastUpdate = data.labels?.lastUpdate
            ? new Date(data.labels.lastUpdate)
            : new Date(0);
        isStateLoaded.value = true

        if (isCollabEnabledForVersion(store.version?.value || 'roadmaps') && collabConnected.value) {
            syncDocumentMirror({
                releases: releases.value,
                resourcePlans: resourcePlans.value,
                teams: teams.value,
                resources: resources.value,
                productManagers: productManagers.value,
                labels: {
                    items: labels.value.items,
                    lastUpdate: labels.value.lastUpdate.toISOString(),
                },
            });
        }
    }

    const applyCollabDocument = (data: Record<string, unknown>) => {
        processFetchedData(data);
    }

    interface SaveDataOptions {
        version?: string;
        data?: object;
    }

    const saveData = async (options: SaveDataOptions = {}) => {
        const version = options.version || store.version?.value || "roadmaps";

        if (isCollabEnabledForVersion(version) && collabConnected.value) {
            isDirty.value = false;
            return;
        }

        const data = options.data || {
            releases: _.cloneDeep(releases.value),
            resources: _.cloneDeep(resources.value),
            teams: _.cloneDeep(teams.value),
            resourcePlans: _.cloneDeep(resourcePlans.value),
            productManagers: _.cloneDeep(productManagers.value),
            labels: {
                items: _.cloneDeep(labels.value.items),
                lastUpdate: labels.value.lastUpdate.toISOString()
            }
        };

        const placedEpics = countPlacedEpicsInData(data);
        if (placedEpics === 0 && (data.releases?.length || 0) > 0) {
            console.warn(
                '⏭️ Skipping save — no placed epics in memory (would wipe roadmaps.json). Reload from server.'
            );
            return;
        }

        try {
            console.log("💾 Saving to", version, `(${placedEpics} placed epics)`);

            const payload = { version, data };

            const res = await fetch('/api/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                const msg = (body as { message?: string }).message || `HTTP ${res.status}`;
                throw new Error(msg);
            }
            console.log('✅ Data saved');
            isDirty.value = false;

        } catch (err) {
            console.error('❌ Save error', err);
            // Keep isDirty so autosave retries after a failed or rejected write
        }
    };

    const startPollingForUpdates = () => {
        if (pollingInterval) clearInterval(pollingInterval);

        pollingInterval = setInterval(async () => {
            if (isCollabEnabledForVersion(store.version?.value || 'roadmaps') && collabConnected.value) {
                return;
            }
            if (switchingScenario?.value || isDirty.value) return; // 👈 Skip while switching or unsaved

            console.log("Polling backend version ", store.version);

            try {
                const res = await fetch(`/api/roadmaps/${store.version}`);
                if (!res.ok) return;

                const data = await res.json();

                const current = {
                    releases: releases.value,
                    resourcePlans: resourcePlans.value,
                    teams: teams.value,
                    resources: resources.value,
                    productManagers: productManagers.value,
                    labels: labels.value
                };

                const incoming = {
                    releases: data.releases,
                    resourcePlans: data.resourcePlans,
                    teams: data.teams,
                    resources: data.resources,
                    productManagers: data.productManagers,
                    labels: {
                        items: data.labels?.items || [],
                        lastUpdate: data.labels?.lastUpdate ? new Date(data.labels.lastUpdate) : new Date(0)
                    }                };

                if (!_.isEqual(current, incoming)) {
                    releases.value.splice(0, releases.value.length, ...(data.releases || []));
                    resourcePlans.value.splice(0, resourcePlans.value.length, ...(data.resourcePlans || []));
                    teams.value.splice(0, teams.value.length, ...(data.teams || []));
                    resources.value.splice(0, resources.value.length, ...(data.resources || []));
                    productManagers.value.splice(0, productManagers.value.length, ...(data.productManagers || []));
                    labels.value.items = incoming.labels.items || [];
                    labels.value.lastUpdate = incoming.labels.lastUpdate ? new Date(incoming.labels.lastUpdate) : new Date(0);
                }
            } catch (err) {
                console.error('Polling error', err);
            }
        }, 5000);
    };

    const stopPollingForUpdates = () => {
        if (pollingInterval) {
            clearInterval(pollingInterval);
            pollingInterval = null;
            console.log("🛑 Stopped polling");
        }
    };

    const pollActiveUsers = (activeUsersRef) => {
        setInterval(async () => {
            try {
                const res = await fetch('/api/active-users')
                if (res.ok) {
                    activeUsersRef.value = await res.json()
                }
            } catch (err) {
                console.warn('Active users polling failed', err)
            }
        }, 5000)
    }

    const loadScenarioNames = async () => {
        try {
            const res = await fetch('/api/scenario-names');
            if (!res.ok) throw new Error('Failed to load scenario names');
            const names = await res.json();
            scenarioNames.value = names;

            const verifiedScenarios = new Set();

            // 🧠 Check each scenario file exists
            for (const key of Object.keys(names)) {
                const trimmed = names[key]?.trim();
                if (!trimmed) continue;

                const fileRes = await fetch(`/api/json/${key}.json`);
                if (fileRes.ok) {
                    verifiedScenarios.add(key);
                }
            }

            existingScenarios.value = verifiedScenarios;
        } catch (err) {
            console.error('Could not load scenario names', err);
        }
    };

    const saveScenarioNames = async () => {
        try {
            await fetch('/api/scenario-names', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(scenarioNames.value),
            });
        } catch (err) {
            console.error('Could not save scenario names', err);
        }
    };

    const fetchFeatureRequestsForInitiative = async (initiative: Initiative) => {
        if (initiative?.candidate === true) return;
        if (!initiative.link) {
            console.warn(`⚠️ Skipping feature request fetch — no Epic link`);
            return;
        }
        if (initiative.businessObjectivesFetched) return;

        try {
            const bos = await fetchLinkedFeatureRequests(initiative.link);
            const existing = initiative.businessObjectives || [];
            const combined = [...existing, ...bos.map(legacyBoToFeatureRequest)];
            const unique = new Map<string, FeatureRequest>();

            for (const bo of combined) {
                const key = bo?.issueKey || bo?.id;
                if (!key) continue;
                if (!unique.has(key)) unique.set(key, bo);
            }

            initiative.businessObjectives = Array.from(unique.values()).sort((a, b) =>
                a.summary.localeCompare(b.summary)
            );
            initiative.businessObjectivesFetched = true;
        } catch (err) {
            console.error(`❌ Failed to fetch feature requests for ${initiative.link}`, err);
        }
    };

    const fetchBusinessObjectivesForInitiative = fetchFeatureRequestsForInitiative;

    async function refreshAllLabels(labelsObj, initiatives) {
        const issueKeys = initiatives.map(i => i.link).filter(Boolean);

        try {
            const data = await fetchBulkLabels(issueKeys);
            const tagMap = new Map(
                data.map((r) => [r.issueKey, [...(r.tags ?? r.labels ?? [])].sort()])
            );
            const allTags = new Set<string>();

            for (const initiative of initiatives) {
                if (tagMap.has(initiative.link)) {
                    const initiativeTags = tagMap.get(initiative.link)!;
                    initiative.tags = initiativeTags;
                    initiative.labels = initiativeTags;
                    initiative.labelsFetched = true;
                    initiativeTags.forEach((tag) => allTags.add(tag));
                }
            }

            labelsObj.items = Array.from(allTags).sort();
            labelsObj.lastUpdate = new Date();
        } catch (err) {
            console.error('❌ Failed to refresh tags from tracker:', err);
        }
    }

    async function refreshAllFeatureRequests(initiatives: Initiative[]) {
        const links = [
            ...new Set(
                (initiatives || [])
                    .filter((i) => !i?.candidate && i?.link)
                    .map((i) => String(i.link)),
            ),
        ];
        if (!links.length) return;
        try {
            await syncPlanningItemsToReleases(releases.value, links, {
                lastUpdateWins: true,
                dropMissingFromTracker: true,
            });
        } catch (err) {
            console.error('❌ Failed to refresh feature requests:', err);
        }
    }

    async function refreshAllBusinessObjectives(initiatives: Initiative[]) {
        return refreshAllFeatureRequests(initiatives);
    }

    /**
     * Canonical Redmine → Polaris sync for one epic (all release columns):
     * effort/spent, epic metadata, FR list (add/update/remove; tracker is source of truth).
     */
    async function syncEpicFromRedmine(
        epicLink: string,
        targetReleases: Release[] = releases.value,
    ): Promise<EpicRedmineSyncResult> {
        const key = String(epicLink || '').trim();
        const result: EpicRedmineSyncResult = {
            effortOk: true,
            metadataOk: true,
            planningOk: true,
        };
        if (!key) return result;

        const hadCopies = collectInitiativesForEpicLink(targetReleases, key).length > 0;

        let issue: EpicFetchPayload | null = null;
        try {
            issue = await fetchEpicByKey(key);
        } catch (err: unknown) {
            const status = (err as { status?: number })?.status;
            if (status === 404) {
                issue = {
                    key,
                    allowed: false,
                    issuetype: 'unknown',
                    summary: '',
                    status: 'unknown',
                    error: 'EPIC_NOT_FOUND',
                };
            } else {
                result.metadataOk = false;
                console.warn('[syncEpicFromRedmine] epic lookup failed for', key, err);
            }
        }

        if (issue && issue.allowed === false) {
            let unlinkedFrCount = 0;
            try {
                const unlink = await unlinkFeatureRequestsFromEpic(key);
                if (unlink.success && Array.isArray(unlink.unlinked)) {
                    unlinkedFrCount = unlink.unlinked.length;
                } else if (!unlink.success) {
                    console.warn(
                        '[syncEpicFromRedmine] could not clear stale FR epic links for',
                        key,
                        unlink.error
                    );
                }
            } catch (err) {
                console.warn(
                    '[syncEpicFromRedmine] unlink feature requests failed for',
                    key,
                    err
                );
            }

            if (hadCopies) {
                removeEpicFromAllReleases(targetReleases, key);
                clearPlanningCacheForEpic(key);
                _effortByPi.delete(NK(key));
            }
            if (targetReleases === releases.value) {
                releases.value = [...releases.value];
            }
            return {
                effortOk: false,
                metadataOk: false,
                planningOk: true,
                removed: hadCopies,
                unlinkedFrCount,
            };
        }

        const targets = collectInitiativesForEpicLink(targetReleases, key);

        try {
            const res = await fetchEffort(key, { refresh: true });
            applyEffortToEpicCopies(targetReleases, key, res);
        } catch (err) {
            result.effortOk = false;
            console.warn('[syncEpicFromRedmine] effort refresh failed for', key, err);
        }

        try {
            if (targets.length) {
                await syncEpicFromTracker(key, targets);
            }
        } catch (err) {
            result.metadataOk = false;
            console.warn('[syncEpicFromRedmine] metadata sync failed for', key, err);
        }

        try {
            result.planningOk = await syncPlanningItemsToReleases(targetReleases, [key], {
                lastUpdateWins: true,
                dropMissingFromTracker: true,
                refresh: true,
            });
            applyFrMilestonesFromTracker(targetReleases, key);
        } catch (err) {
            result.planningOk = false;
            console.warn('[syncEpicFromRedmine] planning sync failed for', key, err);
        }

        if (targetReleases === releases.value) {
            releases.value = [...releases.value];
        }
        return result;
    }

    async function fetchPlanningItemsForInitiative(initiative: Initiative) {
        if (!initiative?.link || initiative.candidate) return;
        try {
            const { planningItems } = await fetchPlanningItemsForEpic(initiative.link);
            initiative.planningItems = planningItems;
            initiative.planningItemsFetched = true;
        } catch (err) {
            console.error(`❌ Failed to fetch planning items for ${initiative.link}`, err);
        }
    }

    async function fetchReadingPackageEpicsForPI(piKey: string) {
        return fetchExecutionItems(piKey);
    }

    async function fetchEpicByKey(key: string) {
        return trackerFetchEpic(key);
    }

    /** @deprecated Use fetchEpicByKey */
    const fetchJiraIssueByKey = fetchEpicByKey;

    async function fetchJiraIssueLiberal(key: string) {
        try {
            return await trackerFetchEpic(key);
        } catch {
            return null;
        }
    }

    function convertTrackerEpicToInitiative(
        issue: EpicFetchPayload,
        allTeams: Array<{ abb: string; jira?: { teamId?: string }; tracker?: { teamId?: string }; label?: string }> = []
    ): Initiative {
        const matchedAbb = (() => {
            const ids = Array.isArray(issue.teamIds) ? issue.teamIds.map(String) : [];
            if (!ids.length) return null;
            const hit = allTeams.find((t) => {
                const tid = t?.tracker?.teamId ?? t?.jira?.teamId;
                return tid && ids.includes(String(tid));
            });
            return hit?.abb ?? null;
        })();

        // 2) Product Manager (abbr) from BE
        const pmAbbr = typeof issue.productManager === 'string' ? issue.productManager : null;

        // 3) ✅ Map Business Objectives to FE shape (restore previous logic)
        const businessObjectives = Array.isArray(issue.businessObjectives)
            ? issue.businessObjectives.map((bo) => legacyBoToFeatureRequest(bo))
            : [];

        const tickets = Array.isArray(issue.tickets)
            ? issue.tickets.map((t) => mapLegacyTicketToInitiativeChild(t, issue.key))
            : [];

        // 5) Drives (optional – keep if you surface them)
        const drives = Array.isArray(issue.drives)
            ? issue.drives.map((d: any) => ({
                link: d.key || d.link || d,
                title: d.summary ?? d.key ?? d.link ?? ''
            }))
            : [];

        const base = applyTrackerFields(
            {
            createdAt: new Date(),
            id: crypto.randomUUID() as ID,
            type: 'initiative',
            },
            {
                summary: issue.summary,
                status: issue.status,
                issuetype: issue.issuetype,
                key: issue.key,
            }
        );

        const i: Initiative = {
            ...base,
            title: base.title!,
            trackerTitle: base.trackerTitle!,
            trackerStatus: base.trackerStatus!,
            trackerType: base.trackerType!,
            jiraTitle: base.jiraTitle!,
            jiraStatus: base.jiraStatus!,
            jiraType: base.jiraType!,
            candidate: false,
            description: issue.description || '',
            marketValue: {} as any,
            status: 0,
            statusIndex: 0,
            link: issue.key,
            kanban: '',
            plan: '',
            assignee: '',
            resources: [],
            drivers: [],
            productManagers: pmAbbr ? [pmAbbr] : [],
            budget: 0,
            budgetId: '',
            budgetIndex: 0,
            spent: 0,
            remaining: 0,
            effort: 0,
            bFrontEnd: 0,
            bBackEnd: 0,
            teams: matchedAbb ? [matchedAbb] : [],
            themes: Array.isArray(issue.themes) ? [...issue.themes] : [],
            domains: Array.isArray(issue.domains) ? [...issue.domains] : [],
            revenue: 0,
            commercial: false,
            pitch: '',
            bc: '',
            dependency_visible: false,
            dependencies: [],
            // ✅ BOs back
            businessObjectives,
            businessObjectivesFetched: businessObjectives.length > 0,
            // ✅ Children in place
            tickets,
            ticketsFetched: true,
            // pass through
            linkedBOs: [],
            deliveredInRelease: false,
            tags: Array.isArray(issue.tags)
                ? issue.tags
                : Array.isArray(issue.labels)
                  ? issue.labels
                  : [],
            labels: Array.isArray(issue.tags)
                ? issue.tags
                : Array.isArray(issue.labels)
                  ? issue.labels
                  : [],
            labelsFetched: !!(issue.tags?.length || issue.labels?.length),
            drives
        };
        i.trackerUpdatedOn = issue.updatedOn ? String(issue.updatedOn) : '';

        return i;
    }

    /** @deprecated Use convertTrackerEpicToInitiative */
    const convertJiraTicketToInitiative = convertTrackerEpicToInitiative;

    async function fetchInitiativesDrivingPI(keys: string[]): Promise<any[]> {
        try {
            const query = keys.map(encodeURIComponent).join(',');
            const response = await fetch(`/api/tracker/drivers?keys=${query}`);

            if (!response.ok) {
                throw new Error(`Failed to fetch initiatives driving: HTTP ${response.status}`);
            }

            const data = await response.json();
            console.log('[Jira] Initiatives driving PI:', data);
            return data;
        } catch (error) {
            console.warn('[Jira] Error fetching initiatives driving PI:', error);
            return [];
        }
    }

    async function saveGlobalQuery(query: SavedQuery) {
        return await fetch('/api/ganttQueries', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(query)
        });
    }

    async function getGlobalQueries(): Promise<SavedQuery[]> {
        const res = await fetch('/api/ganttQueries');
        return res.ok ? await res.json() : [];
    }

    async function deleteGlobalQuery(name) {
        await fetch(`/api/ganttQueries/${encodeURIComponent(name)}`, {
            method: 'DELETE',
        });
    }

    async function fetchTicketsForInitiative(initiative) {
        // Candidates don’t have Jira children
        if (initiative?.candidate === true) return;
        if (!initiative?.link) return;

        const incoming = await fetchChildrenOfEpic(initiative.link);

        const existing = Array.isArray(initiative.tickets) ? initiative.tickets : [];
        const existingByKey = new Map(existing.map(t => [t.link, t]));

        // Merge incoming with existing but PRESERVE important local fields
        const merged = incoming.map(inT => {
            const prev = existingByKey.get(inT.link);

            // Preserve linkedBOs if Jira payload doesn't contain them (usual case)
            const linkedBOs =
                Array.isArray(inT.linkedBOs) && inT.linkedBOs.length > 0
                    ? inT.linkedBOs
                    : Array.isArray(prev?.linkedBOs)
                        ? prev.linkedBOs
                        : [];

            // Preserve teamNotes (per-team notes map) if you added that client-side
            const teamNotes = prev?.teamNotes ?? {};

            // deliveredInRelease should follow whether it’s linked to at least one BO
            const deliveredInRelease =
                linkedBOs.length > 0 || prev?.deliveredInRelease === true;

            // Merge: incoming Jira fields win for canonical stuff; local fields are preserved above
            return {
                ...prev,      // keep any local-only fields
                ...inT,       // Jira truth (title/status/etc.)
                linkedBOs,    // preserve/union logic
                teamNotes,    // preserve
                deliveredInRelease
            };
        });

        // Also keep any local tickets that Jira didn’t return this time
        for (const [k, prev] of existingByKey) {
            if (!merged.some(t => t.link === k)) {
                merged.push(prev);
            }
        }

        initiative.tickets = merged;
        initiative.ticketsFetched = true;
    }

    async function updateFeatureRequestValue(issueKey: string, value: number) {
        if (!issueKey) return false;
        try {
            return await updatePlanningItemValue(issueKey, value);
        } catch (err) {
            console.error('❌ Failed to update planning item value:', err);
            return false;
        }
    }

    async function updateFeatureRequestStoryPoints(issueKey: string, value: number) {
        if (!issueKey) return false;
        try {
            return await trackerUpdateStoryPoints(issueKey, value);
        } catch (err) {
            console.error('❌ Failed to update FR story points:', err);
            return false;
        }
    }

    const updateBOMarketValue = updateFeatureRequestValue;
    const updateBOStoryPoints = updateFeatureRequestStoryPoints;

    async function updateEpicMarketValue(epicLink: string, total: number) {
        if (!epicLink || !Number.isFinite(Number(total))) return false;
        try {
            return await trackerUpdateEpicMarketValue(epicLink, Number(total));
        } catch (err) {
            console.error('❌ Failed to update epic market value in tracker:', err);
            return false;
        }
    }

    async function updateEpicThemes(epicLink: string, themes: string[]) {
        if (!epicLink) return false;
        try {
            return await trackerUpdateEpicThemes(
                epicLink,
                Array.isArray(themes) ? themes : []
            );
        } catch (err) {
            console.error('❌ Failed to update epic themes in tracker:', err);
            return false;
        }
    }

    async function updateEpicPrograms(epicLink: string, programs: string[]) {
        if (!epicLink) return false;
        try {
            return await trackerUpdateEpicPrograms(
                epicLink,
                Array.isArray(programs) ? programs : []
            );
        } catch (err) {
            console.error('❌ Failed to update epic programs in tracker:', err);
            return false;
        }
    }

    /**
     * Last-update-wins: pull epic fields shown on the roadmap from Redmine onto every
     * initiative instance passed in (caller should include all release columns).
     */
    async function syncEpicFromTracker(epicKey: string, targets: Initiative[]) {
        if (!epicKey || !targets?.length) return;
        const issue = await fetchEpicByKey(epicKey);
        if (!issue || issue.allowed === false) return;

        const patch = epicTrackerSyncPatch(issue);
        for (const init of targets) {
            applyEpicTrackerSyncPatch(init, patch);
        }
    }

    /** @deprecated Use syncEpicFromTracker */
    const syncEpicThemesAndProgramsFromTracker = syncEpicFromTracker;

    async function fetchEffort(piKey: string, opts?: { refresh?: boolean }) {
        const payload = await fetchEpicEffort(piKey, opts);
        seedEffortCache(piKey, payload);
        return payload;
    }

    // ─────────────────────────────────────────────────────────────────────────────
// User preferences (localStorage, guarded) + soft metrics
// ─────────────────────────────────────────────────────────────────────────────
    type Json = Record<string, unknown>;

    function safeGetStorage(): Storage | null {
        try {
            if (typeof window === 'undefined') return null;
            if (!('localStorage' in window)) return null;
            // Test write (some environments allow read but block write)
            const k = '__ls_probe__' + Math.random().toString(36).slice(2);
            window.localStorage.setItem(k, '1');
            window.localStorage.removeItem(k);
            return window.localStorage;
        } catch {
            return null;
        }
    }

    const LS = safeGetStorage();
    const PREFS_KEY = 'roadmap.prefs.v1';
    const METRICS_KEY = 'roadmap.metrics.v1';

// read helpers
    function readJson(key: string): Json {
        if (!LS) return {};
        try {
            const raw = LS.getItem(key);
            return raw ? (JSON.parse(raw) as Json) : {};
        } catch {
            return {};
        }
    }
    function writeJson(key: string, value: Json) {
        if (!LS) return;
        try {
            LS.setItem(key, JSON.stringify(value));
        } catch {
            // swallow — storage could be full or unavailable
        }
    }

    function getUserPref<T = unknown>(path: string, fallback: T): T {
        // path like: "prefs.viewMode.objectivesIn"
        const obj = readJson(PREFS_KEY);
        const parts = path.split('.');
        let cur: any = obj;
        for (const p of parts) {
            if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
            else return fallback;
        }
        return (cur as T) ?? fallback;
    }

    function setUserPref<T = unknown>(path: string, value: T): void {
        const obj = readJson(PREFS_KEY);
        const parts = path.split('.');
        let cur: any = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i];
            if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
            cur = cur[p];
        }
        cur[parts[parts.length - 1]] = value as any;
        writeJson(PREFS_KEY, obj);
    }

    function bumpMetric(path: string): void {
        const obj = readJson(METRICS_KEY);
        const parts = path.split('.');
        let cur: any = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i];
            if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
            cur = cur[p];
        }
        const leaf = parts[parts.length - 1];
        cur[leaf] = (typeof cur[leaf] === 'number' ? cur[leaf] : 0) + 1;
        writeJson(METRICS_KEY, obj);
    }

    function getHistoric(piKey: string): { totalSeconds: number; meta?: any } | null {
        const hit = _effortByPi.get(NK(piKey));
        return hit ? { totalSeconds: hit.totalSeconds, meta: hit.meta } : null;
    }

    function getHistoricBreakdown(piKey: string): {
        spendSeconds: Record<string, number>;
        included?: any;
        meta?: any;
    } | null {
        const hit = _effortByPi.get(NK(piKey));
        return hit
            ? { spendSeconds: hit.spendSeconds, included: hit.included, meta: hit.meta }
            : null;
    }

    function seedEffortCache(piKey: string, payload: EffortResponse) {
        _effortByPi.set(NK(piKey), payload);
    }

    // tiny helper to conditionally add x-user
    function userHeader(scope: SavedFilterScope, currentUser?: string) {
        return scope === 'personal' && currentUser
            ? { 'x-user': currentUser }
            : {};
    }

    // 1) LOAD
    async function loadSavedFilters(
        scope: SavedFilterScope,
        currentUser?: string
    ): Promise<SavedFilter[]> {
        const res = await fetch(`/api/filters?scope=${scope}`, {
            headers: userHeader(scope, currentUser)
        });
        if (!res.ok) return [];
        const list = await res.json();
        return Array.isArray(list) ? list.slice(0, 50) : [];
    }

    // (optional convenience)
    async function loadAllSavedFilters(currentUser?: string): Promise<{ personal: SavedFilter[]; global: SavedFilter[] }> {
        const res = await fetch(`/api/filters/all`, {
            headers: userHeader('personal', currentUser) // only matters for the personal part
        });
        if (!res.ok) return { personal: [], global: [] };
        return res.json();
    }

    // 2) SAVE (UPSERT)
    async function saveOrUpdateSavedFilter(
        entry: SavedFilter,
        currentUser?: string
    ): Promise<{ ok: boolean; error?: string; list?: SavedFilter[] }> {
        const res = await fetch('/api/filters', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...userHeader(entry.scope, currentUser),
            },
            body: JSON.stringify({
                name: entry.name,
                scope: entry.scope,
                filters: entry.filters,
            }),
        });

        let payload: any = null;
        try { payload = await res.json(); } catch (_) {}

        if (!res.ok) {
            return { ok: false, error: payload?.error || 'Save failed' };
        }
        return { ok: true, list: Array.isArray(payload?.list) ? payload.list : undefined };
    }

    // 3) DELETE
    /**
     * Import a new Epic into Polaris, or re-import FRs for an Epic already on the roadmap.
     */
    async function importEpicFromTracker(
        epicId: string | number,
        options: { releases: typeof releases.value; teams: typeof teams.value }
    ): Promise<{
        mode: 'initial' | 'reimport';
        initiative?: Initiative;
        updatedCount: number;
    }> {
        const key = String(epicId).trim();
        const matching = (options.releases || [])
            .flatMap((r) => r.initiatives || [])
            .filter(
                (i) =>
                    String(i.link) === key &&
                    !i.candidate &&
                    i.deliveredInRelease === true &&
                    !(i as Initiative & { _mirrorShell?: boolean })._mirrorShell
            );

        if (matching.length > 0) {
            await syncEpicFromRedmine(key);
            const copies = collectInitiativesForEpicLink(releases.value, key).filter(
                (i) =>
                    i.deliveredInRelease === true &&
                    !(i as Initiative & { _mirrorShell?: boolean })._mirrorShell,
            );
            return { mode: 'reimport', updatedCount: copies.length || matching.length };
        }

        const issue = await fetchEpicByKey(key);
        if (!issue || issue.allowed === false) {
            throw new Error(
                issue?.message || 'Only Epic tickets can be imported into Polaris.'
            );
        }

        const initiative = convertTrackerEpicToInitiative(issue, options.teams || []);
        initiative.deliveredInRelease = true;
        initiative.businessObjectivesFetched = true;
        return { mode: 'initial', initiative, updatedCount: 0 };
    }

    async function deleteSavedFilter(
        name: string,
        scope: SavedFilterScope,
        currentUser?: string
    ): Promise<{ ok: boolean; error?: string; list?: SavedFilter[] }> {
        const res = await fetch(`/api/filters/${scope}/${encodeURIComponent(name)}`, {
            method: 'DELETE',
            headers: userHeader(scope, currentUser),
        });

        let payload: any = null;
        try { payload = await res.json(); } catch (_) {}

        if (!res.ok) {
            return { ok: false, error: payload?.error || 'Delete failed' };
        }
        return { ok: true, list: Array.isArray(payload?.list) ? payload.list : undefined };
    }

    return {
        fetchData,
        refreshAllLabels,
        refreshAllFeatureRequests,
        refreshAllBusinessObjectives,
        fetchFeatureRequestsForInitiative,
        fetchPlanningItemsForInitiative,
        fetchEpicByKey,
        convertTrackerEpicToInitiative,
        fetchResources,
        saveData,
        releases,
        resourcePlans,
        teams,
        resources,
        developers,
        productManagers,
        labels,
        isStateLoaded,
        isDirty,
        allInitiatives,
        fetchJiraIssueByKey,
        convertJiraTicketToInitiative,
        updateFeatureRequestValue,
        fetchInitiativesDrivingPI,
        startPollingForUpdates,
        stopPollingForUpdates,
        pollActiveUsers,
        scenarioNames,
        loadScenarioNames,
        saveScenarioNames,
        existingScenarios,
        switchingScenario,
        fetchBusinessObjectivesForInitiative,
        fetchTicketsForInitiative,
        saveGlobalQuery,
        getGlobalQueries,
        deleteGlobalQuery,
        updateBOMarketValue,
        updateBOStoryPoints,
        updateFeatureRequestStoryPoints,
        updateEpicMarketValue,
        updateEpicThemes,
        updateEpicPrograms,
        syncEpicFromTracker,
        syncEpicThemesAndProgramsFromTracker,
        fetchEffort,
        getUserPref,
        setUserPref,
        bumpMetric,
        getHistoric,
        getHistoricBreakdown,
        seedEffortCache,
        loadSavedFilters,
        loadAllSavedFilters,
        saveOrUpdateSavedFilter,
        deleteSavedFilter,
        importEpicFromTracker,
        syncEpicFromRedmine,
        applyCollabDocument,
    }
}

/** Single shared store — each `processData()` call must see the same releases/isDirty. */
export function processData(): ProcessDataApi {
    const g = globalThis as typeof globalThis & { __POLARIS_PROCESS_DATA__?: ProcessDataApi };
    if (!g.__POLARIS_PROCESS_DATA__) {
        g.__POLARIS_PROCESS_DATA__ = createProcessData();
    }
    return g.__POLARIS_PROCESS_DATA__;
}
export { processData as useProcessData };