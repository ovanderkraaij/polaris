import type { BusinessObjective, Initiative } from '@/classes/businessObjects';
import type { LegacyBusinessObjective, EpicFetchPayload, LegacyTrackerTicket } from '@/types/tracker';
import { normalizeStoryPoints } from '@/constants/storyPoints';

/** Sync tracker + legacy Jira field names on an Epic-shaped initiative. */
export function applyTrackerFields(
    partial: Partial<Initiative>,
    fields: { summary?: string; status?: string; issuetype?: string; key?: string }
): Partial<Initiative> {
    const summary = fields.summary ?? '';
    const status = fields.status ?? '';
    const issuetype = fields.issuetype ?? 'Epic';
    return {
        ...partial,
        title: partial.title ?? summary,
        trackerTitle: summary,
        trackerStatus: status,
        trackerType: issuetype,
        jiraTitle: summary,
        jiraStatus: status,
        jiraType: issuetype,
        link: partial.link ?? fields.key ?? '',
    };
}

export function legacyBoToFeatureRequest(bo: LegacyBusinessObjective): BusinessObjective {
    const id = String(bo.issueKey ?? (bo as { id?: string }).id ?? '');
    return {
        issueKey: id,
        id,
        releaseId: (bo as BusinessObjective).releaseId ?? '',
        deliveredInRelease: !!bo.deliveredInRelease,
        showOnRoadmap: !!bo.showOnRoadmap,
        rTitle: bo.summary,
        rSummary: bo.summary,
        summary: bo.summary,
        description: bo.description ?? bo.summary,
        status: bo.status ?? '',
        updatedOn: bo.updatedOn ? String(bo.updatedOn) : '',
        marketValue: Number(bo.marketValue) || 0,
        storyPoints: normalizeStoryPoints(bo.storyPoints),
        bFrontEnd: Number(bo.bFrontEnd) || 0,
        bBackEnd: Number(bo.bBackEnd) || 0,
        themes: (bo.themes as []) || [],
        drivers: (bo.drivers as []) || [],
        planningItemType: bo.planningItemType,
        linkedFeatureRequestId: bo.linkedFeatureRequestId,
        fixedVersionName: (bo as { fixedVersionName?: string | null }).fixedVersionName ?? null,
    } as BusinessObjective;
}

export function featureRequestToLegacyBo(
    fr: BusinessObjective,
    epicLink: string
): LegacyBusinessObjective {
    const key = String(fr.id ?? fr.issueKey);
    return {
        issueKey: key,
        summary: fr.summary,
        description: fr.description,
        status: fr.status,
        updatedOn: fr.updatedOn,
        marketValue: fr.marketValue,
        storyPoints: normalizeStoryPoints(fr.storyPoints),
        showOnRoadmap: fr.showOnRoadmap,
        deliveredInRelease: fr.deliveredInRelease,
        initiative: epicLink,
        initiativeLink: epicLink,
        planningItemType: fr.planningItemType,
        linkedFeatureRequestId: fr.linkedFeatureRequestId,
    };
}

export function mapEpicFetchToFeatureRequests(
    payload: EpicFetchPayload
): BusinessObjective[] {
    const list = payload.businessObjectives || [];
    return list.map(legacyBoToFeatureRequest);
}

function frKey(fr: BusinessObjective): string {
    return String(fr.issueKey ?? fr.id ?? '');
}

/**
 * Merge tracker/planning rows into persisted roadmap FRs.
 * By default keeps roadmap-only FRs missing from a partial/empty tracker response.
 * Set dropMissingFromTracker when Redmine is authoritative for FR membership.
 */
export type MergeFeatureRequestOptions = {
    /** Redmine refresh / reimport: tracker wins for displayed scalar fields */
    lastUpdateWins?: boolean;
    /** Remove FRs no longer linked to the epic in Redmine (only when incoming fetch succeeded). */
    dropMissingFromTracker?: boolean;
};

export function epicTrackerSyncPatch(issue: EpicFetchPayload): Partial<Initiative> {
    const tags = Array.isArray(issue.tags)
        ? [...issue.tags]
        : Array.isArray(issue.labels)
          ? [...issue.labels]
          : [];
    const trackerFields = applyTrackerFields(
        {},
        {
            summary: issue.summary,
            status: issue.status,
            issuetype: issue.issuetype,
            key: issue.key,
        }
    );
    const patch: Partial<Initiative> = {
        ...trackerFields,
        title: issue.summary || trackerFields.title,
        description: issue.description || '',
        tags,
        labels: tags,
        labelsFetched: tags.length > 0,
        themes: Array.isArray(issue.themes) ? [...issue.themes] : [],
        domains: Array.isArray(issue.domains) ? [...issue.domains] : [],
        trackerUpdatedOn: issue.updatedOn ? String(issue.updatedOn) : '',
    };
    if (issue.productManager) {
        patch.productManagers = [String(issue.productManager)];
    }
    if (issue.marketValue != null && Number.isFinite(Number(issue.marketValue))) {
        patch.marketValue = {
            total: Number(issue.marketValue),
            breakdown: {},
        } as Initiative['marketValue'];
    }
    return patch;
}

export function applyEpicTrackerSyncPatch(target: Initiative, patch: Partial<Initiative>) {
    const { marketValue, ...rest } = patch;
    Object.assign(target, rest);
    if (marketValue != null) {
        const prev = target.marketValue;
        if (prev && typeof prev === 'object') {
            target.marketValue = {
                ...prev,
                total: (marketValue as { total?: number }).total ?? prev.total,
            };
        } else {
            target.marketValue = marketValue as Initiative['marketValue'];
        }
    }
}

