import { ref } from 'vue';
import type { FeatureRequest, Initiative, PlanningItemRef, Release } from '@/classes/businessObjects';
import type { PlanningItem, PlanningItemType } from '@/types/tracker';
import { fetchPlanningItemsForEpic } from '@/composables/useTracker';
import { normalizeStoryPoints } from '@/constants/storyPoints';
import {
    legacyBoToFeatureRequest,
    mergePersistedFeatureRequests,
    type MergeFeatureRequestOptions,
} from '@/composables/trackerNormalize';

/** Global cache: epic link → deduped planning rows */
const planningByEpic = ref<Record<string, FeatureRequest[]>>({});
const planningLoadGen = ref(0);

export function planningSelectionId(
    epicLink: string,
    type: PlanningItemType,
    id: string | number
): string {
    return `${epicLink}::${type}::${id}`;
}

export function parsePlanningSelectionKey(selKey: string): {
    epicLink: string;
    type?: PlanningItemType;
    id: string;
    issueKey: string;
} {
    const parts = selKey.split('::');
    if (parts.length >= 3) {
        const epicLink = parts[0];
        const type = parts[1] as PlanningItemType;
        const id = parts.slice(2).join('::');
        return { epicLink, type, id, issueKey: id };
    }
    const epicLink = parts[0] || '';
    const issueKey = parts[1] || '';
    return { epicLink, issueKey };
}

export function planningItemToFeatureRequest(
    item: PlanningItem,
    epic: Pick<Initiative, 'link' | 'title' | 'trackerTitle' | 'jiraTitle'>
): FeatureRequest {
    const epicLink = String(epic.link);
    const id = String(item.id);
    return {
        issueKey: id,
        id,
        releaseId: '',
        deliveredInRelease: false,
        showOnRoadmap: false,
        rTitle: item.title,
        rSummary: item.title,
        summary: item.title,
        description: item.description || item.title,
        marketValue: Number(item.businessValue) || 0,
        storyPoints: normalizeStoryPoints(item.storyPoints),
        bFrontEnd: 0,
        bBackEnd: 0,
        themes: [],
        drivers: [],
        planningItemType: item.type,
        linkedFeatureRequestId:
            item.linkedFeatureRequestId != null
                ? String(item.linkedFeatureRequestId)
                : undefined,
        initiativeLink: epicLink,
        initiativeTitle:
            epic.trackerTitle || epic.jiraTitle || epic.title || epicLink,
        fixedVersionName: item.fixedVersionName ?? null,
    };
}

export function getPlanningCacheForEpic(epicLink: string): FeatureRequest[] {
    return planningByEpic.value[epicLink] || [];
}

/**
 * Fetch deduped planning items from tracker API and merge release-local flags.
 */
export async function loadPlanningItemsForEpics(
    epicLinks: string[],
    epicMeta: Map<string, Pick<Initiative, 'link' | 'title' | 'trackerTitle' | 'jiraTitle'>>,
    opts?: { refresh?: boolean },
): Promise<string[]> {
    const gen = ++planningLoadGen.value;
    const unique = [...new Set(epicLinks.filter(Boolean))];
    const loaded: string[] = [];

    await Promise.all(
        unique.map(async (link) => {
            try {
                const { planningItems, legacy } = await fetchPlanningItemsForEpic(link, {
                    refresh: !!opts?.refresh,
                });
                const epic = epicMeta.get(link) || { link, title: link };
                const rows =
                    planningItems.length > 0
                        ? planningItems.map((p) => planningItemToFeatureRequest(p, epic))
                        : (legacy || []).map((b) => legacyBoToFeatureRequest(b));
                if (gen === planningLoadGen.value) {
                    planningByEpic.value = {
                        ...planningByEpic.value,
                        [link]: rows,
                    };
                    loaded.push(link);
                }
            } catch (e) {
                console.warn(`[planning] failed to load epic ${link}`, e);
            }
        })
    );
    return loaded;
}

function cleanupTicketsForInitiative(initiative: Initiative) {
    const validBOKeys = new Set(
        (initiative.businessObjectives || []).map((b) => String(b.issueKey)),
    );
    if (!Array.isArray(initiative.tickets)) return;
    for (const t of initiative.tickets) {
        t.linkedBOs = Array.isArray(t.linkedBOs)
            ? t.linkedBOs.filter((k) => validBOKeys.has(String(k)))
            : [];
        t.deliveredInRelease = t.linkedBOs.length > 0;
    }
}

function applyPlanningCacheToInitiative(
    epic: Initiative,
    opts: MergeFeatureRequestOptions | undefined,
    loadedFromTracker: boolean,
) {
    if (!epic?.link || epic.candidate) return;
    const cached = getPlanningCacheForEpic(epic.link);
    const existing = Array.isArray(epic.businessObjectives) ? epic.businessObjectives : [];
    const mergeOpts: MergeFeatureRequestOptions = {
        ...opts,
        dropMissingFromTracker: loadedFromTracker && !!opts?.dropMissingFromTracker,
    };
    epic.businessObjectives = mergePersistedFeatureRequests(existing, cached, mergeOpts);
    epic.businessObjectivesFetched = true;
    epic.planningItems = epic.businessObjectives.map((fr) => ({
        type: fr.planningItemType || 'featureRequest',
        id: Number(fr.issueKey),
        epicId: Number(epic.link) || 0,
        title: fr.summary,
        businessValue: Number(fr.marketValue) || 0,
        storyPoints: normalizeStoryPoints(fr.storyPoints),
        status: fr.status || '',
        linkedFeatureRequestId: fr.linkedFeatureRequestId
            ? Number(fr.linkedFeatureRequestId)
            : undefined,
    })) as PlanningItemRef[];
    epic.planningItemsFetched = true;
    cleanupTicketsForInitiative(epic);
}