export function mergePersistedFeatureRequests(
    existing: BusinessObjective[],
    incoming: BusinessObjective[],
    opts?: MergeFeatureRequestOptions
): BusinessObjective[] {
    const lastUpdateWins = !!opts?.lastUpdateWins;
    const byKey = new Map<string, BusinessObjective>();
    for (const fr of existing) {
        const key = frKey(fr);
        if (key) byKey.set(key, fr);
    }

    const merged: BusinessObjective[] = [];

    for (const row of incoming) {
        const key = frKey(row);
        if (!key) continue;
        const prev = byKey.get(key);
        if (!prev) {
            merged.push({ ...row });
            byKey.delete(key);
            continue;
        }
        const prevMv = Number(prev.marketValue);
        const rowMv = Number(row.marketValue);
        merged.push({
            ...row,
            deliveredInRelease: !!prev.deliveredInRelease,
            showOnRoadmap: !!prev.showOnRoadmap,
            releaseId: prev.releaseId ?? row.releaseId,
            rTitle: lastUpdateWins ? row.rTitle : (prev.rTitle ?? row.rTitle),
            rSummary: lastUpdateWins ? row.rSummary : (prev.rSummary ?? row.rSummary),
            description: lastUpdateWins
                ? (row.description ?? prev.description)
                : (prev.description && prev.description.length > (row.description?.length ?? 0))
                  ? prev.description
                  : row.description ?? prev.description,
            marketValue: lastUpdateWins
                ? (Number.isFinite(rowMv) ? rowMv : 0)
                : Number.isFinite(prevMv)
                  ? prevMv
                  : Number.isFinite(rowMv)
                    ? rowMv
                    : 0,
            storyPoints: lastUpdateWins
                ? normalizeStoryPoints(row.storyPoints)
                : normalizeStoryPoints(
                    prev.storyPoints != null ? prev.storyPoints : row.storyPoints,
                ),
            bFrontEnd: lastUpdateWins
                ? Number(row.bFrontEnd) || 0
                : Number(prev.bFrontEnd) || Number(row.bFrontEnd) || 0,
            bBackEnd: lastUpdateWins
                ? Number(row.bBackEnd) || 0
                : Number(prev.bBackEnd) || Number(row.bBackEnd) || 0,
            themes: lastUpdateWins
                ? (row.themes || [])
                : prev.themes?.length
                  ? prev.themes
                  : row.themes,
            drivers: lastUpdateWins
                ? (row.drivers || [])
                : prev.drivers?.length
                  ? prev.drivers
                  : row.drivers,
            status: lastUpdateWins ? (row.status ?? prev.status) : (prev.status ?? row.status),
            updatedOn: lastUpdateWins ? (row.updatedOn ?? prev.updatedOn) : (prev.updatedOn ?? row.updatedOn),
            planningItemType: row.planningItemType ?? prev.planningItemType,
            linkedFeatureRequestId:
                row.linkedFeatureRequestId ?? prev.linkedFeatureRequestId,
            fixedVersionName: lastUpdateWins
                ? (row.fixedVersionName ?? prev.fixedVersionName ?? null)
                : (prev.fixedVersionName ?? row.fixedVersionName ?? null),
            dependencies: prev.dependencies?.length
                ? prev.dependencies
                : (Array.isArray(row.dependencies)
                    ? row.dependencies.map((d) => String(d).trim()).filter(Boolean)
                    : undefined),
            dependency_visible: prev.dependency_visible ?? row.dependency_visible,
        });
        byKey.delete(key);
    }

    if (!opts?.dropMissingFromTracker) {
        for (const orphan of byKey.values()) {
            merged.push(orphan);
        }
    }

    return merged.sort((a, b) =>
        String(a.summary || a.issueKey).localeCompare(String(b.summary || b.issueKey))
    );
}

/** Map execution/child issue to initiative.tickets entry shape. */
export function mapLegacyTicketToInitiativeChild(
    t: LegacyTrackerTicket,
    parentKey: string
): Initiative {
    const link = String(t.link || t.key || t.id || '');
    const summary = t.summary || t.title || t.jiraTitle || link;
    const status = t.jiraStatus || 'unknown';
    const typeName = t.issuetype || t.jiraType || 'Issue';
    return applyTrackerFields(
        {
            createdAt: new Date(),
            id: link,
            type: 'ticket',
            candidate: false,
            description: t.description || '',
            marketValue: {} as Initiative['marketValue'],
            domains: [],
            status: 0,
            statusIndex: 0,
            kanban: '',
            plan: '',
            assignee: '',
            resources: [],
            drivers: [],
            productManagers: [],
            budget: 0,
            budgetId: '',
            budgetIndex: 0,
            spent: 0,
            remaining: 0,
            effort: 0,
            bFrontEnd: 0,
            bBackEnd: 0,
            teams: [],
            themes: [],
            revenue: 0,
            commercial: false,
            pitch: '',
            bc: '',
            dependency_visible: false,
            dependencies: [],
            businessObjectives: [],
            businessObjectivesFetched: false,
            labels: t.labels || [],
            labelsFetched: !!t.labels?.length,
            linkedBOs: t.linkedBOs || [],
            parentLink: parentKey,
            deliveredInRelease: false,
            tickets: [],
            ticketsFetched: false,
            drives: [],
        },
        { summary, status, issuetype: typeName, key: link }
    ) as Initiative;
}