/**
 * Pull planning items from Redmine and merge onto all epic copies in releases.
 * Returns false if every epic link failed to load.
 */
export async function syncPlanningItemsToReleases(
    releases: Release[],
    epicLinks: string[],
    opts?: MergeFeatureRequestOptions & { refresh?: boolean },
): Promise<boolean> {
    const linkSet = new Set(epicLinks.filter(Boolean).map(String));
    if (!linkSet.size) return true;

    const initiatives: Initiative[] = [];
    for (const r of releases || []) {
        for (const i of r?.initiatives || []) {
            if (i?.link && !i.candidate) initiatives.push(i as Initiative);
        }
    }

    const meta = buildEpicMetaMap(
        initiatives.filter((i) => linkSet.has(String(i.link))),
    );
    const loaded = await loadPlanningItemsForEpics([...linkSet], meta, {
        refresh: !!opts?.refresh,
    });
    const loadedSet = new Set(loaded);

    for (const epic of initiatives) {
        if (!epic?.link || !linkSet.has(String(epic.link))) continue;
        applyPlanningCacheToInitiative(epic, opts, loadedSet.has(String(epic.link)));
    }

    return loaded.length > 0 || linkSet.size === 0;
}

/**
 * Push cached planning rows onto initiatives (preserves per-release flags on matching ids).
 */
export function syncPlanningCacheToInitiatives(
    initiatives: Initiative[],
    opts?: MergeFeatureRequestOptions,
    loadedEpicLinks?: Set<string>,
) {
    for (const epic of initiatives) {
        if (!epic?.link || epic.candidate) continue;
        const cached = getPlanningCacheForEpic(epic.link);
        if (!cached.length && !(loadedEpicLinks?.has(String(epic.link)))) continue;

        const loadedFromTracker = loadedEpicLinks?.has(String(epic.link)) ?? false;
        applyPlanningCacheToInitiative(epic, opts, loadedFromTracker);
    }
}

export function collectEpicLinksFromReleases(releases: any[]): string[] {
    const links = new Set<string>();
    for (const r of releases || []) {
        for (const i of r?.initiatives || []) {
            if (i?.link && !i.candidate) links.add(String(i.link));
        }
    }
    return [...links];
}

/** Distinct epic links in one release column (non-candidate initiatives). */
export function collectEpicLinksInRelease(release: { initiatives?: any[] } | null | undefined): string[] {
    const links = new Set<string>();
    for (const i of release?.initiatives || []) {
        if (i?.link && !i.candidate) links.add(String(i.link));
    }
    return [...links];
}

export function buildEpicMetaMap(initiatives: Initiative[]): Map<
    string,
    Pick<Initiative, 'link' | 'title' | 'trackerTitle' | 'jiraTitle'>
> {
    const m = new Map();
    for (const i of initiatives) {
        if (i?.link) m.set(i.link, i);
    }
    return m;
}

export function connectedWorkItemsForPlanningRow(
    bo: FeatureRequest,
    allInitiatives: Initiative[]
): Array<{ key: string; summary: string; kind: string }> {
    const epicLink = bo.initiativeLink;
    if (!epicLink) return [];

    const epic = allInitiatives.find((i) => i.link === epicLink);
    if (!epic) return [];

    const out: Array<{ key: string; summary: string; kind: string }> = [];

    if (bo.planningItemType === 'issue' && bo.linkedFeatureRequestId) {
        const fr = (epic.businessObjectives || []).find(
            (b) => String(b.issueKey) === String(bo.linkedFeatureRequestId)
        );
        if (fr) {
            out.push({
                key: String(fr.issueKey),
                summary: fr.summary,
                kind: 'Feature request',
            });
        }
    }

    if (bo.planningItemType === 'featureRequest') {
        const impl = (epic.businessObjectives || []).find(
            (b) =>
                b.planningItemType === 'issue' &&
                String(b.linkedFeatureRequestId) === String(bo.issueKey)
        );
        if (impl) {
            out.push({
                key: String(impl.issueKey),
                summary: impl.summary,
                kind: 'Implementation issue',
            });
        }
    }

    const boKey = String(bo.issueKey);
    for (const t of epic.tickets || []) {
        if (!t?.link) continue;
        const linked = Array.isArray(t.linkedBOs) ? t.linkedBOs.map(String) : [];
        if (!linked.includes(boKey)) continue;
        out.push({
            key: String(t.link),
            summary: t.jiraTitle || t.title || t.link,
            kind: 'Execution issue',
        });
    }

    const seen = new Set<string>();
    return out.filter((x) => {
        if (seen.has(x.key)) return false;
        seen.add(x.key);
        return true;
    });
}

export function planningTypeLabel(type?: PlanningItemType): string {
    return type === 'issue' ? 'Work item' : 'Feature request';
}

export function planningTypeAbbrev(type?: PlanningItemType): string {
    return type === 'issue' ? 'IS' : 'FR';
}

export function planningItemIcon(type?: PlanningItemType): string {
    return type === 'issue' ? '/images/task.png' : '/images/new_feature.png';
}

/** Icon for linked-work rows in the details panel (kind from connectedWorkItemsForPlanningRow). */
export function linkedWorkIcon(kind?: string): string {
    return kind === 'Feature request' ? '/images/new_feature.png' : '/images/task.png';
}

export function resetPlanningCache() {
    planningByEpic.value = {};
}

/** Drop cached planning rows after epic removed from Redmine / Polaris. */
export function clearPlanningCacheForEpic(epicLink: string) {
    const key = String(epicLink);
    if (!planningByEpic.value[key]) return;
    const next = { ...planningByEpic.value };
    delete next[key];
    planningByEpic.value = next;
}
